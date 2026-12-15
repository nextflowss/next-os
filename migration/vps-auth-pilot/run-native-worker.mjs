// Systemd one-shot entry point. Private credentials only; never run as owner.
import {open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';
import {createDailyMaintenanceScheduler} from './native-daily-scheduler.mjs';
import {executeNativeDailyMaintenance} from './native-maintenance.mjs';
import {createCycleDriveWorker} from './native-cycle-drive-worker.mjs';
import {createGoogleDriveCredentialResolver,runWorkerTick} from './native-worker-tick.mjs';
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
 if(!['maintenance','drive'].includes(kind)||!['--check','--run'].includes(mode)||extra.length||typeof process.getuid!=='function'||process.getuid()===0)throw Error('WORKER_ARGUMENT_INVALID');
 const unit=kind==='drive'?'nextos-cycle-drive':'nextos-maintenance',role=kind==='drive'?'nextos_drive_worker':'nextos_scheduler';
 const dir=process.env.CREDENTIALS_DIRECTORY;
 if(dir!=='/run/credentials/'+unit+'.service')throw Error('WORKER_CREDENTIAL_INVALID');
 const connectionString=(await credential(dir,'db-uri',4096)).trim(),url=new URL(connectionString);
 if(!['postgres:','postgresql:'].includes(url.protocol)||!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||
   decodeURIComponent(url.username)!==role||!url.password||!/^\/nextos_[a-z0-9_]{3,60}$/.test(url.pathname)||url.search||url.hash)throw Error('WORKER_DATABASE_INVALID');
 const resolver=kind==='drive'?createGoogleDriveCredentialResolver(JSON.parse(await credential(dir,'google-credentials',1024*1024))):null;
 const {default:pg}=await import('pg');
 const db=new pg.Pool({connectionString,max:1,connectionTimeoutMillis:3000,statement_timeout:30000,idleTimeoutMillis:5000});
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
  if(mode==='--check'){console.log(JSON.stringify({kind,status:'configuration_checked',providerVerified:false,activated:false}));return true;}
  const worker=kind==='maintenance'?createDailyMaintenanceScheduler({withTransaction,maintenance:executeNativeDailyMaintenance}):createCycleDriveWorker({withConnection,getAccessToken:resolver});
  const report=await runWorkerTick({kind,worker});
  console.log(JSON.stringify(report));
  return report.blocked===0;
 }finally{await db.end().catch(()=>{});}
}
try{if(!await main())process.exitCode=1;}
catch(error){console.error(JSON.stringify({status:'blocked',code:['WORKER_ARGUMENT_INVALID','WORKER_CREDENTIAL_INVALID','WORKER_DATABASE_INVALID','WORKER_ROLE_INVALID','DRIVE_CREDENTIAL_UNAVAILABLE'].includes(error?.message)?error.message:'WORKER_UNAVAILABLE'}));process.exitCode=1;}
