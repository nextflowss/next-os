// Private, persistent candidate runtime. No fixture/seed, DDL, public proxy or gate activation.
import {validCycleReleaseScope,copyCycleReleaseScope,cycleReleaseDatabase,cycleReleaseOrigin,cycleReleaseRoleCheck} from './native-cycle-release-policy.mjs';
import {validProjectTaskNomination,projectTaskReleaseDatabase,projectTaskReleaseOrigin} from './native-project-task-release.mjs';
import {validContractNoteNomination,contractNoteDatabase,contractNoteOrigin} from './native-contract-note.mjs';
import {validCatalogDraftNomination,catalogDraftDatabase,catalogDraftOrigin} from './native-catalog-draft-metadata.mjs';
import {openNativeOperationalPolicy} from './native-operational-policy.mjs';
import {createUnifiedCandidate} from './unified-candidate.mjs';
import * as portalCrypto from '../../base44/shared/client-portal-security.ts';
import {open,lstat,readdir} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';
import {X509Certificate,createPrivateKey,createHmac} from 'node:crypto';
import {verifyNativeCompanyIdentityRole} from './native-company-identity.mjs';
import {privatePlatformApprovalSignature,privatePlatformOrigins} from './native-private-platform-mtls.mjs';
import {renewalPrincipalFunctions} from './native-platform-principal.mjs';
import {loadNativeStaffUi} from './native-staff-ui.mjs';
import {validCrmMarkerAuthorization} from './native-crm-duplicate-marker.mjs';
import {boundContractVersionMetadata} from './native-contract-version-metadata.mjs';
import {checkedPrivateStaffDisplayFunctionPool} from './native-private-staff-display-function.mjs';

