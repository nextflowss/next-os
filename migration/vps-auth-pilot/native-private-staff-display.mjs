const role='nextos_app_staff_display';
const checked=new WeakMap();
const invalid=()=>Error('PRIVATE_STAFF_DISPLAY_ROLE_INVALID');
const canRead={
 'nextos_auth.session':['token_hash','identity_id','credential_version','expires_at'],
 'nextos_auth.identity':['id','email','enabled','credential_version'],
 'nextos_auth.membership':['identity_id','company_id','role','enabled'],
 'nextos_native.operational_company':['company_id','payload','read_ready','manual_task_ready'],
 'nextos_native.operational_profile':['company_id','identity_id','profile_id','payload'],
 'nextos_native.staff_display_revision':['company_id','profile_id','revision','display_name'],
 'nextos_native.staff_display_event':['company_id','profile_id','revision'],
};
const canInsert={
 'nextos_native.staff_display_revision':['company_id','profile_id','revision','display_name'],
 'nextos_native.staff_display_event':['company_id','profile_id','revision','actor_ref'],
};
const permissions=Object.fromEntries(Object.entries(canRead).flatMap(([table,cols])=>cols.map(col=>[table+'.'+col,{s:true,i:false}])));
for(const [table,cols] of Object.entries(canInsert))for(const col of cols)
 permissions[table+'.'+col]={s:permissions[table+'.'+col]?.s===true,i:true};

export const staffDisplayPrivilegeSql=`WITH attributes AS (
 SELECT n.nspname||'.'||c.relname||'.'||a.attname AS path,
  has_schema_privilege(current_user,n.oid,'USAGE') AND has_column_privilege(current_user,c.oid,a.attnum,'SELECT') AS s,
  has_schema_privilege(current_user,n.oid,'USAGE') AND has_column_privilege(current_user,c.oid,a.attnum,'INSERT') AS i,
  has_schema_privilege(current_user,n.oid,'USAGE') AND has_column_privilege(current_user,c.oid,a.attnum,'UPDATE,REFERENCES') AS forbidden
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
 WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%'
 AND c.relkind IN ('r','p','v','m','f') AND a.attnum>0 AND NOT a.attisdropped
), rels AS (
 SELECT c.oid,c.relkind,n.oid AS namespace FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%'
)
SELECT current_user=$1 AND current_database()=$2 AND current_user=session_user
 AND r.rolcanlogin AND NOT(r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls OR r.rolinherit)
 AND NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE member=r.oid)
 AND NOT EXISTS(SELECT 1 FROM pg_database WHERE datdba=r.oid)
 AND NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspowner=r.oid)
 AND NOT EXISTS(SELECT 1 FROM pg_class WHERE relowner=r.oid)
 AND NOT EXISTS(SELECT 1 FROM pg_proc WHERE proowner=r.oid)
 AND NOT has_database_privilege(current_user,current_database(),'CREATE,TEMP')
 AND NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname NOT LIKE 'pg_%' AND has_schema_privilege(current_user,oid,'CREATE'))
 AND NOT EXISTS(SELECT 1 FROM attributes WHERE forbidden)
 AND COALESCE((SELECT jsonb_object_agg(path,jsonb_build_object('s',s,'i',i)) FROM attributes WHERE s OR i),'{}'::jsonb)=$3::jsonb
 AND NOT EXISTS(SELECT 1 FROM rels WHERE relkind IN ('r','p','v','m','f') AND has_schema_privilege(current_user,namespace,'USAGE')
  AND has_table_privilege(current_user,oid,'DELETE,TRUNCATE,TRIGGER'))
 AND NOT EXISTS(SELECT 1 FROM rels WHERE relkind='S' AND has_schema_privilege(current_user,namespace,'USAGE')
  AND has_sequence_privilege(current_user,oid,'USAGE,SELECT,UPDATE'))
 AND NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%'
  AND p.prorettype NOT IN ('pg_catalog.trigger'::regtype,'pg_catalog.event_trigger'::regtype)
  AND has_schema_privilege(current_user,n.oid,'USAGE') AND has_function_privilege(current_user,p.oid,'EXECUTE'))
 AS permitted FROM pg_roles r WHERE r.rolname=current_user`;

