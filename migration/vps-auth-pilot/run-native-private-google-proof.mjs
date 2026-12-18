// Standalone identity confirmation. No Next OS business DB credentials,
// user records, invitation issuer, administrative session store or public listener.
import {createServer} from 'node:https';
import {constants} from 'node:fs';
import {lstat,open} from 'node:fs/promises';
import {join} from 'node:path';
import {parsePrivateGoogle,verifyPrivateTls} from './native-private-runtime.mjs';
import {createNativeSocialHttp} from './native-social-http.mjs';
import {createSocialProtocol} from './native-social-protocol.mjs';
import {setupReviewedPrivateGoogleProof} from './native-private-google-proof-store.mjs';

const origin='https://nextflowss.com';
const directory='/run/credentials/nextos-private-proof.service';
const invalid=()=>Error('PRIVATE_PROOF_SERVICE_INVALID');
async function read(name,max){
 const f=await open(join(directory,name),constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const stat=await f.stat();
  if(!stat.isFile()||stat.uid!==0||stat.gid!==0||![0o400,0o440].includes(stat.mode&0o777)||
    stat.size<1||stat.size>max)throw invalid();
  return await f.readFile('utf8');
 }finally{await f.close();}
}

let pool,server;
try{
 const [mode,...rest]=process.argv.slice(2);
 if(!['--serve','--check'].includes(mode)||rest.length||!(process.getuid()>0)||
  process.env.CREDENTIALS_DIRECTORY!==directory)throw invalid();
 for(const folder of ['/','/run','/run/credentials',directory]){
  const stat=await lstat(folder);
  if(!stat.isDirectory()||stat.uid!==0||(stat.mode&0o022)!==0)throw invalid();
 }
 const settings=JSON.parse(await read('settings',2048));
 if(!settings||Object.keys(settings).length!==2||!/^nextos_proof_[a-z0-9_]{1,42}$/.test(settings.database)||
  !Number.isInteger(settings.port)||settings.port<1024||settings.port>65535)throw invalid();
 const google=parsePrivateGoogle(JSON.parse(await read('google',8192)));
 const password=(await read('database-password',128)).trim();
 if(!/^[a-f0-9]{64}$/.test(password)||password===google.clientSecret)throw invalid();
 const tls=verifyPrivateTls(await read('tls-cert',65536),await read('tls-key',32768));
 const {default:pg}=await import('pg');
 pool=new pg.Pool({host:'/run/nextos/postgres',port:5432,database:settings.database,user:'nextos_app_private_proof',
  password,max:2,ssl:false,statement_timeout:8000,connectionTimeoutMillis:3000,idleTimeoutMillis:10000});
 const capabilities=await setupReviewedPrivateGoogleProof({pool,database:settings.database});
 const refuse=async()=>{throw invalid();};
 const handler=createNativeSocialHttp({origin,protocol:createSocialProtocol({origin,providers:{google},standaloneGoogleProof:true}),
  ...capabilities,proofOnly:true,store:{grantFederatedSession:refuse},revokeSessionHash:refuse,record:async()=>{}});
 if(mode==='--check')console.log('PRIVATE_GOOGLE_PROOF_CONFIG_OK_NO_LIVE_AUTH');
 else{
  server=createServer({...tls,requestTimeout:20000,headersTimeout:5000,maxHeaderSize:12000},(req,res)=>{
   handler(req,res).catch(()=>{if(res.headersSent)res.destroy();else{res.writeHead(503,{'Cache-Control':'no-store'});res.end();}});
  });
  server.maxConnections=20;
  await new Promise((resolve,reject)=>{
   server.once('error',reject);
   server.listen({host:'127.0.0.1',port:settings.port,exclusive:true},resolve);
  });
  console.log('PRIVATE_GOOGLE_PROOF_LISTENING_LOOPBACK');
  await new Promise(resolve=>{
   const stop=()=>{server.closeAllConnections();server.close(resolve);};
   process.once('SIGTERM',stop);process.once('SIGINT',stop);
  });
 }
}catch{console.error('PRIVATE_GOOGLE_PROOF_SERVICE_BLOCKED');process.exitCode=1;}
finally{await pool?.end();}
