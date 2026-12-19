// Explicit local dry-run or isolated-only apply. The operator supplies an
// independently counted export and a dedicated secret file, never chat credentials.
import {readFile,stat} from 'node:fs/promises';
import {planOperationalBootstrap,bootstrapNativeOperational,compareNativeOperationalSnapshot} from './native-operational-bootstrap.mjs';
async function json(path,privateOnly=false){
 const s=await stat(path);if(!s.isFile()||s.size>128*1024*1024||(privateOnly&&(s.mode&0o077)!==0))throw Error('invalid_snapshot_file');
 return JSON.parse(await readFile(path,'utf8'));
}
async function main(){
 const [mode,sourceFile,countsFile,connectionFile,scopeFile,...extra]=process.argv.slice(2);
 const compare=mode==='--compare-read-only';
 if(!['--check','--apply-isolated','--compare-read-only'].includes(mode)||!sourceFile||!countsFile||extra.length||
  (mode==='--check'&&Boolean(connectionFile||scopeFile))||(mode==='--apply-isolated'&&(!connectionFile||scopeFile))||
  (compare&&(!connectionFile||!scopeFile)))throw Error('invalid_arguments');
 const source=await json(sourceFile,compare),expectedCounts=await json(countsFile,compare);
 const scope=compare?await json(scopeFile,true):null;
 if(mode==='--check'){
  const {report}=planOperationalBootstrap({source,expectedCounts});
  console.log(JSON.stringify(report,null,2));return report.outcome!=='blocked';
 }
 const secret=await stat(connectionFile);
 if(!secret.isFile()||(secret.mode&0o077)!==0||secret.size>4096)throw Error('invalid_connection_file');
 const connectionString=(await readFile(connectionFile,'utf8')).trim(),url=new URL(connectionString);
 const unix=compare&&url.hostname==='localhost'&&url.search==='?host=%2Frun%2Fnextos%2Fpostgres';
 if(!['postgres:','postgresql:'].includes(url.protocol)||!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||
  !/^\/nextos_migration_[a-z0-9_]{3,40}$/.test(url.pathname)||(url.search&&!unix)||url.hash)
  throw Error('isolated_database_required');
 const {default:pg}=await import('pg');
 const db=new pg.Client({connectionString,connectionTimeoutMillis:3000,statement_timeout:30000});
 try{
  await db.connect();
  const identity=await db.query('SELECT current_database() AS name');
  if(identity.rows[0]?.name!==url.pathname.slice(1))throw Error('isolated_database_required');
  if(compare){
   const role=await db.query(`SELECT NOT (rolsuper OR rolcreaterole OR rolreplication OR rolbypassrls)
    AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname IN ('nextos_native','nextos_read_model') AND c.relkind IN ('r','p')
        AND (pg_has_role(current_user,c.relowner,'MEMBER')
          OR has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE')
          OR has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE'))) AS scoped
    FROM pg_roles WHERE rolname=current_user`);
   if(role.rows[0]?.scoped!==true)throw Error('comparison_requires_read_only_role');
   const report=await compareNativeOperationalSnapshot({db,source,expectedCounts,companyId:scope?.companyId});
   console.log(JSON.stringify(report,null,2));return report.outcome==='canonical_snapshot_matches';
  }
  const report=await bootstrapNativeOperational({db,source,expectedCounts});
  console.log(JSON.stringify(report,null,2));return report.outcome==='matched_isolated_canonical_snapshot';
 }finally{await db.end().catch(()=>{});}
}
try{if(!await main())process.exitCode=1;}
catch(error){console.error(JSON.stringify({outcome:'blocked',code:['invalid_arguments','invalid_snapshot_file','invalid_connection_file','isolated_database_required','comparison_requires_read_only_role'].includes(error?.message)?error.message:'bootstrap_unavailable'}));process.exitCode=1;}
