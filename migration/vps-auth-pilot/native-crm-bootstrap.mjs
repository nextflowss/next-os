// Offline, exact snapshot bootstrap. No live API, grants, or activation.
const id=/^[A-Za-z0-9_-]{1,120}$/;
const types=new Set(['pf','pj']),statuses=new Set(['lead','ativo','pausado','encerrado']);
const fail=code=>{throw Error(code);};
export function canonicalClientSnapshot({companies,clients,expectedClientCount}){
 if(!Array.isArray(companies)||!companies.length||!Array.isArray(clients)||!Number.isSafeInteger(expectedClientCount)||expectedClientCount!==clients.length)fail('snapshot_count_mismatch');
 const orgs=new Set(),ids=new Set();
 for(const c of companies){
  if(typeof c?.id!=='string'||!id.test(c.id)||orgs.has(c.id))fail('invalid_company_snapshot');
  orgs.add(c.id);
 }
 return clients.map(row=>{
  if(typeof row?.id!=='string'||!id.test(row.id)||ids.has(row.id)||!orgs.has(row.empresa_id))fail('invalid_client_scope');
  ids.add(row.id);
  // Legacy Cliente lists hide only explicit true; keep the source key absent.
  const archived=Object.hasOwn(row,'arquivado')?row.arquivado:false;
  if(typeof row.nome!=='string'||!row.nome.trim()||row.nome!==row.nome.trim()||[...row.nome].length>200||!types.has(row.tipo_pessoa)||!statuses.has(row.status)||typeof archived!=='boolean')fail('invalid_client_snapshot');
  const payload=JSON.parse(JSON.stringify(row));
  return {company_id:row.empresa_id,client_id:row.id,payload,display_name:row.nome,person_type:row.tipo_pessoa,status:row.status,archived};
 });
}
const type='AS x(company_id text,client_id text,payload jsonb,display_name text,person_type text,status text,archived boolean)';
export async function bootstrapCanonicalClients({db,snapshot}){
 const rows=canonicalClientSnapshot(snapshot),payload=JSON.stringify(rows);
 await db.query('BEGIN');
 try{
  await db.query("SET LOCAL lock_timeout = '5s'");
  await db.query('LOCK TABLE nextos_native.client,nextos_read_model.client_summary,nextos_native.crm_gate IN SHARE ROW EXCLUSIVE MODE');
  const count=(await db.query('SELECT count(*)::int AS n FROM nextos_native.client')).rows[0].n;
  const summaries=(await db.query('SELECT count(*)::int AS n FROM nextos_read_model.client_summary')).rows[0].n;
  if(count===0&&rows.length)await db.query(`INSERT INTO nextos_native.client(company_id,client_id,payload)
   SELECT company_id,client_id,payload FROM jsonb_to_recordset($1::jsonb) ${type}`,[payload]);
  if(summaries===0&&rows.length)await db.query(`INSERT INTO nextos_read_model.client_summary(company_id,client_id,display_name,person_type,status,archived)
   SELECT company_id,client_id,display_name,person_type,status,archived FROM jsonb_to_recordset($1::jsonb) ${type}`,[payload]);
  const {rows:[result]}=await db.query(`WITH source AS (SELECT * FROM jsonb_to_recordset($1::jsonb) ${type}),
  canonical_diff AS (
   (SELECT company_id,client_id,payload FROM source EXCEPT ALL SELECT company_id,client_id,payload FROM nextos_native.client)
   UNION ALL
   (SELECT company_id,client_id,payload FROM nextos_native.client EXCEPT ALL SELECT company_id,client_id,payload FROM source)
  ), summary_diff AS (
   (SELECT company_id,client_id,display_name,person_type,status,archived FROM source EXCEPT ALL SELECT * FROM nextos_read_model.client_summary)
   UNION ALL
   (SELECT * FROM nextos_read_model.client_summary EXCEPT ALL SELECT company_id,client_id,display_name,person_type,status,archived FROM source)
  ) SELECT NOT EXISTS(SELECT 1 FROM canonical_diff) AND NOT EXISTS(SELECT 1 FROM summary_diff) AS matches`,[payload]);
  if(result?.matches!==true)fail('target_snapshot_conflict');
  // An import never activates write access; approved readiness and role
  // provisioning are separate operations after full migration reconciliation.
  await db.query(`INSERT INTO nextos_native.crm_gate(company_id,write_ready)
   SELECT DISTINCT company_id,false FROM jsonb_to_recordset($1::jsonb) ${type}
   ON CONFLICT(company_id) DO NOTHING`,[payload]);
  await db.query('COMMIT');
  return {clients:rows.length,archived:rows.filter(r=>r.archived).length,inserted:count===0?rows.length:0};
 }catch(error){
  await db.query('ROLLBACK').catch(()=>{});
  if(error?.message==='target_snapshot_conflict')throw error;
  fail('client_snapshot_failed');
 }
}
