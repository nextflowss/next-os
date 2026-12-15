// Explicit local dry-run or isolated-only apply. The operator supplies an
// independently counted export and a dedicated secret file, never chat credentials.
import {readFile,stat} from 'node:fs/promises';
import {planOperationalBootstrap,bootstrapNativeOperational} from './native-operational-bootstrap.mjs';
async function json(path){
 const s=await stat(path);if(!s.isFile()||s.size>128*1024*1024)throw Error('invalid_snapshot_file');
 return JSON.parse(await readFile(path,'utf8'));
}
async function main(){
 const [mode,sourceFile,countsFile,connectionFile,...extra]=process.argv.slice(2);
 if(!['--check','--apply-isolated'].includes(mode)||!sourceFile||!countsFile||extra.length||mode==='--check'&&connectionFile||mode==='--apply-isolated'&&!connectionFile)throw Error('invalid_arguments');
 const source=await json(sourceFile),expectedCounts=await json(countsFile);
 if(mode==='--check'){
  const {report}=planOperationalBootstrap({source,expectedCounts});
  console.log(JSON.stringify(report,null,2));return report.outcome!=='blocked';
 }
 const secret=await stat(connectionFile);
 if(!secret.isFile()||(secret.mode&0o077)!==0||secret.size>4096)throw Error('invalid_connection_file');
 const connectionString=(await readFile(connectionFile,'utf8')).trim(),url=new URL(connectionString);
 if(!['postgres:','postgresql:'].includes(url.protocol)||!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||!/^\/nextos_migration_[a-z0-9_]{3,40}$/.test(url.pathname)||url.search||url.hash)throw Error('isolated_database_required');
 const {default:pg}=await import('pg');
 const db=new pg.Client({connectionString,connectionTimeoutMillis:3000,statement_timeout:30000});
 try{
  await db.connect();
  const identity=await db.query('SELECT current_database() AS name');
  if(identity.rows[0]?.name!==url.pathname.slice(1))throw Error('isolated_database_required');
  const report=await bootstrapNativeOperational({db,source,expectedCounts});
  console.log(JSON.stringify(report,null,2));return report.outcome==='matched_isolated_canonical_snapshot';
 }finally{await db.end().catch(()=>{});}
}
try{if(!await main())process.exitCode=1;}
catch(error){console.error(JSON.stringify({outcome:'blocked',code:['invalid_arguments','invalid_snapshot_file','invalid_connection_file','isolated_database_required'].includes(error?.message)?error.message:'bootstrap_unavailable'}));process.exitCode=1;}
