// Private operator CLI. No app route, identity activation or OAuth capability.
import {constants} from 'node:fs';
import {open} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {checkDisabledStaffPair,stageDisabledStaffPair} from './native-staff-disabled-stage.mjs';

const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
export async function privateJson(path,max){
 if(typeof path!=='string'||!isAbsolute(path)||typeof process.getuid!=='function')throw Error('STAFF_PAIR_PRIVATE_FILE_REQUIRED');
 let file;
 try{
  file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  const s=await file.stat();
  if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o777)!==0o600||s.nlink!==1||s.size<2||s.size>max)
   throw Error('invalid_file_metadata');
  const bounded=Buffer.alloc(max+1);
  let bytes=0;
  while(bytes<bounded.length){
   const result=await file.read(bounded,bytes,bounded.length-bytes,null);
   if(result.bytesRead===0)break;
   bytes+=result.bytesRead;
  }
  if(bytes!==s.size)throw Error('file_changed_during_read');
  return JSON.parse(bounded.subarray(0,bytes).toString('utf8'));
 }catch{throw Error('STAFF_PAIR_PRIVATE_FILE_REQUIRED');}
 finally{await file?.close();}
}

export function privateConnection(input){
 if(!plain(input)||Object.keys(input).some(k=>!['database','user','password'].includes(k))
  ||typeof input.database!=='string'||!/^nextos_migration_[a-z0-9_]{1,42}$/.test(input.database)
  ||typeof input.user!=='string'||!/^[a-z_][a-z0-9_]{0,62}$/.test(input.user)||input.user.startsWith('nextos_app_')
  ||typeof input.password!=='string'||!/^[0-9a-f]{64}$/.test(input.password))
  throw Error('STAFF_PAIR_ISOLATED_OPERATOR_REQUIRED');
 return {host:'/run/nextos/postgres',port:5432,database:input.database,user:input.user,password:input.password,
  max:1,connectionTimeoutMillis:3000,statement_timeout:10000,application_name:'nextos-disabled-pair-operator'};
}

async function main(argv){
 const [mode,reviewFile,connectionFile,...extra]=argv;
 if(!reviewFile||extra.length||!(mode==='--check'&&!connectionFile||mode==='--apply-isolated'&&connectionFile))
  throw Error('STAFF_PAIR_ARGUMENTS_INVALID');
 const reviewed=await privateJson(reviewFile,8*1024*1024);
 if(mode==='--check')return checkDisabledStaffPair(reviewed);
 const config=privateConnection(await privateJson(connectionFile,4096));
 const {default:pg}=await import('pg');
 const pool=new pg.Pool(config);
 try{return await stageDisabledStaffPair({pool,expectedDatabase:config.database,reviewed});}
 finally{await pool.end().catch(()=>{});}
}

const outputCode=new Set(['STAFF_PAIR_ARGUMENTS_INVALID','STAFF_PAIR_PRIVATE_FILE_REQUIRED','STAFF_PAIR_ISOLATED_OPERATOR_REQUIRED',
 'STAFF_PAIR_INPUT_INVALID','STAFF_STAGE_DATABASE_NOT_APPROVED','STAFF_STAGE_CONNECTION_UNAVAILABLE','STAFF_STAGE_CONFLICT',
 'STAFF_STAGE_TRANSACTION_UNCONFIRMED','target_identity_exists','invalid_inventory']);
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await main(process.argv.slice(2))));}
 catch(error){console.error(JSON.stringify({status:'blocked',code:outputCode.has(error?.message)?error.message:'STAFF_PAIR_PREFLIGHT_UNAVAILABLE'}));process.exitCode=1;}
}
