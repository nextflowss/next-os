// Dedicated private Drive OAuth pools; no provider calls, DDL, or activation here.
import {canonicalDriveConsentRedirect} from './native-drive-consent-http.mjs';
const scope='nextos_drive_consent';
const stateRole='nextos_app_drive_consent_state',vaultRole='nextos_app_drive_consent_vault';
const requiredFunctions=[
 scope+'.authorized_target(text,text)',
 scope+'.stage_pending(text,text,text,text,text,text,bytea,bytea,bytea)',
];
const hex=/^[a-f0-9]{64}$/;
const clientId=/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/;
const databaseName=/^nextos_migration_[a-z0-9_]{3,60}$/;
const invalid=()=>Error('PRIVATE_DRIVE_CONSENT_CONFIG_INVALID');
const roleInvalid=()=>Error('PRIVATE_DRIVE_CONSENT_ROLE_INVALID');
const roleProof=`
 SELECT current_user AS role, current_database() AS database,
 session_user=current_user AND r.rolcanlogin AND NOT
 (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls OR r.rolinherit)
 AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=r.oid)
 AND NOT EXISTS (SELECT 1 FROM pg_database WHERE datdba=r.oid)
 AND NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspowner=r.oid)
 AND NOT EXISTS (SELECT 1 FROM pg_class WHERE relowner=r.oid)
 AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE proowner=r.oid) AS eligible
 FROM pg_roles r WHERE r.rolname=current_user`;

// The transient pool can manipulate only flow rows. The vault pool may only
// execute its two SECURITY DEFINER functions, never read or write either table.
const accessProof=`
 SELECT has_schema_privilege(current_user,'nextos_drive_consent','USAGE')
 AND NOT has_database_privilege(current_user,current_database(),'CREATE')
 AND NOT EXISTS (
  SELECT 1 FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
  AND (has_schema_privilege(current_user,n.oid,'CREATE') OR
   (n.nspname NOT IN ('public','nextos_drive_consent') AND has_schema_privilege(current_user,n.oid,'USAGE')))
 )
 AND NOT EXISTS (
  SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
  AND c.relkind IN ('r','p','v','m','f')
  AND (has_table_privilege(current_user,c.oid,'TRUNCATE,TRIGGER')
   OR has_table_privilege(current_user,c.oid,'DELETE WITH GRANT OPTION')
   OR has_table_privilege(current_user,c.oid,'DELETE') IS DISTINCT FROM
      ($1::boolean AND n.nspname='nextos_drive_consent' AND c.relname='flow')
   OR EXISTS (
    SELECT 1 FROM pg_attribute a CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('REFERENCES')) AS rights(kind)
    WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
    AND (has_column_privilege(current_user,c.oid,a.attnum,rights.kind||' WITH GRANT OPTION')
     OR has_column_privilege(current_user,c.oid,a.attnum,rights.kind) IS DISTINCT FROM
       ($1::boolean AND n.nspname='nextos_drive_consent' AND c.relname='flow' AND (
        (rights.kind='SELECT' AND a.attname IN ('flow_hash','browser_hash','company_id','actor_id','session_ref','expires_at','verifier_cipher','target','code_cipher'))
        OR (rights.kind='INSERT' AND a.attname IN ('flow_hash','browser_hash','company_id','actor_id','session_ref','expires_at','verifier_cipher','target'))
        OR (rights.kind='UPDATE' AND a.attname IN ('flow_hash','browser_hash','session_ref','expires_at','verifier_cipher','target','code_cipher'))
       ))
     )
   ))
 )
 AND NOT EXISTS (
  SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname !~ '^pg_' AND c.relkind='S'
  AND has_sequence_privilege(current_user,c.oid,'USAGE,SELECT,UPDATE')
 )
 AND NOT EXISTS (
  SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
  AND has_schema_privilege(current_user,n.oid,'USAGE') AND has_function_privilege(current_user,p.oid,'EXECUTE')
  AND ($1::boolean OR p.oid NOT IN (to_regprocedure($2::text),to_regprocedure($3::text))
   OR has_function_privilege(current_user,p.oid,'EXECUTE WITH GRANT OPTION'))
 )
 AND CASE WHEN $1::boolean THEN
  to_regclass('nextos_drive_consent.flow') IS NOT NULL
 ELSE to_regprocedure($2::text) IS NOT NULL AND to_regprocedure($3::text) IS NOT NULL
  AND has_function_privilege(current_user,to_regprocedure($2::text),'EXECUTE')
  AND has_function_privilege(current_user,to_regprocedure($3::text),'EXECUTE')
 END AS permitted`;