export const staffDisplaySchemaSql=`WITH targets AS (
 SELECT n.nspname,c.relname,c.oid
 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='nextos_native' AND c.relname IN ('staff_display_revision','staff_display_event','operational_profile')
), constraints AS (
 SELECT c.conrelid,c.confrelid,c.contype,c.convalidated,c.condeferrable,c.condeferred,
  ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY k(att,n)
   JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.att ORDER BY k.n) AS cols,
  ARRAY(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY k(att,n)
   JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.att ORDER BY k.n) AS foreign_cols,
  NOT EXISTS(SELECT 1 FROM pg_trigger t WHERE t.tgconstraint=c.oid AND t.tgenabled NOT IN ('O','A')) AS enforced
 FROM pg_constraint c
 WHERE c.conrelid IN ((SELECT oid FROM targets WHERE relname='staff_display_revision'),(SELECT oid FROM targets WHERE relname='staff_display_event'))
)
SELECT
 (SELECT count(*) FROM pg_class c WHERE c.oid IN ((SELECT oid FROM targets WHERE relname='staff_display_revision'),(SELECT oid FROM targets WHERE relname='staff_display_event'))
   AND relkind='r' AND NOT relrowsecurity AND NOT relforcerowsecurity)=2
 AND (SELECT count(*) FROM constraints WHERE contype='p' AND convalidated AND NOT condeferrable AND cols=ARRAY['company_id','profile_id','revision'])=2
 AND EXISTS(SELECT 1 FROM constraints WHERE contype='f' AND convalidated AND enforced
  AND conrelid=(SELECT oid FROM targets WHERE relname='staff_display_revision') AND confrelid=(SELECT oid FROM targets WHERE relname='operational_profile')
  AND cols=ARRAY['company_id','profile_id'] AND cols=foreign_cols)
 AND EXISTS(SELECT 1 FROM constraints WHERE contype='f' AND convalidated AND enforced AND NOT condeferrable
  AND conrelid=(SELECT oid FROM targets WHERE relname='staff_display_event') AND confrelid=(SELECT oid FROM targets WHERE relname='staff_display_revision')
  AND cols=ARRAY['company_id','profile_id','revision'] AND cols=foreign_cols)
 AND EXISTS(SELECT 1 FROM constraints WHERE contype='f' AND convalidated AND enforced AND condeferrable AND condeferred
  AND conrelid=(SELECT oid FROM targets WHERE relname='staff_display_revision') AND confrelid=(SELECT oid FROM targets WHERE relname='staff_display_event')
  AND cols=ARRAY['company_id','profile_id','revision'] AND cols=foreign_cols)
 AS present`;

export async function openPrivateStaffDisplay({Pool,database,password,excluded=[]}={}){
 if(typeof Pool!=='function'||typeof database!=='string'||!/^nextos_migration_[a-z0-9_]{3,60}$/.test(database)||
  typeof password!=='string'||!(/^[a-f0-9]{64}$/.test(password))||excluded.includes(password))throw invalid();
 const pool=new Pool({host:'/run/nextos/postgres',port:5432,database,user:role,password,ssl:false,max:2,
  connectionTimeoutMillis:3000,statement_timeout:15000,idleTimeoutMillis:10000,application_name:'nextos-private-staff-display'});
 try{
  pool.on('error',()=>console.error('NEXTOS_PRIVATE_STAFF_DISPLAY_IDLE_DB_ERROR'));
  const {rows}=await pool.query(staffDisplayPrivilegeSql,[role,database,JSON.stringify(permissions)]);
  if(rows.length!==1||rows[0].permitted!==true)throw invalid();
  const schema=await pool.query(staffDisplaySchemaSql);
  if(schema.rows.length!==1||schema.rows[0].present!==true)throw invalid();
  checked.set(pool,database);
  return pool;
 }catch{
  await pool.end().catch(()=>{});
  throw invalid();
 }
}
export const checkedPrivateStaffDisplayDatabase=pool=>checked.get(pool);
export const isCheckedPrivateStaffDisplayPool=pool=>checked.has(pool);
