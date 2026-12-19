import {createHash} from 'node:crypto';
import {staffDisplaySchemaSql} from './native-private-staff-display.mjs';

const caller='nextos_app_staff_display_cap';
const owner='nextos_staff_display_definer';
const api='nextos_staff_display_api';
const invalid=()=>Error('PRIVATE_STAFF_DISPLAY_CAPABILITY_INVALID');
const bound=new WeakMap();
const definitions={
 eligible:{args:'text, text, text, text[]',result:'TABLE(profile_id text)',lang:'sql',volatility:'s',restricted:true,digest:'dfc33c7ec296df95a0e21d459a46d2ce84efbd9c21ccf210dbba1af9aaa5815b'},
 read_names:{args:'text, text, text, text[]',result:'TABLE(profile_id text, revision integer, display_name text)',lang:'sql',volatility:'s',restricted:false,digest:'eca48d2b27cd4b13909d41d96ff7c8bf7679a464c4e26ce709f1426eb7397c7f'},
 append_name:{args:'text, text, text, text, integer, text, text',result:'integer',lang:'plpgsql',volatility:'v',restricted:false,digest:'9878e63936a42e229bf9a36fb67f532353b665f5b8d90a0a9bf26fb88363b421'},
};
const reads={
 'nextos_auth.session':['token_hash','identity_id','credential_version','expires_at'],
 'nextos_auth.identity':['id','email','enabled','credential_version'],
 'nextos_auth.membership':['identity_id','company_id','role','enabled'],
 'nextos_native.operational_company':['company_id','payload','read_ready'],
 'nextos_native.operational_profile':['company_id','identity_id','profile_id','payload'],
 'nextos_native.staff_display_revision':['company_id','profile_id','revision','display_name'],
 'nextos_native.staff_display_event':['company_id','profile_id','revision'],
};
const inserts={
 'nextos_native.staff_display_revision':['company_id','profile_id','revision','display_name'],
 'nextos_native.staff_display_event':['company_id','profile_id','revision','actor_ref'],
};
const permissions=Object.fromEntries(Object.entries(reads).flatMap(([table,cols])=>cols.map(col=>[table+'.'+col,{s:true,i:false}])));
for(const [table,cols] of Object.entries(inserts))for(const col of cols)
 permissions[table+'.'+col]={s:permissions[table+'.'+col]?.s===true,i:true};

export const displayFunctionAclSql=`WITH roles AS (
 SELECT * FROM pg_roles WHERE rolname IN ($1,$2)
), namespaces AS (
 SELECT oid,nspname,nspowner,nspacl FROM pg_namespace
 WHERE nspname NOT IN ('pg_catalog','information_schema') AND nspname NOT LIKE 'pg_toast%' AND nspname NOT LIKE 'pg_temp%'
), rels AS (
 SELECT c.oid,c.relname,c.relkind,n.oid AS ns,n.nspname FROM pg_class c JOIN namespaces n ON n.oid=c.relnamespace
), attributes AS (
 SELECT r.rolname,c.nspname||'.'||c.relname||'.'||a.attname AS path,
  has_column_privilege(r.oid,c.oid,a.attnum,'SELECT') AS s,has_column_privilege(r.oid,c.oid,a.attnum,'INSERT') AS i,
  has_column_privilege(r.oid,c.oid,a.attnum,'UPDATE,REFERENCES,SELECT WITH GRANT OPTION,INSERT WITH GRANT OPTION') AS forbidden
 FROM roles r CROSS JOIN rels c JOIN pg_attribute a ON a.attrelid=c.oid
 WHERE c.relkind IN ('r','p','v','m','f') AND a.attnum>0 AND NOT a.attisdropped
), access AS (
 SELECT p.oid,p.proname,n.nspname FROM pg_proc p JOIN namespaces n ON n.oid=p.pronamespace
 WHERE has_schema_privilege(current_user,p.pronamespace,'USAGE') AND has_function_privilege(current_user,p.oid,'EXECUTE')
)
SELECT current_user=$1 AND session_user=$1 AND current_database()=$3 AND
 (SELECT count(*) FROM roles)=2
 AND NOT EXISTS(SELECT 1 FROM roles r WHERE (r.rolcanlogin IS DISTINCT FROM (r.rolname=$1))
  OR r.rolinherit OR r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls
  OR has_database_privilege(r.oid,current_database(),'CREATE,TEMP')
  OR EXISTS(SELECT 1 FROM pg_auth_members m WHERE r.oid IN(m.member,m.roleid))
  OR EXISTS(SELECT 1 FROM pg_database d WHERE d.datdba=r.oid)
  OR EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspowner=r.oid)
  OR EXISTS(SELECT 1 FROM pg_class c WHERE c.relowner=r.oid)
  OR EXISTS(SELECT 1 FROM pg_extension e WHERE e.extowner=r.oid)
  OR EXISTS(SELECT 1 FROM pg_foreign_server f WHERE f.srvowner=r.oid OR has_server_privilege(r.oid,f.oid,'USAGE'))
  OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE p.proowner=r.oid AND (r.rolname=$1 OR n.nspname<>$4)))
 AND EXISTS(SELECT 1 FROM namespaces n WHERE n.nspname=$4 AND has_schema_privilege(current_user,n.oid,'USAGE'))
 AND NOT EXISTS(SELECT 1 FROM namespaces n CROSS JOIN roles r
  WHERE has_schema_privilege(r.oid,n.oid,'CREATE,USAGE WITH GRANT OPTION') OR
  (r.rolname=$1 AND n.nspname NOT IN ($4,'public') AND has_schema_privilege(r.oid,n.oid,'USAGE')))
 AND NOT EXISTS(SELECT 1 FROM namespaces n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) g
  WHERE n.nspname=$4 AND g.grantee<>n.nspowner AND NOT (
   g.grantee IN (SELECT oid FROM roles) AND g.privilege_type='USAGE' AND NOT g.is_grantable))
 AND NOT EXISTS(SELECT 1 FROM attributes WHERE forbidden OR (rolname=$1 AND (s OR i)))
 AND coalesce((SELECT jsonb_object_agg(path,jsonb_build_object('s',s,'i',i)) FROM attributes WHERE rolname=$2 AND (s OR i)),'{}'::jsonb)=$5::jsonb
 AND NOT EXISTS(SELECT 1 FROM rels c CROSS JOIN roles r WHERE
  (c.relkind IN ('r','p','v','m','f') AND has_table_privilege(r.oid,c.oid,'DELETE,TRUNCATE,TRIGGER')) OR
  (c.relkind='S' AND has_sequence_privilege(r.oid,c.oid,'USAGE,SELECT,UPDATE')))
 AND (SELECT count(*) FROM access)=2
 AND NOT EXISTS(SELECT 1 FROM access WHERE nspname<>$4 OR proname NOT IN ('read_names','append_name'))
 AS permitted`;

