import assert from 'node:assert/strict';
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer} from 'node:https';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,X509Certificate} from 'node:crypto';
import {createNativeSalesSurface,loadNativeSalesAssets} from './native-sales-surface.mjs';
const work=await mkdtemp(join(tmpdir(),'nextos-sales-browser-'));
let server,surface;const states=[];
try{
 const certFile=join(work,'localhost.crt'),keyFile=join(work,'localhost.key');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-keyout',keyFile,'-out',certFile],{stdio:'ignore'});
 const cert=await readFile(certFile),spki=createHash('sha256').update(new X509Certificate(cert).publicKey.export({type:'spki',format:'der'})).digest('base64');
 server=createServer({cert,key:await readFile(keyFile)},(req,res)=>surface.handle(req,res));
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
 const origin='https://localhost:'+server.address().port;let eligible=false;
 surface=createNativeSalesSurface({origin,assets:await loadNativeSalesAssets({dist:'migration/vps-auth-pilot/sales-ui/dist'}),
  async handleCheckout(req,res){
   assert.equal(req.url,'/api/v1/public/checkout/status');
   let bytes='';for await(const part of req)bytes+=part;
   const body=JSON.parse(bytes);
   assert.equal(body.sessionId,'cs_test_BrowserQa');assert.equal(body.activationToken,'f'.repeat(43));states.push(eligible);
   res.writeHead(eligible?200:202,{'Content-Type':'application/json','Cache-Control':'no-store'});
   res.end(JSON.stringify({provisionado:false,ativacaoDisponivel:eligible}));
  }});
 async function show(path,tag){
  const out=await promisify(execFile)(process.env.NEXTOS_QA_CHROME??'chromium',['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking',
   '--proxy-server=direct://','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',
   '--ignore-certificate-errors-spki-list='+spki,'--user-data-dir='+join(work,tag),'--dump-dom','--virtual-time-budget=3500',
   origin+path],{timeout:17000,maxBuffer:2500000});
  return out.stdout;
 }
 const landing=await show('/next-os','landing');assert.match(landing,/7 dias/);assert.match(landing,/Pro Max/);
 const activation='/next-os/ativar?session_id=cs_test_BrowserQa#activation_token='+'f'.repeat(43);
 const pending=await show(activation,'pending');assert.match(pending,/Ativando seu teste grátis/);assert.doesNotMatch(pending,/Confirmar conta Google/);
 eligible=true;
 const allowed=await show(activation,'eligible');assert.match(allowed,/Confirmar conta Google/);assert.doesNotMatch(allowed,/Acessar meu workspace/);
 assert(states.includes(false)&&states.includes(true));
 console.log('Chromium: landing dos quatro planos, ativação pendente e elegibilidade Google confirmadas no HTTPS local (provedores simulados).');
}finally{if(server)await new Promise(ok=>server.close(ok));await rm(work,{recursive:true,force:true});}