export async function openPrivateDriveConsent({Pool,database,read,staffGoogle,origin='https://nextflowss.com',excluded=[]}={}){
 if(typeof Pool!=='function'||typeof read!=='function'||typeof database!=='string'||!databaseName.test(database)
 ||typeof staffGoogle?.clientId!=='string'||typeof staffGoogle?.clientSecret!=='string'
 ||!Array.isArray(excluded))throw invalid();
 const [statePassword,vaultPassword,stateKey,vaultKey,googleRaw]=await Promise.all([
  read('db-drive_consent_state',256),read('db-drive_consent_vault',256),
  read('key-drive-consent-state',256),read('key-drive-consent-vault',256),read('google-drive',8192),
 ]);
 const inputs=[statePassword,vaultPassword,stateKey,vaultKey];
 if(inputs.some(v=>typeof v!=='string'))throw invalid();
 const secrets=inputs.map(v=>v.trim());
 let google;
 let configuredRedirect;
 try{
  google=JSON.parse(googleRaw);
  configuredRedirect=canonicalDriveConsentRedirect(origin,google?.redirectUri);
 }catch{throw invalid();}
 if(!google||Object.keys(google).some(k=>!['clientId','clientSecret','redirectUri'].includes(k))||typeof google.clientId!=='string'||!clientId.test(google.clientId)||google.clientId.length>255
 ||typeof google.clientSecret!=='string'||!google.clientSecret||google.clientSecret.length>2048||google.clientSecret.trim()!==google.clientSecret
 ||/\s/.test(google.clientSecret)||google.clientId===staffGoogle.clientId
 ||google.clientSecret===staffGoogle.clientSecret||excluded.includes(google.clientSecret)
 ||secrets.includes(google.clientSecret)||secrets.includes(staffGoogle.clientSecret)
 ||secrets.some(v=>!hex.test(v)||excluded.includes(v))||new Set(secrets).size!==secrets.length)throw invalid();
 const pools=[];
 async function close(){await Promise.allSettled(pools.map(pool=>pool.end()));}
 async function open(role,password,isState){
  const pool=new Pool({host:'/run/nextos/postgres',port:5432,database,user:role,password,ssl:false,max:2,
   connectionTimeoutMillis:3000,statement_timeout:15000,idleTimeoutMillis:10000,application_name:role});
  pools.push(pool);
  pool.on('error',()=>console.error('NEXTOS_PRIVATE_DRIVE_CONSENT_IDLE_DB_ERROR'));
  const {rows}=await pool.query(roleProof);
  if(rows.length!==1||rows[0]?.role!==role||rows[0]?.database!==database||rows[0]?.eligible!==true)
   throw roleInvalid();
  const check=await pool.query(accessProof,[isState,...requiredFunctions]);
  if(check.rows.length!==1||check.rows[0]?.permitted!==true)throw roleInvalid();
  return pool;
 }
 try{
  const statePool=await open(stateRole,secrets[0],true);
  const vaultPool=await open(vaultRole,secrets[1],false);
  return {statePool,vaultPool,key:Buffer.from(secrets[2],'hex'),vaultKey:Buffer.from(secrets[3],'hex'),
   clientId:google.clientId,clientSecret:google.clientSecret,configuredRedirect,close};
 }catch(error){await close();throw error;}
}