export const displayFunctionCatalogSql=`SELECT p.proname AS name,oidvectortypes(p.proargtypes) AS args,
 pg_get_function_result(p.oid) AS result,p.prosrc AS source,p.prosecdef AS definer,p.provolatile AS volatility,
 p.proowner=(SELECT oid FROM pg_roles WHERE rolname=$1) AS owner,l.lanname AS lang,
 p.prokind='f' AND NOT p.proleakproof AND p.prorettype NOT IN ('pg_catalog.trigger'::regtype,'pg_catalog.event_trigger'::regtype)
  AND p.pronargdefaults=0 AND p.provariadic=0 AND NOT p.proisstrict
  AND cardinality(p.proconfig)=2 AND p.proconfig @> ARRAY['search_path=pg_catalog, pg_temp','row_security=on'] AS settings,
 has_function_privilege(current_user,p.oid,'EXECUTE') AS callable,
 NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) g WHERE
  g.grantee<>p.proowner AND NOT(p.prosecdef AND g.grantee=(SELECT oid FROM pg_roles WHERE rolname=$2)
   AND g.privilege_type='EXECUTE' AND NOT g.is_grantable)) AS private_acl
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang
 WHERE n.nspname=$3`;
const applicationDb=/^nextos_migration_[a-z0-9_]{3,60}$/;
export async function openPrivateStaffDisplayFunction({Pool,database,password,excluded=[]}={}){
 if(typeof Pool!=='function'||typeof database!=='string'||!applicationDb.test(database)||
    typeof password!=='string'||!(/^[a-f0-9]{64}$/.test(password))||excluded.includes(password))throw invalid();
 const pool=new Pool({host:'/run/nextos/postgres',port:5432,database,user:caller,password,ssl:false,max:2,options:'-c search_path=pg_catalog,pg_temp',
  connectionTimeoutMillis:3000,statement_timeout:15000,idleTimeoutMillis:10000,application_name:'nextos-private-staff-display-cap'});
 try{
  pool.on('error',()=>console.error('NEXTOS_PRIVATE_STAFF_DISPLAY_IDLE_DB_ERROR'));
  const {rows}=await pool.query(displayFunctionAclSql,[caller,owner,database,api,JSON.stringify(permissions)]);
  if(rows.length!==1||rows[0].permitted!==true)throw invalid();
  const result=await pool.query(displayFunctionCatalogSql,[owner,caller,api]);
  if(result.rows.length!==3||new Set(result.rows.map(row=>row.name)).size!==3||result.rows.some(row=>{
   if(!Object.hasOwn(definitions,row.name))return true;
   const d=definitions[row.name];
   return row.args!==d.args||row.result!==d.result||row.lang!==d.lang||row.volatility!==d.volatility||
    row.settings!==true||row.private_acl!==true||row.owner!==true||row.definer!==!d.restricted||row.callable!==!d.restricted||
    typeof row.source!=='string'||createHash('sha256').update(row.source).digest('hex')!==d.digest;
  }))throw invalid();
  const schema=await pool.query(staffDisplaySchemaSql);
  if(schema.rows.length!==1||schema.rows[0].present!==true)throw invalid();
  const capability=Object.freeze({
   async read({sessionHash,companyId,actorId,profileIds}){
    const {rows}=await pool.query(
     "SELECT profile_id AS \"profileId\",revision,display_name AS \"displayName\" FROM nextos_staff_display_api.read_names($1,$2,$3,$4::text[])",
     [sessionHash,companyId,actorId,profileIds]);
    return rows;
   },
   async append({sessionHash,companyId,actorId,profileId,expectedRevision,displayName,actorRef}){
    const db=await pool.connect();
    let broken=false;
    try{
     await db.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
     const {rows}=await db.query('SELECT nextos_staff_display_api.append_name($1,$2,$3,$4,$5::integer,$6,$7) AS revision',
      [sessionHash,companyId,actorId,profileId,expectedRevision,displayName,actorRef]);
     if(rows.length!==1||![-1,0,expectedRevision+1].includes(rows[0].revision))throw invalid();
     await db.query('COMMIT');
     return rows[0].revision;
    }catch(error){
     try{await db.query('ROLLBACK');}catch{broken=true;}
     throw error;
    }finally{db.release(broken);}
   }
  });
  bound.set(pool,{database,capability});
  return pool;
 }catch{
  await pool.end().catch(()=>{});
  throw invalid();
 }
}
export const checkedPrivateStaffDisplayFunctionPool=pool=>bound.get(pool);
