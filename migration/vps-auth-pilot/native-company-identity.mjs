const fields=['razao_social','nome_fantasia','cpf_cnpj','logo_url','email','telefone','endereco','numero','complemento','bairro','cidade','uf','cep'];
const display=new Set(['razao_social','nome_fantasia','logo_url']);
const configurationKey='next_legal_contracting_party';
const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(value);
const plain=value=>value!==null&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype;
const unavailable=()=>Object.assign(Error('NATIVE_COMPANY_IDENTITY_UNVERIFIED'),{status:503,code:'NATIVE_COMPANY_IDENTITY_UNVERIFIED'});
const invalid=()=>Error('COMPANY_IDENTITY_SOURCE_NOT_RECONCILED');

function logo(value){
 if(!value)return true;
 if(/^\/(?!\/)[A-Za-z0-9_./-]+$/.test(value))return !value.split('/').includes('..')&&!value.split('/').includes('.');
 try{const url=new URL(value);return url.protocol==='https:'&&Boolean(url.hostname)&&!url.username&&!url.password&&value.startsWith('https://');}
 catch{return false;}
}
function selectPayload(payload,includeLegal){
 if(!plain(payload)||Object.keys(payload).some(key=>!fields.includes(key)))throw invalid();
 for(const [field,value] of Object.entries(payload)){
  if(typeof value!=='string'||value.length>2048||/[\u0000-\u001f\u007f]/.test(value)||(field==='logo_url'&&!logo(value)))throw invalid();
 }
 if(Buffer.byteLength(JSON.stringify(payload))>15000)throw invalid();
 return Object.fromEntries(Object.entries(payload).filter(([key])=>includeLegal||display.has(key)));
}

// Pure offline projection. The caller independently reconciles company/row
// IDs and supplies explicit null for a company verified to have no config.
export function planNativeCompanyIdentity({expectedSources,source}={}){
 if(!plain(expectedSources)||!Array.isArray(source)||Object.keys(expectedSources).length<1||
  Object.keys(expectedSources).length>10000||source.length>10000)throw invalid();
 const byCompany=new Map(),ids=new Set();
 for(const row of source){
  if(!plain(row)||!id(row.id)||!id(row.empresa_id)||row.config_key!==configurationKey||
   !Object.hasOwn(expectedSources,row.empresa_id)||expectedSources[row.empresa_id]!==row.id||
   byCompany.has(row.empresa_id)||ids.has(row.id))throw invalid();
  ids.add(row.id);byCompany.set(row.empresa_id,row);
 }
 return Object.entries(expectedSources).map(([company_id,source_id])=>{
  if(!id(company_id)||(source_id!==null&&!id(source_id)))throw invalid();
  const entry=byCompany.get(company_id);
  if(source_id===null){if(entry)throw invalid();return {company_id,source_id,payload:{}};}
  if(!entry)throw invalid();
  const payload=Object.fromEntries(fields.filter(key=>entry[key]!=null).map(key=>[key,entry[key]]));
  return {company_id,source_id,payload:selectPayload(payload,true)};
 });
}

export async function verifyNativeCompanyIdentityRole(pool){
 const {rows}=await pool.query(`SELECT COALESCE((SELECT
  has_column_privilege(current_user,c.oid,'company_id','SELECT')
  AND has_column_privilege(current_user,c.oid,'source_id','SELECT')
  AND has_column_privilege(current_user,c.oid,'payload','SELECT')
  AND NOT has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE,REFERENCES')
  AND NOT has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER')
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='nextos_native' AND c.relname='operational_company_identity' AND c.relkind='r'),false) AS permitted`);
 if(rows.length!==1||rows[0].permitted!==true)throw Error('PRIVATE_RUNTIME_ROLE_INVALID');
}

export async function readNativeCompanyIdentity(db,companyId,{includeLegal}){
 try{
  const {rows}=await db.query('SELECT company_id, source_id, payload FROM nextos_native.operational_company_identity WHERE company_id=$1',[companyId]);
  if(rows.length!==1||rows[0].company_id!==companyId||(rows[0].source_id!==null&&!id(rows[0].source_id)))throw unavailable();
  const selected=selectPayload(rows[0].payload,includeLegal);
  if(rows[0].source_id===null&&Object.keys(rows[0].payload).length)throw unavailable();
  return selected;
 }catch{throw unavailable();}
}

// Reviewed owner-only operator transaction on the exact isolated target.
// Existing differing rows require a new review; this routine never overwrites.
export async function importNativeCompanyIdentity({db,database,expectedSources,source}={}){
 if(typeof database!=='string'||!/^nextos_migration_[a-z0-9_]{3,60}$/.test(database))throw invalid();
 const projection=planNativeCompanyIdentity({expectedSources,source});
 await db.query('BEGIN');
 try{
  if((await db.query('SELECT current_database() AS database')).rows[0]?.database!==database)throw invalid();
  await db.query("SET LOCAL lock_timeout='5s'");
  await db.query('LOCK TABLE nextos_native.operational_company_identity IN SHARE ROW EXCLUSIVE MODE');
  let inserted=0;
  for(const {company_id,source_id,payload} of projection){
   const params=[company_id,source_id,JSON.stringify(payload)];
   const result=await db.query(`INSERT INTO nextos_native.operational_company_identity(company_id,source_id,payload)
    VALUES ($1,$2,$3::jsonb) ON CONFLICT DO NOTHING RETURNING 1`,params);
   if(result.rows.length===1)inserted++;
   const {rows}=await db.query(`SELECT source_id IS NOT DISTINCT FROM $2 AS source_matched,
     payload=$3::jsonb AS payload_matched FROM nextos_native.operational_company_identity WHERE company_id=$1`,params);
   if(rows.length!==1||rows[0].source_matched!==true||rows[0].payload_matched!==true)throw invalid();
  }
  await db.query('COMMIT');
  return {matched:projection.length,inserted};
 }catch{
  await db.query('ROLLBACK').catch(()=>{});
  throw invalid();
 }
}
