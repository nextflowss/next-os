import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {createServer,request} from 'node:https';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,X509Certificate} from 'node:crypto';
import {createNativeSalesSurface,loadNativeSalesAssets} from './native-sales-surface.mjs';
const work=await mkdtemp(join(tmpdir(),'nextos-sales-browser-'));
let server,surface,chrome,spawnError;
let chromeLog='';
const states=[],served=new Map();
const brief=value=>String(value).replace(/cs_test_[A-Za-z0-9]+/g,'[session]').replace(/(?:activation_token=)?[a-f0-9]{40,}/gi,'[redacted]').slice(0,2400);
async function waitFor(check,deadline,label){
 while(Date.now()<deadline){
  if(spawnError||chrome?.exitCode!==null||chrome?.signalCode)throw Error('Chromium stopped: '+brief(spawnError?.message??(chrome?.exitCode??chrome?.signalCode)));
  const value=await check();
  if(value)return value;
  await delay(75);
 }
 throw Error('Timed out waiting for '+label);
}
async function scopedGet(url,cert){
 return new Promise((resolve,reject)=>{
  const req=request(url,{ca:cert,family:4,timeout:2000},res=>{res.resume();res.once('end',()=>resolve(res.statusCode));});
  req.once('timeout',()=>req.destroy(Error('Local HTTPS timed out')));
  req.once('error',reject);req.end();
 });
}
function cdp(socket){
 let sequence=0;const pending=new Map(),events=[];
 socket.addEventListener('message',({data})=>{
  const message=JSON.parse(data);
  if(message.id){
   const callback=pending.get(message.id);
   if(callback){pending.delete(message.id);clearTimeout(callback.timer);
    if(message.error)callback.reject(Error('CDP '+callback.method+' failed: '+brief(message.error.message)));
    else callback.resolve(message.result);
   }
  }else if(events.length<2048)events.push(message);
 });
 socket.addEventListener('close',()=>{
  for(const {reject,timer} of pending.values()){clearTimeout(timer);reject(Error('Chromium disconnected'));}
  pending.clear();
 });
 return {events,send(method,params={}){
  return new Promise((resolve,reject)=>{
   const id=++sequence;
   const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP '+method+' timed out'));},2500);
   pending.set(id,{timer,resolve,reject,method});
   try{socket.send(JSON.stringify({id,method,params}));}
   catch(error){clearTimeout(timer);pending.delete(id);reject(error);}
  });
 }};
}
try{
 const certFile=join(work,'localhost.crt'),keyFile=join(work,'localhost.key');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-keyout',keyFile,'-out',certFile],{stdio:'ignore'});
 const cert=await readFile(certFile),spki=createHash('sha256').update(new X509Certificate(cert).publicKey.export({type:'spki',format:'der'})).digest('base64');
 server=createServer({cert,key:await readFile(keyFile)},(req,res)=>{
  const route=req.url.split('?')[0];
  res.once('finish',()=>served.set(route,res.statusCode));
  Promise.resolve().then(()=>surface.handle(req,res)).catch(()=>{
   if(res.headersSent)return res.destroy();
   res.writeHead(500);res.end();
  });
 });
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
 assert.equal(await scopedGet(origin+'/next-os',cert),200,'loopback TLS and sales document must respond');
 const profile=join(work,'profile');
 chrome=spawn(process.env.NEXTOS_QA_CHROME??'chromium',[
  '--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-first-run',
  '--proxy-server=direct://','--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND',
  '--ignore-certificate-errors-spki-list='+spki,'--user-data-dir='+profile,
  '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','about:blank',
 ],{stdio:['ignore','ignore','pipe']});
 chrome.stderr.on('data',chunk=>{chromeLog=(chromeLog+chunk.toString()).slice(-4500);});
 chrome.once('error',error=>{spawnError=error;});
 const endpoint=await waitFor(async()=>{
  let content;try{content=await readFile(join(profile,'DevToolsActivePort'),'utf8');}
  catch(error){if(error.code==='ENOENT')return null;throw error;}
  const port=Number(content.split('\n')[0]);
  assert(Number.isInteger(port)&&port>0&&port<=65535,'Chromium must publish a local debug port');
  return 'http://127.0.0.1:'+port;
 },Date.now()+12000,'Chromium DevTools startup');
 async function show(path,phase,ready,{mobile=false}={}){
  let socket,client;
  try{
   const response=await fetch(endpoint+'/json/new?about:blank',{method:'PUT',signal:AbortSignal.timeout(2500)});
   assert.equal(response.status,200,'Chromium must create a new tab');
   const target=await response.json(), address=new URL(target.webSocketDebuggerUrl);
   assert(address.protocol==='ws:'&&address.hostname==='127.0.0.1'&&address.port===new URL(endpoint).port&&address.pathname.startsWith('/devtools/page/'));
   socket=new WebSocket(address);
   await waitFor(()=>socket.readyState===WebSocket.OPEN,Date.now()+3000,'local DevTools WebSocket');
   client=cdp(socket);
   await Promise.all(['Page.enable','Runtime.enable','Network.enable'].map(command=>client.send(command)));
   if(mobile)await client.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
   const nav=await client.send('Page.navigate',{url:origin+path});
   if(nav.errorText)throw Error('navigation failed: '+brief(nav.errorText));
   return await waitFor(async()=>{
    const result=await client.send('Runtime.evaluate',{expression:'({href:location.href,text:document.querySelector("#root")?.innerText??document.body?.innerText??""})',returnByValue:true});
    const rendered=result.result?.value;
    if(!rendered?.href?.startsWith(origin+'/'))return null;
    return ready(rendered.text)?rendered.text:null;
   },Date.now()+18000,phase+' DOM render');
  }catch(error){
   const errors=client?.events.filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Network.loadingFailed').slice(-6).map(e=>e.params?.exceptionDetails?.text??e.params?.errorText);
   throw Error(phase+': '+brief(error.message)+'; local HTTP '+JSON.stringify([...served])+'; browser errors '+brief(JSON.stringify(errors??[]))+'; Chromium '+brief(chromeLog));
  }finally{socket?.close();}
 }
 const landing=await show('/next-os','landing',text=>/7 dias/.test(text)&&/Pro Max/.test(text));assert.match(landing,/7 dias/);assert.match(landing,/Pro Max/);
 assert([...served].some(([path,status])=>path.endsWith('.js')&&status===200),'Chromium must load the sales script');
 assert([...served].some(([path,status])=>path.endsWith('.css')&&status===200),'Chromium must load the sales stylesheet');
 const mobile=await show('/next-os','mobile landing',text=>/7 dias/.test(text)&&/Pro Max/.test(text),{mobile:true});
 assert.match(mobile,/7 dias/);assert.match(mobile,/Pro Max/);
 for(const viewport of [landing,mobile]){
  for(const seats of [3,10,20,40])assert(viewport.includes('Até '+seats+' usuários internos'));
  assert.equal(viewport.split('Portal do Cliente sem ocupar vaga interna').length-1,4);
  assert(viewport.split('Cobranças recorrentes de contratos ativos').length-1>=4);
 }

 const legal=await show('/next-os/privacidade.html','privacy',text=>/privacidade/i.test(text));
 assert.match(legal,/privacidade/i);
 const activation='/next-os/ativar?session_id=cs_test_BrowserQa#activation_token='+'f'.repeat(43);
 const pending=await show(activation,'pending',text=>states.includes(false)&&/Ativando seu teste grátis/.test(text));assert.match(pending,/Ativando seu teste grátis/);assert.doesNotMatch(pending,/Confirmar conta Google/);
 eligible=true;
 const allowed=await show(activation,'eligible',text=>states.includes(true)&&/Confirmar conta Google/.test(text));assert.match(allowed,/Confirmar conta Google/);assert.doesNotMatch(allowed,/Acessar meu workspace/);
 assert(states.includes(false)&&states.includes(true));
 surface=createNativeSalesSurface({origin,preview:true,assets:await loadNativeSalesAssets({dist:'migration/vps-auth-pilot/sales-ui/dist'})});
 for(const isMobile of [false,true]){
  const preview=await show('/next-os','private sales preview',text=>/Prévia privada/.test(text)&&/Indisponível na prévia/.test(text),{mobile:isMobile});
  assert.doesNotMatch(preview,/Teste grátis Next OS/);
 }
 assert.equal(await scopedGet(origin+'/next-os/ativar',cert),404);
 console.log('Chromium: landing em desktop e mobile, página legal, ativação pendente e elegibilidade Google confirmadas no HTTPS local (provedores simulados).');
}catch(error){
 if(!error.message.includes('; Chromium ')&&chromeLog)throw Error(brief(error.message)+'; Chromium '+brief(chromeLog));
 throw error;
}finally{
 if(chrome?.pid&&chrome.exitCode===null&&chrome.signalCode===null){
  const closed=once(chrome,'close');chrome.kill('SIGTERM');
  const kill=setTimeout(()=>chrome.kill('SIGKILL'),1800);
  try{await closed;}finally{clearTimeout(kill);}
 }
 if(server){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
 await rm(work,{recursive:true,force:true});
}
