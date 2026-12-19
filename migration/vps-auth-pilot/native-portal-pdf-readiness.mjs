// Operator-only read-only aggregate. Do not import into HTTP, MCP or worker handlers.
import {createHash} from 'node:crypto';

const namespace='nextos_portal_pilot';
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const maxBytes=12*1024*1024;
const sha=value=>createHash('sha256').update(value).digest('hex');
const schemaSql=`SELECT current_database() AS database,
 to_regclass('${namespace}.access_link') IS NOT NULL AS access,
 to_regclass('${namespace}.eligible_link') IS NOT NULL AS eligible,
 to_regclass('${namespace}.client_pdf_staging') IS NOT NULL AS staged,
 to_regclass('${namespace}.approved_client_pdf_version') IS NOT NULL AS approved`;
const scope='link_hash,company_id,client_id,scope_type,scope_id';
const readScope=alias=>`${alias}.link_hash AS "linkHash",${alias}.company_id AS "empresaId",
 ${alias}.client_id AS "clientId",${alias}.scope_type AS "scopeType",${alias}.scope_id AS "scopeId",
 ${alias}.source_version AS version,${alias}.object_id AS "objectId"`;
const tally=count=>{if(!Number.isSafeInteger(count)||count<0)throw Error('PORTAL_COUNT_INVALID');return count;};

async function snapshot(pool,expectedDatabase,limit){
 const db=await pool.connect();
 let unusable;
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await db.query("SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='8s'");
  const {rows:[schema]}=await db.query(schemaSql);
  if(schema?.database!==expectedDatabase||!['access','eligible','staged','approved'].every(k=>typeof schema[k]==='boolean'))
   throw Error('PORTAL_PREFLIGHT_DATABASE_MISMATCH');
  const value=async sql=>tally((await db.query(sql)).rows[0]?.n);
  const links={total:schema.access?await value(`SELECT count(*)::int AS n FROM ${namespace}.access_link`):null,
    eligible:schema.eligible?await value(`SELECT count(*)::int AS n FROM ${namespace}.eligible_link`):null};
  const candidates={};
  for(const [key,name] of [['staged','client_pdf_staging'],['approved','approved_client_pdf_version']]){
   if(!schema[key]){candidates[key]=null;continue;}
   const table=namespace+'.'+name, active=key==='approved'?' WHERE p.revoked_at IS NULL':'';
   const total=await value(`SELECT count(*)::int AS n FROM ${table} p`);
   const nonRevoked=key==='approved'?await value(`SELECT count(*)::int AS n FROM ${table} p${active}`):total;
   if(!schema.eligible){candidates[key]={total,nonRevoked,eligible:null,rows:[]};continue;}
   const eligibleJoin=`FROM ${table} p JOIN ${namespace}.eligible_link a USING(${scope})`;
   const eligible=await value(`SELECT count(*)::int AS n ${eligibleJoin}${active}`);
   const stagingJoin=key==='approved'&&schema.staged?
    ` LEFT JOIN ${namespace}.client_pdf_staging s
     USING(${scope},generation_id,source_version,object_id)`:'';
   const evidence=key==='staged'?'p.pdf_sha256,p.byte_length':
    stagingJoin?'s.pdf_sha256,s.byte_length':'NULL::text AS pdf_sha256,NULL::int AS byte_length';
   const {rows}=await db.query(`SELECT ${readScope('p')},${evidence} ${eligibleJoin}${stagingJoin}
    ${active} ORDER BY p.object_id LIMIT $1::int`,[limit]);
   if(rows.length!==Math.min(limit,eligible))throw Error('PORTAL_PREFLIGHT_COUNT_MISMATCH');
   candidates[key]={total,nonRevoked,eligible,rows};
  }
  return {links,candidates};
 }finally{
  try{await db.query('ROLLBACK');}catch(error){unusable=error;throw Error('PORTAL_READ_ONLY_ROLLBACK_FAILED',{cause:error});}
  finally{db.release(unusable);}
 }
}

async function assess(bucket,readVaultPdf,scan){
 if(!bucket)return null;
 const {total,nonRevoked,eligible,rows}=bucket;
 const status={total,nonRevoked,eligible,sampleWithStagedMetadata:null,inspected:0,vaultVerified:0,
  exactStagedBytesVerified:0,vaultMissingOrInvalid:0,scanIncomplete:eligible===null||rows.length!==eligible};
 if(eligible===null)return status;
 status.sampleWithStagedMetadata=rows.reduce((n,r)=>n+Number(hex(r.pdf_sha256)&&Number.isSafeInteger(r.byte_length)),0);
 for(const row of rows){
  if(!readVaultPdf||scan.remaining<=0){status.scanIncomplete=true;break;}
  const {objectId,pdf_sha256:hash,byte_length:length,...scope}=row;
  const hasProof=hex(hash)&&Number.isSafeInteger(length)&&length>=5&&length<=maxBytes;
  const bound=hasProof?length:maxBytes;
  if(scan.remaining<bound){status.scanIncomplete=true;break;}
  scan.remaining-=bound;
  let bytes;
  try{bytes=await readVaultPdf(objectId,{...scope,kind:'client'});}catch{/* report without identifiers/errors */}
  ++status.inspected;
  if(!Buffer.isBuffer(bytes)||bytes.length<5||bytes.length>maxBytes||bytes.subarray(0,5).toString('ascii')!=='%PDF-'||
     (hasProof&&(bytes.length!==length||sha(bytes)!==hash))){++status.vaultMissingOrInvalid;continue;}
  ++status.vaultVerified;
  if(hasProof)++status.exactStagedBytesVerified;
 }
 return status;
}

/** Returns totals only. Counts describe the DB snapshot and a separate, bounded vault check;
 * they do not authorize publication or confirm a client can visit the live Route. */
export async function summarizePortalPdfReadiness({pool,expectedDatabase,readVaultPdf,limit=50,byteBudget=64*1024*1024}){
 if(typeof pool?.connect!=='function'||typeof expectedDatabase!=='string'||!/^nextos_[a-z0-9_]{1,50}$/.test(expectedDatabase)||
  (readVaultPdf!==undefined&&typeof readVaultPdf!=='function')||!Number.isSafeInteger(limit)||limit<1||limit>200||
  !Number.isSafeInteger(byteBudget)||byteBudget<0||byteBudget>256*1024*1024)throw Error('PORTAL_PREFLIGHT_INVALID');
 const {links,candidates}=await snapshot(pool,expectedDatabase,limit);
 const scan={remaining:byteBudget};
 const approved=await assess(candidates.approved,readVaultPdf,scan);
 const staged=await assess(candidates.staged,readVaultPdf,scan);
 return {links,approved,staged,vaultConfigured:Boolean(readVaultPdf)};
}
