import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {pathToFileURL} from 'node:url';
import {verifyNativeContractSnapshotIntegrity} from './native-legacy-contract-integrity.mjs';
import {openPrivatePortalPdfStore,derivePrivatePdfObjectId} from './native-private-portal-pdf.mjs';

const id = x => typeof x==='string' && /^[A-Za-z0-9_-]{1,120}$/.test(x);
const requireMatch = ok => { if (!ok) throw Error('PORTAL_IMPORT_REJECTED'); };
const columns = 'document_id,link_hash,company_id,client_id,scope_type,scope_id,version,document_hash,state,object_id';

// One independently reviewed batch. Never derive a link from contract ID alone.
async function prepare(batch, readPrivatePdf) {
  const {companyId,expectedCount,items}=batch;
  requireMatch(id(companyId) && Array.isArray(items) && items.length===expectedCount &&
    items.length>0 && items.length<=500);
  const seen=new Set(), issued=new Set(), rows=[];
  for(const {document:d,entry:e,share:s} of items) {
    requireMatch(id(d.id) && !seen.has(d.id) && id(d.contrato_id) && id(d.cliente_id) &&
      d.empresa_id===companyId && d.tipo_documento==='individual' &&
      (d.contratos_ids==null || (Array.isArray(d.contratos_ids) &&
        (d.contratos_ids.length===0 || (d.contratos_ids.length===1 && d.contratos_ids[0]===d.contrato_id)))) &&
      ['emitido','substituido'].includes(d.status_documento) &&
      verifyNativeContractSnapshotIntegrity(d)!=='unverified');
    seen.add(d.id);
    requireMatch(id(s.id) && s.enabled===true && s.revoked_at==null &&
      s.empresa_id===companyId && s.client_id===d.cliente_id &&
      (e.scopeType==='cycle' ? s.cycle_id===e.scopeId && s.project_id==null :
        e.scopeType==='project' && s.project_id===e.scopeId && s.cycle_id==null));
    requireMatch(e.kind==='contract' && e.empresaId===companyId && e.clientId===d.cliente_id &&
      e.documentId===d.id && e.documentHash===d.document_hash && e.version===d.document_version &&
      e.objectId===derivePrivatePdfObjectId(e));
    if(d.status_documento==='emitido'){
      requireMatch(!issued.has(e.linkHash));
      issued.add(e.linkHash);
    }
    const pdf=await readPrivatePdf(e.objectId,e);
    requireMatch(Buffer.isBuffer(pdf) && pdf.length===e.byteLength &&
      pdf.subarray(0,5).equals(Buffer.from('%PDF-')) &&
      createHash('sha256').update(pdf).digest('hex')===e.sha256);
    const row={document_id:d.id,link_hash:e.linkHash,company_id:companyId,
      client_id:d.cliente_id,scope_type:e.scopeType,scope_id:e.scopeId,
      version:e.version,document_hash:d.document_hash,
      state:d.status_documento==='emitido'?'issued':'superseded',object_id:e.objectId};
    rows.push({row,contract:d.contrato_id});
  }
  return rows.sort((a,b)=>a.row.document_id.localeCompare(b.row.document_id));
}

// Match both the destination anchor and its canonical contract under lock.
// Remain conservative about ended contracts even when legacy links say enabled.
const scopeSql=`SELECT c.payload->>'data_inicio' AS start_day,c.payload->>'data_fim' AS end_day,
 (now() AT TIME ZONE 'America/Fortaleza')::date::text AS business_day
 FROM nextos_portal_pilot.access_link l
 JOIN nextos_native.operational_company o ON o.company_id=l.company_id
 JOIN nextos_native.operational_record a ON a.company_id=l.company_id
  AND a.resource=CASE l.scope_type WHEN 'cycle' THEN 'CicloMensal' ELSE 'Projeto' END
  AND a.record_id=l.scope_id AND a.payload->>'cliente_id'=l.client_id
 JOIN nextos_native.operational_record c ON c.company_id=l.company_id
  AND c.resource='Contrato' AND c.record_id=a.payload->>'contrato_id'
  AND c.record_id=$6 AND c.payload->>'cliente_id'=l.client_id
 WHERE l.link_hash=$1 AND l.company_id=$2 AND l.client_id=$3 AND l.scope_type=$4 AND l.scope_id=$5
 AND NOT l.enabled AND l.contract_state='ativo' AND l.expires_at>now()
 AND (now() AT TIME ZONE 'America/Fortaleza')::date BETWEEN l.access_starts_on
 AND COALESCE(l.access_ends_on,'infinity'::date)
 AND o.payload->>'status'='ativa' AND o.payload->'arquivado'='false'::jsonb
 AND c.payload->>'status_contrato'='ativo' AND NULLIF(c.payload->>'data_encerramento','') IS NULL
 AND COALESCE(c.payload->>'arquivado','false')='false'
 AND COALESCE(a.payload->>'arquivado','false')='false'
 FOR SHARE OF l,o,a,c`;
