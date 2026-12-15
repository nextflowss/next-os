// Systemd one-shot entry point. Private credentials only; never run as owner.
import {open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';
import {nativeWorkerDbConfig} from './native-worker-db-config.mjs';
import {createDailyMaintenanceScheduler} from './native-daily-scheduler.mjs';
import {executeNativeDailyMaintenance} from './native-maintenance.mjs';
import {createCycleDriveWorker} from './native-cycle-drive-worker.mjs';
import {createCalendarWorker} from './native-calendar-worker.mjs';
import {checkDriveProvider} from './native-drive-provider-preflight.mjs';
import {createGoogleDriveCredentialResolver,createGoogleCalendarCredentialResolver,runWorkerTick} from './native-worker-tick.mjs';
async function credential(dir,name,max){
 const f=await open(join(dir,name),constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const s=await f.stat();
  if(!s.isFile()||s.size<1||s.size>max||(s.mode&0o077)!==0||![0,process.getuid()].includes(s.uid))throw Error('WORKER_CREDENTIAL_INVALID');
  return await f.readFile('utf8');
 }finally{await f.close();}
}
async function main(){
 const [kind,mode,...extra]=process.argv.slice(2);
 if(!['maintenance','drive','calendar'].includes(kind)||!(['--check','--run'].includes(mode)||kind==='drive'&&mode==='--provider-check')||extra.length||typeof process.getuid!=='function'||process.getuid()===0)throw Error('WORKER_ARGUMENT_INVALID');
 const runtimes={maintenance:['nextos-maintenance','nextos_scheduler'],drive:['nextos-cycle-drive','nextos_drive_worker'],calendar:['nextos-calendar','nextos_calendar_worker']};
 const [defaultUnit,role]=runtimes[kind];
 const unit=mode==='--provider-check'?'nextos-drive-provider-check':defaultUnit;
 const dir=process.env.CREDENTIALS_DIRECTORY;
 if(dir!=='/run/credentials/'+unit+'.service')throw Error('WORKER_CREDENTIAL_INVALID');
 const resolver=kind==='maintenance'?null:(kind==='calendar'?createGoogleCalendarCredentialResolver:createGoogleDriveCredentialResolver)(JSON.parse(await credential(dir,'google-credentials',1024*1024)));
 if(mode==='--provider-check'){
  const target=JSON.parse(await credential(dir,'drive-target',4096));
  console.log(JSON.stringify(await checkDriveProvider({target,getAccessToken:resolver})));
  return true;
 }
 const dbConfig=nativeWorkerDbConfig((await credential(dir,'db-uri',4096)).trim(),role);
 const {default:pg}=await import('pg');
 const db=new pg.Pool({...dbConfig,max:1,connectionTimeoutMillis:3000,statement_timeout:30000,idleTimeoutMillis:5000});
 const withConnection=async fn=>{
  const client=await db.connect();let broken=false;
  try{return await fn(client);}catch(error){broken=true;throw error;}finally{client.release(broken);}
 };
 const withTransaction=fn=>withConnection(async client=>{
  await client.query('BEGIN');
  try{const r=await fn(client);await client.query('COMMIT');return r;}catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}
 });
 try{
  const r=await db.query(`SELECT current_user AS name,r.rolsuper,r.rolcreaterole,r.rolcreatedb,r.rolreplication,r.rolbypassrls,
   has_column_privilege(current_user,'nextos_auth.identity','password_hash','SELECT') AS password_access,
   has_column_privilege(current_user,'nextos_native.daily_maintenance_gate','enabled','UPDATE') AS scheduler_gate_write,
   has_column_privilege(current_user,'nextos_native.cycle_drive_gate','enabled','UPDATE') AS drive_gate_write,
   has_table_privilege(current_user,'nextos_native.operational_record','DELETE') AS delete_access
   FROM pg_roles r WHERE r.rolname=current_user`);
  const policy=r.rows[0];
  if(r.rows.length!==1||policy.name!==role||Object.entries(policy).some(([k,v])=>k!=='name'&&v!==false))throw Error('WORKER_ROLE_INVALID');
  if(kind==='calendar'){
   const {rows}=await db.query(`SELECT
    has_any_column_privilege(current_user,'nextos_native.agenda_gate','UPDATE') AS agenda_gate_write,
    has_any_column_privilege(current_user,'nextos_native.calendar_sync_gate','UPDATE') AS calendar_gate_write,
    has_any_column_privilege(current_user,'nextos_native.operational_record','SELECT') AS raw_record_read,
    has_any_column_privilege(current_user,'nextos_native.operational_company','SELECT') AS raw_company_read,
    has_any_column_privilege(current_user,'nextos_native.operational_record','UPDATE') AS source_write,
    has_any_column_privilege(current_user,'nextos_native.operational_record','INSERT') AS source_insert,
    has_column_privilege(current_user,'nextos_native.calendar_sync_job','revision','UPDATE') AS revision_write,
    has_table_privilege(current_user,'nextos_native.calendar_sync_job','DELETE') AS job_delete,
    NOT has_table_privilege(current_user,'nextos_native.calendar_agenda_source','SELECT') AS missing_agenda_source,
    NOT has_table_privilege(current_user,'nextos_native.calendar_company_source','SELECT') AS missing_company_source,
    NOT has_column_privilege(current_user,'nextos_native.calendar_sync_job','status','UPDATE') AS missing_job_write`);
   if(rows.length!==1||Object.values(rows[0]).some(v=>v!==false))throw Error('WORKER_ROLE_INVALID');
  }
  if(mode==='--check'){console.log(JSON.stringify({kind,status:'configuration_checked',providerVerified:false,activated:false}));return true;}
  const worker=kind==='maintenance'?createDailyMaintenanceScheduler({withTransaction,maintenance:executeNativeDailyMaintenance}):kind==='drive'?createCycleDriveWorker({withConnection,getAccessToken:resolver}):createCalendarWorker({withConnection,getAccessToken:resolver});
  const report=await runWorkerTick({kind,worker});
  console.log(JSON.stringify(report));
  return report.blocked===0;
 }finally{await db.end().catch(()=>{});}
}
try{if(!await main())process.exitCode=1;}
catch(error){console.error(JSON.stringify({status:'blocked',code:['WORKER_ARGUMENT_INVALID','WORKER_CREDENTIAL_INVALID','WORKER_DATABASE_INVALID','WORKER_ROLE_INVALID','DRIVE_CREDENTIAL_UNAVAILABLE','CALENDAR_CREDENTIAL_UNAVAILABLE','DRIVE_PREFLIGHT_CONFIG','DRIVE_PREFLIGHT_OAUTH','DRIVE_PREFLIGHT_PROVIDER','DRIVE_PREFLIGHT_ACCOUNT','DRIVE_PREFLIGHT_QUOTA_UNKNOWN','DRIVE_PREFLIGHT_QUOTA_FULL','DRIVE_PREFLIGHT_ROOT'].includes(error?.message)?error.message:'WORKER_UNAVAILABLE'}));process.exitCode=1;}
