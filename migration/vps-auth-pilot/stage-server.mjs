import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFileSync,readdirSync} from 'node:fs';
import {createServer} from 'node:https';
import {join} from 'node:path';
import {createPilotHandler} from './http.mjs';
import {createPilotPortal} from './portal.mjs';
import {createIdentifierLogin,lookupIdentifierStatement} from './identifier.mjs';
import {postgresPortal,statements} from './portal-postgres.mjs';
import {publicStagingOrigin,stageAccessVerifier} from './stage-access.mjs';
import * as crypto from '../../base44/shared/client-portal-security.ts';

const cfg=JSON.parse(readFileSync('/staging/runtime.json','utf8'));
if(cfg.origin!=='https://127.0.0.1:18443'||!/^nextos-staging-db$/.test(cfg.dbHost))
  throw new Error('Deploy this pilot only behind the private loopback port');
const exec=promisify(execFile);
const assets=new Map([['/index.html',['text/html',readFileSync('/staging/ui/index.html')]]]);
for(const asset of readdirSync('/staging/ui/assets')){
  if(!/^[A-Za-z0-9_-]+\.(js|css)$/.test(asset)) throw new Error('Unexpected asset');
  assets.set('/assets/'+asset,[asset.endsWith('.js')?'text/javascript':'text/css',readFileSync(join('/staging/ui/assets',asset))]);
}
const known=new Set([...Object.values(statements),lookupIdentifierStatement]);
let inFlight=0;
const pool={async query(sql,params){
  if(!known.has(sql)||params.some(p=>p!==null&&(typeof p!=='string'||p.length>250||p.includes('\0'))))throw Error('Query refused');
  if(inFlight>=8) throw Error('Busy');
  inFlight++;
  try{
    const args=params.map((p,i)=>p===null?'NULL':":'v"+i+"'").join(',');
    const bind=params.flatMap((p,i)=>p===null?[]:['-v','v'+i+'='+p]);
    const ps=execFile('psql',['-XqAt','-h',cfg.dbHost,'-U','nextos_stage_read','-d','nextos_stage','-v','ON_ERROR_STOP=1',...bind],
      {env:{PATH:process.env.PATH,PGPASSWORD:cfg.dbPassword,PGCONNECT_TIMEOUT:'2',PGOPTIONS:'-c statement_timeout=2500'},timeout:3500,maxBuffer:65536});
    const result=new Promise((resolve,reject)=>{let out='';ps.stdout.on('data',v=>{out+=v;});let done=false;
      ps.stdin.on('error',()=>{});
      ps.on('error',()=>{if(!done){done=true;reject(Error('Database unavailable'));}});
      ps.on('close',code=>{if(!done){done=true;if(code!==0)reject(Error('Database unavailable'));else resolve(out);}});
    });
    ps.stderr.resume();
    ps.stdin.end('PREPARE portal AS WITH r AS ('+sql+') SELECT COALESCE(json_agg(r),\'[]\'::json) FROM r;\nEXECUTE portal('+args+');\n');
    return {rows:JSON.parse(await result)};
  }finally{inFlight--;}
}};
const storage=async id=>{
  if(!/^[a-z0-9-]{1,120}$/.test(id)) return null;
  const bytes=readFileSync(join('/staging/pdfs',id+'.pdf'));
  return bytes.length<=1024*1024 && bytes.subarray(0,5).toString()==='%PDF-'?bytes:null;
};
const adapter=postgresPortal(pool,storage);
const handlerFor=origin=>createPilotHandler({origin,preview:true,reactAssets:assets,service:{},
  identifierLogin:createIdentifierLogin(pool,Buffer.from(cfg.identifierKey,'hex')),
  portal:createPilotPortal({...adapter,secret:cfg.portalKey,crypto})});
const handle=handlerFor(cfg.origin);
const external=cfg.access?handlerFor(publicStagingOrigin):null;
const access=cfg.access?stageAccessVerifier(cfg.access):null;
const srv=createServer({key:readFileSync('/staging/tls.key'),cert:readFileSync('/staging/tls.pem'),minVersion:'TLSv1.2'},(req,res)=>{
  if(req.method==='GET' && req.url==='/healthz' && req.headers.host==='127.0.0.1:18443'){
    void exec('psql',['-XqAt','-h',cfg.dbHost,'-U','nextos_stage_read','-d','nextos_stage','-c','SELECT count(*) FROM nextos_portal_pilot.eligible_link'],
      {env:{PATH:process.env.PATH,PGPASSWORD:cfg.dbPassword,PGCONNECT_TIMEOUT:'2',PGOPTIONS:'-c statement_timeout=2000'},timeout:3000})
      .then(({stdout})=>{if(Number(stdout.trim())<1) throw Error('No fixture');res.writeHead(200,{'Cache-Control':'no-store'});res.end('nextos-homologacao\n');})
      .catch(()=>{res.writeHead(503);res.end('unavailable\n');});
    return;
  }
  if(req.headers.host===new URL(publicStagingOrigin).host){
    // Separate virtual host. Do not trust forwarded host, origin or mail headers.
    void (async()=>{
      if(!external||!await access(req.headers['cf-access-jwt-assertion'])){
        req.resume();res.writeHead(403,{'Cache-Control':'no-store'});res.end('Access required');return;
      }
      await external(req,res);
    })();
    return;
  }
  void handle(req,res);
});
srv.maxConnections=96;
srv.headersTimeout=5000;
srv.requestTimeout=10000;
srv.listen(18443,'0.0.0.0');