const day=x=>typeof x==='string' && /^\d{4}-\d\d-\d\d$/.test(x) &&
  Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,10)===x;

export async function importPortalContracts({pool,database,batch,readPrivatePdf,apply=false}) {
  requireMatch(typeof database==='string' && /^nextos_migration_[a-z0-9_]{1,42}$/.test(database) &&
    typeof apply==='boolean');
  const rows=await prepare(batch,readPrivatePdf);
  const sql=await pool.connect();
  let discard=false, inserted=0, committing=false;
  try {
    await sql.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
    const db=await sql.query('SELECT current_database() AS name');
    requireMatch(db.rows.length===1 && db.rows[0].name===database);
    for(const {row:r,contract} of rows) {
      const result=await sql.query(scopeSql,[r.link_hash,r.company_id,r.client_id,r.scope_type,r.scope_id,contract]);
      requireMatch(result.rows.length===1);
      const {start_day:start,end_day:end,business_day:today}=result.rows[0];
      requireMatch(day(today) && day(start) && start<=today &&
        (end===null || (day(end) && today<=end)));
      const added=await sql.query(`INSERT INTO nextos_portal_pilot.contract_snapshot (${columns})
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING`,columns.split(',').map(k=>r[k]));
      inserted+=added.rowCount;
      const actual=await sql.query(`SELECT ${columns} FROM nextos_portal_pilot.contract_snapshot
        WHERE document_id=$1`,[r.document_id]);
      requireMatch(actual.rows.length===1 && isDeepStrictEqual(actual.rows[0],r));
    }
    committing=apply;
    await sql.query(apply?'COMMIT':'ROLLBACK');
    return {status:apply?'stored_disabled':'rolled_back',verified:rows.length,
      inserted:apply?inserted:0,unchanged:rows.length-inserted};
  }catch{
    try{await sql.query('ROLLBACK');}catch{discard=true;}
    throw Error(committing?'PORTAL_COMMIT_UNCONFIRMED':'PORTAL_IMPORT_REJECTED');
  }finally{sql.release(discard);}
}

async function main([mode,input,connection,root,...extra]){
  const {privateConnection,privateJson}=await import("./native-staff-disabled-pair-cli.mjs");
  requireMatch(['--check','--apply-isolated'].includes(mode) && !extra.length && root);
  const config=privateConnection(await privateJson(connection,4096));
  requireMatch(config.user==='nextos_portal_contract_import');
  const batch=await privateJson(input,8*1024*1024);
  const {default:pg}=await import('pg');
  const store=await openPrivatePortalPdfStore(root);
  const pool=new pg.Pool({...config,application_name:'nextos-portal-contract-import'});
  try{
    return await importPortalContracts({pool,database:config.database,batch,
      readPrivatePdf:store.readPrivatePdf,apply:mode==='--apply-isolated'});
  }finally{await pool.end().finally(()=>store.close());}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(await main(process.argv.slice(2))));}
  catch(error){
    console.error(error?.message==='PORTAL_COMMIT_UNCONFIRMED'?'PORTAL_COMMIT_UNCONFIRMED':'PORTAL_IMPORT_BLOCKED');
    process.exitCode=1;
  }
}