export const privateRoles=Object.freeze({
 auth:'nextos_app_auth',audit:'nextos_app_audit',limiter:'nextos_app_limiter',
 projects:'nextos_app_projects',portal:'nextos_app_portal',clients:'nextos_app_clients',
 deliveries:'nextos_app_deliveries',crm:'nextos_app_crm',operational:'nextos_app_operational',
 social_state:'nextos_app_social_state',social_federation:'nextos_app_social_federation',
 google_enroll:'nextos_app_google_enroll'
});
const keyNames=['audit','limiter','identifier','portal','crm','operational'];
const invalid=()=>Error('PRIVATE_RUNTIME_CONFIG_INVALID');
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
export function parsePrivateSettings(value){
 if(!plain(value)||Object.keys(value).some(k=>!['database','port','firstAccess','portalPdfs','portalPdfVersions','salesSandbox','salesPreview','platformPrincipal','driveConsent','googleOnly','pushOptOut','companyIdentityRead','privatePlatformActivation','privatePlatformOrigin','publicPrincipalRenewal','staffDisplayNameEdit','contractVersionMetadataRead','crmDuplicateMarkerAuthorization','cycleReconciliationRelease','projectTaskLifecycleAuthorization','manualAgendaAuthorization','contractNoteAuthorization','catalogDraftMetadataAuthorization','operationalSignedPolicy'].includes(k))
 ||typeof value.database!=='string'||!/^nextos(?:_migration_[a-z0-9_]{3,60})?$/.test(value.database)
 ||!Number.isInteger(value.port)||value.port<1024||value.port>65535
 ||(value.firstAccess!==undefined&&typeof value.firstAccess!=='boolean')
 ||(value.googleOnly!==undefined&&typeof value.googleOnly!=='boolean')
 ||(value.portalPdfs!==undefined&&typeof value.portalPdfs!=='boolean')
 ||(value.portalPdfVersions!==undefined&&typeof value.portalPdfVersions!=='boolean')
 ||(value.portalPdfVersions===true&&value.portalPdfs!==true)
 ||(value.portalPdfs===true&&!value.database.startsWith('nextos_migration_'))
 ||(value.driveConsent!==undefined&&typeof value.driveConsent!=='boolean')
 ||(value.driveConsent===true&&(!value.database.startsWith('nextos_migration_')||value.salesSandbox===true))
 ||(value.privatePlatformActivation!==undefined&&typeof value.privatePlatformActivation!=='boolean')
 ||(value.privatePlatformActivation===true&&(value.platformPrincipal!==true||value.googleOnly!==true||value.salesSandbox===true||value.firstAccess===true))
 ||(value.privatePlatformOrigin!==undefined&&(value.privatePlatformActivation!==true||!privatePlatformOrigins.includes(value.privatePlatformOrigin)))
 ||(value.publicPrincipalRenewal!==undefined&&typeof value.publicPrincipalRenewal!=='boolean')
 ||(value.publicPrincipalRenewal===true&&(value.platformPrincipal!==true||value.googleOnly!==true||
     value.privatePlatformActivation===true||value.firstAccess===true||value.salesSandbox===true||value.salesPreview===true))
 ||(value.platformPrincipal!==undefined&&typeof value.platformPrincipal!=='boolean')
 ||(value.platformPrincipal===true&&!value.database.startsWith('nextos_migration_'))
 ||(value.salesPreview!==undefined&&typeof value.salesPreview!=='boolean')
 ||(value.salesPreview===true&&(!value.database.startsWith('nextos_migration_')||value.salesSandbox===true))
 ||(value.companyIdentityRead!==undefined&&typeof value.companyIdentityRead!=='boolean')
 ||(value.companyIdentityRead===true&&(!value.database.startsWith('nextos_migration_')||value.salesSandbox===true))
 ||(value.pushOptOut!==undefined&&typeof value.pushOptOut!=='boolean')
 ||(value.pushOptOut===true&&(!value.database.startsWith('nextos_migration_')||value.salesSandbox===true))
 ||(value.crmDuplicateMarkerAuthorization!==undefined&&(
  !validCrmMarkerAuthorization(value.crmDuplicateMarkerAuthorization)||
  !value.database.startsWith('nextos_migration_')||value.googleOnly!==true||value.firstAccess===true||
  value.privatePlatformActivation===true||value.salesSandbox===true||value.salesPreview===true))
 ||(value.cycleReconciliationRelease!==undefined&&(
  !validCycleReleaseScope(value.cycleReconciliationRelease)||value.database!==cycleReleaseDatabase||
  value.googleOnly!==true||value.privatePlatformActivation===true||value.salesSandbox===true||value.salesPreview===true||value.firstAccess===true))
 ||(value.contractNoteAuthorization!==undefined&&(!validContractNoteNomination(value.contractNoteAuthorization)||
  value.database!==contractNoteDatabase||value.googleOnly!==true||value.privatePlatformActivation===true||
  value.salesSandbox===true||value.salesPreview===true||value.firstAccess===true))
 ||(value.catalogDraftMetadataAuthorization!==undefined&&(!validCatalogDraftNomination(value.catalogDraftMetadataAuthorization)||
  value.database!==catalogDraftDatabase||value.googleOnly!==true||value.privatePlatformActivation===true||
  value.salesSandbox===true||value.salesPreview===true||value.firstAccess===true))
 ||(value.projectTaskLifecycleAuthorization!==undefined&&(!validProjectTaskNomination(value.projectTaskLifecycleAuthorization)||
  value.database!==projectTaskReleaseDatabase||value.googleOnly!==true||value.privatePlatformActivation===true||
  value.salesSandbox===true||value.salesPreview===true||value.firstAccess===true))
 ||(value.operationalSignedPolicy!==undefined&&value.operationalSignedPolicy!==true)
 ||(value.operationalSignedPolicy===true&&(value.database!==contractNoteDatabase||value.googleOnly!==true||
  value.privatePlatformActivation===true||value.firstAccess===true||value.salesSandbox===true||value.salesPreview===true||
  value.manualAgendaAuthorization!==undefined||value.contractNoteAuthorization!==undefined))
 ||(value.manualAgendaAuthorization!==undefined&&(!validProjectTaskNomination(value.manualAgendaAuthorization)||
  value.database!==projectTaskReleaseDatabase||value.googleOnly!==true||value.privatePlatformActivation===true||
  value.salesSandbox===true||value.salesPreview===true||value.firstAccess===true))
 ||(value.contractVersionMetadataRead!==undefined&&typeof value.contractVersionMetadataRead!=='boolean')
 ||(value.contractVersionMetadataRead===true&&(!value.database.startsWith('nextos_migration_')||value.salesSandbox===true||value.salesPreview===true||value.privatePlatformActivation===true||value.firstAccess===true))
 ||(value.staffDisplayNameEdit!==undefined&&typeof value.staffDisplayNameEdit!=='boolean')
 ||(value.staffDisplayNameEdit===true&&(!value.database.startsWith('nextos_migration_')||value.privatePlatformActivation===true||value.salesSandbox===true||value.salesPreview===true||value.firstAccess===true))
 ||(value.salesSandbox!==undefined&&typeof value.salesSandbox!=='boolean')
 ||(value.salesSandbox===true&&!/^nextos_migration_sales_[a-z0-9_]{3,48}$/.test(value.database)))throw invalid();
 return {database:value.database,port:value.port,...(value.contractVersionMetadataRead===true?{contractVersionMetadataRead:true}:{}),...(value.operationalSignedPolicy===true?{operationalSignedPolicy:true}:{}),...(value.catalogDraftMetadataAuthorization===undefined?{}:{catalogDraftMetadataAuthorization:{...value.catalogDraftMetadataAuthorization}}),...(value.contractNoteAuthorization===undefined?{}:{contractNoteAuthorization:{...value.contractNoteAuthorization}}),...(value.manualAgendaAuthorization===undefined?{}:{manualAgendaAuthorization:{...value.manualAgendaAuthorization}}),...(value.projectTaskLifecycleAuthorization===undefined?{}:{projectTaskLifecycleAuthorization:{...value.projectTaskLifecycleAuthorization}}),...(value.cycleReconciliationRelease===undefined?{}:{cycleReconciliationRelease:copyCycleReleaseScope(value.cycleReconciliationRelease)}),...(value.crmDuplicateMarkerAuthorization===undefined?{}:{crmDuplicateMarkerAuthorization:{...value.crmDuplicateMarkerAuthorization}}),...(value.staffDisplayNameEdit===true?{staffDisplayNameEdit:true}:{}),...(value.publicPrincipalRenewal===true?{publicPrincipalRenewal:true}:{}),...(value.privatePlatformOrigin===undefined?{}:{privatePlatformOrigin:value.privatePlatformOrigin}),...(value.privatePlatformActivation===true?{privatePlatformActivation:true}:{}),firstAccess:value.firstAccess===true,portalPdfs:value.portalPdfs===true,...(value.googleOnly===true?{googleOnly:true}:{}),...(value.portalPdfVersions===true?{portalPdfVersions:true}:{}),...(value.salesPreview===true?{salesPreview:true}:{}),...(value.salesSandbox===true?{salesSandbox:true}:{}),...(value.platformPrincipal===true?{platformPrincipal:true}:{}),...(value.driveConsent===true?{driveConsent:true}:{}),...(value.pushOptOut===true?{pushOptOut:true}:{}),...(value.companyIdentityRead===true?{companyIdentityRead:true}:{})};
}
export function privateDbConfig(database,kind,password){
 if(!Object.hasOwn(privateRoles,kind)||!/^nextos(?:_migration_[a-z0-9_]{3,60})?$/.test(database)
 ||typeof password!=='string'||!(/^[a-f0-9]{64}$/.test(password)))throw invalid();
 return {host:'/run/nextos/postgres',port:5432,database,user:privateRoles[kind],password,
  ssl:false,max:2,connectionTimeoutMillis:3000,statement_timeout:15000,idleTimeoutMillis:10000,
  application_name:'nextos-private-'+kind};
}
const systemdCredentialDirectory='/run/credentials/nextos-private.service';
export async function privateCredentialModeAllowed(dir,stat,uid,inspectDirectory=lstat){
 if(!stat.isFile()||![0,uid].includes(stat.uid))return false;
 if((stat.mode&0o077)===0)return true;
 // systemd grants the unit user read access via an ACL. Its mask appears
 // as group-read in stat; never accept that mode in ordinary directories.
 if(dir!==systemdCredentialDirectory||!(uid>0)||stat.uid!==0||stat.gid!==0||
    (stat.mode&0o7777)!==0o440)return false;
 for(const path of ['/','/run','/run/credentials',systemdCredentialDirectory]){
  const parent=await inspectDirectory(path);
  if(!parent.isDirectory()||parent.uid!==0||(parent.mode&0o022)!==0)return false;
 }
 return true;
}
export async function readPrivateCredential(dir,name,max){
 if(!/^[a-z][a-z0-9_-]{0,80}$/.test(name)||!Number.isInteger(max)||max<1)throw invalid();
 const file=await open(join(dir,name),constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const stat=await file.stat();
  if(stat.size<1||stat.size>max||!(await privateCredentialModeAllowed(dir,stat,process.getuid())))throw invalid();
  return await file.readFile('utf8');
 }finally{await file.close();}
}
export function parsePrivateKeys(values){
 if(!plain(values)||keyNames.some(k=>typeof values[k]!=='string'||!/^[a-f0-9]{64}$/.test(values[k]))
 ||new Set(keyNames.map(k=>values[k])).size!==keyNames.length)throw invalid();
 return Object.fromEntries(keyNames.map(k=>[k,Buffer.from(values[k],'hex')]));
}
export function parsePrivateGoogle(value){
 if(!plain(value)||Object.keys(value).length!==2||
 typeof value.clientId!=='string'||!/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(value.clientId)||
 value.clientId.length>255||typeof value.clientSecret!=='string'||!value.clientSecret||value.clientSecret.length>2048)throw invalid();
 return {clientId:value.clientId,clientSecret:value.clientSecret};
}
export function verifyPrivateTls(cert,key,now=Date.now(),hostname='nextflowss.com'){
 const leaf=new X509Certificate(cert);
 if(!privatePlatformOrigins.includes('https://'+hostname)||!leaf.checkHost(hostname,{subject:'never'})||!leaf.checkPrivateKey(createPrivateKey(key))
 ||Date.parse(leaf.validFrom)>now||Date.parse(leaf.validTo)<=now)throw invalid();
 return {cert,key,minVersion:'TLSv1.2'};
}
const roleQuery="SELECT current_user AS role, current_database() AS database, session_user=current_user AS direct_login, "+
 "r.rolcanlogin, r.rolsuper, r.rolcreaterole, r.rolcreatedb, r.rolreplication, r.rolbypassrls, r.rolinherit, "+
 "NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE member=r.oid) AS independent, "+
 "NOT EXISTS(SELECT 1 FROM pg_database WHERE datdba=r.oid) AND NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspowner=r.oid) "+
 "AND NOT EXISTS(SELECT 1 FROM pg_class WHERE relowner=r.oid) AND NOT EXISTS(SELECT 1 FROM pg_proc WHERE proowner=r.oid) AS nonowner, "+
 "NOT has_database_privilege(current_user,current_database(),'CREATE') AND "+
 "NOT EXISTS(SELECT 1 FROM pg_namespace WHERE left(nspname,7)='nextos_' AND has_schema_privilege(current_user,oid,'CREATE')) AS no_ddl, "+
 // Resolve through catalog OIDs: name lookup requires schema USAGE even when checking denial.
 "(SELECT has_column_privilege(current_user,c.oid,a.attnum,'SELECT') FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "+
 "JOIN pg_attribute a ON a.attrelid=c.oid WHERE n.nspname='nextos_auth' AND c.relname='identity' "+
 "AND a.attname='password_hash' AND a.attnum>0 AND NOT a.attisdropped) AS password_read, "+
 "NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "+
 "WHERE left(n.nspname,7)='nextos_' AND c.relkind IN ('r','p','v') "+
 "AND (c.relname IN ('identity','membership','operational_profile','operational_company','google_invitation_issuance_scope') OR right(c.relname,5)='_gate') "+
 "AND (has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE') OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE'))) AS no_activation "+
 "FROM pg_roles r WHERE r.rolname=current_user";
