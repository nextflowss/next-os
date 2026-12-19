import {createHash} from 'node:crypto';
const caller='nextos_app_contractmeta_reader', owner='nextos_contractmeta_definer', schema='nextos_contractmeta';
const enabled=new WeakMap();
const unavailable=()=>Object.assign(Error('NATIVE_CONTRACT_VERSIONS_UNAVAILABLE'),{status:503,code:'NATIVE_CONTRACT_VERSIONS_UNAVAILABLE'});
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const date=/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
export function nativeContractVersionResponse(rows){
 if(!Array.isArray(rows)||rows.length>50)throw unavailable();
 const refs=new Set(),versions=new Set();
 return rows.map(row=>{
  if(!row||Object.keys(row).length!==4||!['id','document_version','status_documento','generated_at'].every(k=>Object.hasOwn(row,k))||
   typeof row.id!=='string'||!guid.test(row.id)||refs.has(row.id)||typeof row.document_version!=='string'||
   !/^[A-Za-z0-9_./-]{1,120}$/.test(row.document_version)||versions.has(row.document_version)||!['emitido','substituido'].includes(row.status_documento))
   throw unavailable();
  const stamp=row.generated_at instanceof Date&&Number.isFinite(row.generated_at.getTime())?row.generated_at.toISOString():row.generated_at;
  if(typeof stamp!=='string'||!date.test(stamp)||!Number.isFinite(Date.parse(stamp))||new Date(stamp).toISOString()!==stamp)throw unavailable();
  refs.add(row.id);versions.add(row.document_version);
  return {id:row.id,document_version:row.document_version,status_documento:row.status_documento,generated_at:stamp};
 });
}
export const nativeContractMetadataAclSql=`WITH
 non_system AS (SELECT oid,nspname,nspowner,nspacl FROM pg_namespace
   WHERE nspname NOT IN ('pg_catalog','information_schema') AND nspname NOT LIKE 'pg_toast%' AND nspname NOT LIKE 'pg_temp%'),
 roles AS (SELECT * FROM pg_roles WHERE rolname IN ($1,$2)),
 exposed_functions AS (SELECT p.oid,p.proname,p.prosrc,p.prosecdef,p.provolatile,p.proowner,p.proconfig,p.proacl,n.nspname,
   oidvectortypes(p.proargtypes) AS args, pg_get_function_result(p.oid) AS result
   FROM pg_proc p JOIN non_system n ON p.pronamespace=n.oid
   WHERE has_schema_privilege(current_user,n.oid,'USAGE') AND has_function_privilege(current_user,p.oid,'EXECUTE'))
 SELECT current_user=$1 AND session_user=$1 AND current_database()=$3 AND current_setting('transaction_read_only')='on'
 AND (SELECT count(*) FROM roles)=2
 AND NOT EXISTS(SELECT 1 FROM roles r WHERE (r.rolcanlogin IS DISTINCT FROM (r.rolname=$1)) OR
   r.rolsuper OR r.rolinherit OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls OR
   has_database_privilege(r.oid,current_database(),'CREATE,TEMP') OR EXISTS(SELECT 1 FROM pg_auth_members m WHERE r.oid IN (m.member,m.roleid)))
 AND NOT EXISTS(SELECT 1 FROM non_system n WHERE has_schema_privilege(current_user,n.oid,'CREATE,USAGE WITH GRANT OPTION')
   OR (n.nspname NOT IN ($4,'public') AND has_schema_privilege(current_user,n.oid,'USAGE')))
 AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN non_system n ON n.oid=c.relnamespace
   WHERE (c.relkind IN ('r','p','v','m','f') AND (has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') OR
      has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER')))
     OR (c.relkind='S' AND has_sequence_privilege(current_user,c.oid,'USAGE,SELECT,UPDATE')))
 AND (SELECT count(*) FROM exposed_functions)=1
 AND EXISTS(SELECT 1 FROM exposed_functions p WHERE p.nspname=$4 AND p.proname='list_reviewed_versions' AND p.prosecdef
   AND p.provolatile='s' AND p.proowner=(SELECT oid FROM roles WHERE rolname=$2)
   AND p.args='text, text, text' AND p.result='TABLE(display_ref uuid, document_version text, status text, issued_at timestamp with time zone)'
   AND cardinality(p.proconfig)=2 AND p.proconfig @> ARRAY['search_path=pg_catalog, pg_temp','row_security=on']
   AND NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x WHERE
    x.grantee<>p.proowner AND NOT(x.grantee=(SELECT oid FROM roles WHERE rolname=$1) AND x.privilege_type='EXECUTE' AND NOT x.is_grantable)))
 AS ok, (SELECT prosrc FROM exposed_functions LIMIT 1) AS source`;
const expected='56992f85ee703e82fe89956f8cda1eb66037769ac8d3e63b8528db2dcad49fb7';
export async function openPrivateContractVersionMetadata({Pool,database,password,excluded=[]}={}){
 if(typeof Pool!=='function'||!/^nextos_migration_[a-z0-9_]{3,60}$/.test(database??'')||typeof password!=='string'||!/^[a-f0-9]{64}$/.test(password)||excluded.includes(password))
  throw unavailable();
 const pool=new Pool({host:'/run/nextos/postgres',port:5432,database,user:caller,password,ssl:false,max:2,
  options:'-c search_path=pg_catalog,pg_temp -c default_transaction_read_only=on',connectionTimeoutMillis:3000,statement_timeout:5000,
  idleTimeoutMillis:10000,application_name:'nextos-private-contract-version-metadata'});
 try{
  pool.on('error',()=>console.error('NEXTOS_CONTRACT_METADATA_IDLE_DB_ERROR'));
  const {rows}=await pool.query(nativeContractMetadataAclSql,[caller,owner,database,schema]);
  if(rows.length!==1||rows[0].ok!==true||typeof rows[0].source!=='string'||createHash('sha256').update(rows[0].source).digest('hex')!==expected)
   throw unavailable();
  enabled.set(pool,Object.freeze({database,async list({sessionHash,companyId,contractId}){
   const {rows}=await pool.query(`SELECT display_ref AS id,document_version,status AS status_documento,issued_at AS generated_at
    FROM nextos_contractmeta.list_reviewed_versions($1,$2,$3)`,[sessionHash,companyId,contractId]);
   return rows;
  }}));
  return pool;
 }catch{await pool.end().catch(()=>{});throw unavailable();}
}
export function boundContractVersionMetadata(pool){
 if(pool===undefined)return undefined;
 const capability=enabled.get(pool);
 if(!capability)throw unavailable();
 return capability;
}