const requiredPrivilege={
 auth:"has_table_privilege(current_user,'nextos_auth.session','SELECT') AND has_table_privilege(current_user,'nextos_auth.session','INSERT') AND has_table_privilege(current_user,'nextos_auth.session','DELETE')",
 audit:"has_column_privilege(current_user,'nextos_privacy.auth_event','id','INSERT')",
 limiter:"has_table_privilege(current_user,'nextos_privacy.staff_global_attempt','UPDATE')",
 projects:"has_table_privilege(current_user,'nextos_read_model.project','SELECT')",
 portal:"has_table_privilege(current_user,'nextos_portal_pilot.eligible_link','SELECT') AND has_table_privilege(current_user,'nextos_portal_pilot.portal_session','INSERT')",
 clients:"has_table_privilege(current_user,'nextos_read_model.client_summary','SELECT')",
 deliveries:"has_table_privilege(current_user,'nextos_read_model.staff_delivery_item','SELECT')",
 crm:"has_column_privilege(current_user,'nextos_native.client','payload','UPDATE')",
 operational:"has_table_privilege(current_user,'nextos_native.operational_record','SELECT') AND has_column_privilege(current_user,'nextos_native.operational_record','payload','UPDATE')",
 social_state:"has_table_privilege(current_user,'nextos_auth.social_flow','INSERT')",
 social_federation:"has_function_privilege(current_user,'nextos_auth.issue_social_session(text,text,text,text,timestamptz)','EXECUTE')",
 google_enroll:"has_function_privilege(current_user,'nextos_auth.redeem_google_staff_invitation(text,text,text,text,text)','EXECUTE')"
};
function validatePrivateRoleRow(rows,role,database,canReadPassword){
 const row=rows[0];
 if(rows.length!==1||row.role!==role||row.database!==database||
 !['direct_login','rolcanlogin','independent','nonowner','no_ddl','no_activation'].every(k=>row[k]===true)||
 !['rolsuper','rolcreaterole','rolcreatedb','rolreplication','rolbypassrls','rolinherit'].every(k=>row[k]===false)||
 row.password_read!==canReadPassword)throw Error('PRIVATE_RUNTIME_ROLE_INVALID');
}
const principalRole='nextos_app_google_principal';
const principalFunctions=[
 'nextos_platform.issue_google_principal_session(uuid,text,text,text,timestamptz)',
 'nextos_platform.is_configured_google_principal(uuid,text,text)',
];
export async function openPrivateGooglePrincipal({Pool,database,password,grantId,excluded=[],privateActivation=false,renewalOnly=false}={}){
 if(typeof privateActivation!=='boolean'||typeof renewalOnly!=='boolean'||(privateActivation&&renewalOnly)||typeof Pool!=='function'||typeof database!=='string'||!/^nextos_migration_[a-z0-9_]{3,60}$/.test(database)||
    typeof password!=='string'||!(/^[a-f0-9]{64}$/.test(password))||excluded.includes(password)||
    typeof grantId!=='string'||!(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(grantId)))throw invalid();
 const role=renewalOnly?'nextos_app_google_renewal':principalRole;
 const signatures=renewalOnly?[renewalPrincipalFunctions.issuer+'(uuid,text,text,text,timestamptz)',
  renewalPrincipalFunctions.reservation+'(uuid,text,text)']:principalFunctions;
 const pool=new Pool({...privateDbConfig(database,'social_federation',password),user:role,
  application_name:renewalOnly?'nextos-public-google-renewal':'nextos-private-google-principal'});
 try{
  pool.on('error',()=>console.error('NEXTOS_PRIVATE_PRINCIPAL_IDLE_DB_ERROR'));
  validatePrivateRoleRow((await pool.query(roleQuery)).rows,role,database,false);
  const {rows}=await pool.query(`
   SELECT has_schema_privilege(current_user,'nextos_platform','USAGE')
    AND has_function_privilege(current_user,$1::text,'EXECUTE')
    AND has_function_privilege(current_user,$2::text,'EXECUTE')
    AND ($3::text IS NULL OR has_function_privilege(current_user,$3::text,'EXECUTE'))
    AND NOT EXISTS(SELECT 1 FROM pg_namespace n WHERE left(n.nspname,7)='nextos_'
      AND n.nspname<>'nextos_platform' AND has_schema_privilege(current_user,n.oid,'USAGE'))
    AND NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='nextos_platform' AND p.oid NOT IN (to_regprocedure($1::text),to_regprocedure($2::text))
      AND ($3::text IS NULL OR p.oid<>to_regprocedure($3::text))
      AND has_function_privilege(current_user,p.oid,'EXECUTE'))
    AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='nextos_platform' AND c.relkind IN ('r','p','v')
      AND (has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
        OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER'))) AS permitted`,[...signatures,privateActivation?privatePlatformApprovalSignature:null]);
  if(rows.length!==1||rows[0].permitted!==true)throw Error('PRIVATE_RUNTIME_ROLE_INVALID');
  return {issuerPool:pool,grantId,...(renewalOnly?{renewalOnly:true}:{})};
 }catch(error){await pool.end();throw error;}
}
export async function verifyPrivateRole(pool,kind,database){
 if(!Object.hasOwn(privateRoles,kind))throw invalid();
 const {rows}=await pool.query(roleQuery);
 validatePrivateRoleRow(rows,privateRoles[kind],database,kind==='auth');
 const check=await pool.query('SELECT '+requiredPrivilege[kind]+' AS permitted');
 if(check.rows.length!==1||check.rows[0].permitted!==true)throw Error('PRIVATE_RUNTIME_ROLE_INVALID');
}
export async function openPrivatePools({Pool,database,passwords}){
 if(!plain(passwords)||Object.keys(passwords).length!==Object.keys(privateRoles).length||
 new Set(Object.values(passwords)).size!==Object.keys(privateRoles).length)throw invalid();
 const pools={};
 try{
  for(const kind of Object.keys(privateRoles)){
   const pool=new Pool(privateDbConfig(database,kind,passwords[kind]));
   pools[kind]=pool;
   pool.on('error',()=>console.error('NEXTOS_PRIVATE_IDLE_DB_ERROR'));
   await verifyPrivateRole(pool,kind,database);
  }
  return pools;
 }catch(error){await closePrivatePools(pools);throw error;}
}
export async function closePrivatePools(pools){
 await Promise.allSettled(Object.values(pools).map(p=>p.end()));
}
export function privateTransaction(pool){
 return async fn=>{
  const client=await pool.connect();
  let broken=false;
  try{
   await client.query('BEGIN');
   const result=await fn(client);
   await client.query('COMMIT');
   return result;
  }catch(error){
   try{await client.query('ROLLBACK');}catch{broken=true;}
   throw error;
  }finally{client.release(broken);}
 };
}
async function artifact(path,max){
 const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>max)throw invalid();return await f.readFile();}
 finally{await f.close();}
}
export async function loadPrivateAssets(base){
 const login=join(base,'login','dist'),portal=join(base,'react','dist');
 const nativeLoginAssets={
  html:await artifact(join(login,'index.html'),2_000_000),
  js:await artifact(join(login,'login.js'),2_000_000),
  css:await artifact(join(login,'login.css'),2_000_000)
 };
 const reactAssets=new Map([['/index.html',['text/html',await artifact(join(portal,'index.html'),2_000_000)]]]);
 const assetsDir=join(portal,'assets');
 if(!(await lstat(assetsDir)).isDirectory())throw invalid();
 let total=0;
 for(const f of await readdir(assetsDir,{withFileTypes:true})){
  if(!f.isFile()||!/^[A-Za-z0-9_-]+\.(?:js|css)$/.test(f.name))throw invalid();
  const bytes=await artifact(join(assetsDir,f.name),8_000_000);
  total+=bytes.length;if(total>32_000_000)throw invalid();
  reactAssets.set('/assets/'+f.name,[f.name.endsWith('.js')?'text/javascript':'text/css',bytes]);
 }
 if(![...reactAssets.keys()].some(k=>k.endsWith('.js')))throw invalid();
 return {nativeLoginAssets,reactAssets,nativeStaffAssets:await loadNativeStaffUi({dist:join(base,'original-ui','dist')})};
}
// Use the existing verified operational role; this check does not grant access,
// read device rows, change a gate, or contact a provider.
export async function checkPrivatePushOptOutRole(pool){
 const {rows}=await pool.query(`SELECT
  COALESCE((SELECT
   has_column_privilege(current_user,c.oid,'company_id','SELECT')
   AND has_column_privilege(current_user,c.oid,'identity_id','SELECT')
   AND has_column_privilege(current_user,c.oid,'endpoint_hash','SELECT')
   AND has_column_privilege(current_user,c.oid,'active','SELECT')
   AND has_column_privilege(current_user,c.oid,'active','UPDATE')
   AND has_column_privilege(current_user,c.oid,'disabled_at','UPDATE')
   AND has_column_privilege(current_user,c.oid,'last_seen_at','UPDATE')
   AND NOT has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE')
   AND NOT EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
    AND a.attname IN ('subscription_id','company_id','identity_id','endpoint_hash','subscribed_at')
    AND has_column_privilege(current_user,c.oid,a.attnum,'UPDATE'))
   FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='nextos_native' AND c.relname='push_subscription' AND c.relkind='r'),false)
  AND COALESCE((SELECT NOT has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE')
   AND NOT has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE')
   FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='nextos_native' AND c.relname='push_gate' AND c.relkind='r'),false) AS permitted`);
 if(rows.length!==1||rows[0].permitted!==true)throw Error('PRIVATE_RUNTIME_ROLE_INVALID');
}
export async function createPrivateHandler({origin,pools,keys,google,firstAccess=false,googleOnly=false,assets,portalPdfVersions=false,readPrivatePdf=async()=>null,sandbox,salesPreview,platformPrincipal,privateGoogleProof,privatePlatform,driveConsent,pushOptOutKey,companyIdentityRead=false,contractMetadataPool,staffDisplayFunctionPool,crmDuplicateMarkerAuthorization,cycleReconciliationRelease,projectTaskLifecycleAuthorization,manualAgendaAuthorization,contractNoteAuthorization,catalogDraftMetadataAuthorization,operationalSignedPolicy}){
 const contractMetadata=boundContractVersionMetadata(contractMetadataPool);
 if(contractMetadata!==undefined){
  if(privatePlatform||privateGoogleProof||sandbox||salesPreview||firstAccess||
    [...Object.values(pools),staffDisplayFunctionPool,platformPrincipal?.issuerPool,driveConsent?.statePool,driveConsent?.vaultPool].includes(contractMetadataPool))throw invalid();
  const {rows}=await pools.operational.query('SELECT current_database() AS database');
  if(rows.length!==1||rows[0].database!==contractMetadata.database)throw invalid();
 }
 const displayFunction=checkedPrivateStaffDisplayFunctionPool(staffDisplayFunctionPool);
 if(staffDisplayFunctionPool!==undefined){
  const verifiedDatabase=displayFunction?.database;
  if(!verifiedDatabase||[...Object.values(pools),platformPrincipal?.issuerPool,driveConsent?.statePool,driveConsent?.vaultPool].includes(staffDisplayFunctionPool)||
     privatePlatform||privateGoogleProof||sandbox||salesPreview||firstAccess)throw invalid();
  // Compare to the actual operational connection, not a request body or host.
  // The display registry is not a switch for any auth or readiness gate.
  const {rows}=await pools.operational.query('SELECT current_database() AS database');
  if(rows.length!==1||rows[0].database!==verifiedDatabase)throw invalid();
 }
 if(crmDuplicateMarkerAuthorization!==undefined&&(!validCrmMarkerAuthorization(crmDuplicateMarkerAuthorization)||!googleOnly||privatePlatform||privateGoogleProof||sandbox||salesPreview||firstAccess))throw invalid();
 if(catalogDraftMetadataAuthorization!==undefined){
  if(!validCatalogDraftNomination(catalogDraftMetadataAuthorization)||origin!==catalogDraftOrigin||!googleOnly||
   privatePlatform||privateGoogleProof||sandbox||salesPreview||firstAccess)throw invalid();
  const {rows}=await pools.operational.query('SELECT current_database() AS database');
  if(rows.length!==1||rows[0].database!==catalogDraftDatabase)throw invalid();
 }
 let operationalPolicy;
 if(operationalSignedPolicy!==undefined){
  if(origin!==contractNoteOrigin||!googleOnly||privatePlatform||privateGoogleProof||sandbox||salesPreview||firstAccess||manualAgendaAuthorization!==undefined||contractNoteAuthorization!==undefined)throw invalid();
  const {rows}=await pools.operational.query('SELECT current_database() AS database');
  if(rows.length!==1||rows[0].database!==contractNoteDatabase)throw invalid();
  operationalPolicy=openNativeOperationalPolicy({envelope:operationalSignedPolicy.envelope,verifyKey:operationalSignedPolicy.verifyKey,origin,database:rows[0].database});
 }
 if(contractNoteAuthorization!==undefined){
  if(!validContractNoteNomination(contractNoteAuthorization)||origin!==contractNoteOrigin||!googleOnly||
   privatePlatform||privateGoogleProof||sandbox||salesPreview||firstAccess)throw invalid();
  const {rows}=await pools.operational.query('SELECT current_database() AS database');
  if(rows.length!==1||rows[0].database!==contractNoteDatabase)throw invalid();
 }
 for(const nomination of [projectTaskLifecycleAuthorization,manualAgendaAuthorization])if(nomination!==undefined){
  if(!validProjectTaskNomination(nomination)||origin!==projectTaskReleaseOrigin||!googleOnly||
   privatePlatform||privateGoogleProof||sandbox||salesPreview||firstAccess)throw invalid();
  const {rows}=await pools.operational.query('SELECT current_database() AS database');
  if(rows.length!==1||rows[0].database!==projectTaskReleaseDatabase)throw invalid();
 }
 let cycleRelease;
 if(cycleReconciliationRelease!==undefined){
  if(!validCycleReleaseScope(cycleReconciliationRelease)||origin!==cycleReleaseOrigin||!googleOnly||
   privatePlatform||privateGoogleProof||sandbox||salesPreview||firstAccess)throw invalid();
  const {rows}=await pools.operational.query(cycleReleaseRoleCheck);
  if(rows.length!==1||rows[0].database!==cycleReleaseDatabase||rows[0].allowed!==true)throw Error('CYCLE_RELEASE_ROLE_INVALID');
  cycleRelease={withTransaction:privateTransaction(pools.operational),
   key:createHmac('sha256',keys.operational).update('nextos:manual-cycle-confirmation:v1').digest(),
   releaseScope:copyCycleReleaseScope(cycleReconciliationRelease)};
 }
 if(privateGoogleProof!==undefined&&(sandbox!==undefined||!googleOnly))throw invalid();
 if(privatePlatform!==undefined&&(!platformPrincipal||privateGoogleProof!==undefined||sandbox!==undefined||
  !googleOnly||typeof privatePlatform?.resolveReviewedBrowser!=='function'||
  typeof privatePlatform?.hasArmedApproval!=='function'))throw invalid();

 if(typeof companyIdentityRead!=='boolean'||(companyIdentityRead&&sandbox!==undefined))throw invalid();
 if(companyIdentityRead)await verifyNativeCompanyIdentityRole(pools.operational);
 if(pushOptOutKey!==undefined){
  if(sandbox!==undefined||!Buffer.isBuffer(pushOptOutKey)||pushOptOutKey.length!==32
   ||Object.values(keys).some(key=>pushOptOutKey.equals(key))
   ||[driveConsent?.key,driveConsent?.vaultKey].some(key=>Buffer.isBuffer(key)&&pushOptOutKey.equals(key)))throw invalid();
  await checkPrivatePushOptOutRole(pools.operational);
 }
 if(salesPreview!==undefined&&sandbox!==undefined)throw TypeError('Choose one sales mode');
 if(platformPrincipal?.renewalOnly===true&&(origin!=='https://www.nextflowss.com'||firstAccess||!googleOnly||privatePlatform||privateGoogleProof||sandbox||salesPreview))
  throw invalid();
 if(platformPrincipal!==undefined&&Object.values(pools).includes(platformPrincipal?.issuerPool))
  throw TypeError('Platform principal issuer cannot reuse a private runtime pool');
 if(driveConsent!==undefined){
  const used=[...Object.values(pools),platformPrincipal?.issuerPool];
  if(!driveConsent?.statePool||!driveConsent?.vaultPool||driveConsent.statePool===driveConsent.vaultPool||
     used.includes(driveConsent.statePool)||used.includes(driveConsent.vaultPool))
   throw TypeError('Drive consent requires two dedicated private pools');
 }
 if(portalPdfVersions)await pools.portal.query(
  'SELECT link_hash,company_id,client_id,scope_type,scope_id,version_id,source_version,object_id,approved_at,revoked_at FROM nextos_portal_pilot.approved_client_pdf_version WHERE false');
 const config={
  origin,pools:Object.fromEntries(['auth','audit','limiter','projects','portal','clients','deliveries'].map(k=>[k,pools[k]])),
  staffKeys:{auditKey:keys.audit,limiterKey:keys.limiter},identifierKey:keys.identifier,
  portalKey:keys.portal.toString('hex'),portalCrypto,
  crmEdit:{withTransaction:privateTransaction(pools.crm),key:keys.crm},
  operational:{withTransaction:privateTransaction(pools.operational),key:keys.operational,threeStageEnabled:false,requireFinanceNomination:true,companyIdentityRead,crmDuplicateMarkerAuthorization,projectTaskLifecycleAuthorization,manualAgendaAuthorization,contractNoteAuthorization,catalogDraftMetadataAuthorization,operationalPolicy,
    ...(cycleRelease===undefined?{}:{cycleReconciliationQa:cycleRelease}),
    ...(displayFunction===undefined?{}:{staffDisplayCapability:displayFunction.capability}),
    ...(contractMetadata===undefined?{}:{contractVersionMetadata:contractMetadata}),
   ...(pushOptOutKey===undefined?{}:{push:{key:pushOptOutKey,optOutOnly:true}})},
  social:{providers:{google},statePool:pools.social_state,federationPool:pools.social_federation,
   ...(firstAccess?{enrollmentPool:pools.google_enroll}:{}),checkoutActivation:sandbox?.checkoutActivation,
   ...(platformPrincipal===undefined?{}:{platformPrincipal}),
   ...(privateGoogleProof===undefined?{}:{privateGoogleProof}),
   ...(privatePlatform===undefined?{}:{privatePlatform:{hasArmedApproval:ref=>privatePlatform.hasArmedApproval(ref),
    resolveReviewedBrowser:req=>{
     if(req.socket.remoteAddress!=='127.0.0.1'||req.socket.encrypted!==true||
      ['forwarded','x-forwarded-for','x-forwarded-host','x-forwarded-proto'].some(h=>req.headers[h]!==undefined))return null;
     return privatePlatform.resolveReviewedBrowser(req);
    }}})},

  sales:salesPreview===undefined?sandbox?.sales:{assets:salesPreview,preview:true},
  driveConsent,
  ...assets,
  // File delivery remains closed until private bytes and bindings are reconciled.
  readPrivatePdf,portalPdfVersions,googleOnly
 };
 return createUnifiedCandidate(config);
}
