// Explicitly local operator QA. No real route, staff identity, provider call,
// invite generation, or database is involved. Requires a Chromium executable.
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createHash,createPublicKey,X509Certificate} from 'node:crypto';
import {createServer} from 'node:https';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStaffDevicePossessionChallenge} from './native-staff-device-possession.mjs';
import {createSealedPrivateStaffDelivery} from './native-staff-sealed-delivery.mjs';
import {staffEnvelopePath} from './native-staff-envelope-http.mjs';
import {staffRecipientBootstrapPath} from './native-staff-recipient-bootstrap-contract.mjs';
import {withPrivateStaffRecipientBootstrap} from './native-staff-recipient-bootstrap-http.mjs';

const origins=['https://nextflowss.com','https://www.nextflowss.com'];
const origin=process.argv[2]??origins[0];
assert.ok(process.argv.length<=3&&origins.includes(origin),'unexpected local fixture origin');
const host=new URL(origin).hostname;
const work=await mkdtemp(join(tmpdir(),'nextos-recipient-browser-qa-'));
const receipt='a0123456-789a-4bcd-8def-0123456789ab',code='fixture-org.'+'x'.repeat(43);
let chrome,server,challenge,fixturePacket,issued=false,accepted=false;
let resolveResult,rejectResult;
const verified=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject;});
verified.catch(()=>{});
const timeout=setTimeout(()=>rejectResult(Error('Chromium recipient proof timed out')),12000);
try{
 const keyFile=join(work,'localhost.key'),certFile=join(work,'localhost.crt');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN='+host,
  '-addext','subjectAltName=DNS:'+host,'-keyout',keyFile,'-out',certFile],{stdio:'ignore'});
 const cert=await readFile(certFile);
 const spki=createHash('sha256').update(new X509Certificate(cert).publicKey.export({type:'spki',format:'der'})).digest('base64');
 const modules=new Map(await Promise.all(['native-staff-browser-recipient.mjs','native-staff-recipient-bootstrap-client.mjs',
  'native-staff-recipient-bootstrap-contract.mjs'].map(async name=>['/fixture-only/'+name,await readFile(new URL('./'+name,import.meta.url))])));
 const [start,prove,done]=['/fixture-only/start','/fixture-only/prove','/fixture-only/done'];
 const envelope=staffEnvelopePath,google='/auth/first-access/google';
 const reviewed={company:'fixture-org',identity:'qa-staff',reviewRef:'a'.repeat(24),channelRef:'h'.repeat(43)};
 const privateCookie='__Host-nextos-qa-grant=fixture-only';
 const approvedAt=Date.now();
 const protectedRecipient=withPrivateStaffRecipientBootstrap(()=>{throw Error('unexpected private path');},{
  origin,async authorizeBootstrap(req){
   if(req.headers.cookie!==privateCookie)return null;
   return {verified:true,purpose:'private_recipient_enrollment',role:'producao',
    scope:{origin,...reviewed},authenticatedAtMs:approvedAt,expiresAtMs:approvedAt+60000};
  },
  async authorizeEnvelopeRecipient(req){
   if(req.headers.cookie!==privateCookie||!challenge)return null;
   return {verified:true,receipt,recipientRef:challenge.verifiedScope.recipientRef,
    sessionExpiresAt:Date.now()+30_000,async takeOnce(exactReceipt){
     assert.equal(exactReceipt,receipt);
     assert.ok(fixturePacket&&!issued);issued=true;
     return JSON.stringify(fixturePacket);
    }};
  },
 });
 const send=(res,body,headers={})=>{
  res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store',...headers});res.end(JSON.stringify(body));
 };
 async function body(req){
  let chunks='',n=0;
  for await(const part of req){n+=part.length;assert.ok(n<=2048);chunks+=part.toString('utf8');}
  return chunks;
 }
 async function serve(req,res){
  if(req.method==='GET'&&modules.has(req.url)){
   res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});res.end(modules.get(req.url));return;
  }
  if(req.method==='GET'&&req.url==='/'){
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
    'Set-Cookie':privateCookie+'; Secure; HttpOnly; SameSite=Strict; Path=/'});
   res.end(`<!doctype html><meta charset="utf-8"><title>Private browser fixture</title>
<script type="module">
 import {bootstrapBrowserStaffRecipientSession} from '/fixture-only/native-staff-recipient-bootstrap-client.mjs';
 const post=(path,value)=>fetch(path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});
 try{
  const d=await bootstrapBrowserStaffRecipientSession({origin:${JSON.stringify(origin)}});
  const challenge=await (await post('${start}',d.device)).json();
  const proof=await d.answerOnce(challenge);
  const {receipt}=await (await post('${prove}',proof)).json();
  const ok=await d.takeAndStart(receipt);
  await post('${done}',{ok});
 }catch{await post('${done}',{ok:false});}
</script>`);return;
  }
  assert.equal(req.method,'POST');assert.equal(req.headers.origin,origin);
  if(req.url===envelope||req.url===staffRecipientBootstrapPath)return protectedRecipient(req,res);
  const raw=await body(req);
  if(req.url===start){
   const metadata=JSON.parse(raw);
   assert.deepEqual(Object.keys(metadata),['recipientRef','publicKeySpki']);
   const {recipientRef,publicKeySpki}=metadata;
   const publicKey=createPublicKey({format:'der',type:'spki',key:Buffer.from(publicKeySpki,'base64url')});
   const verifiedScope={origin,...reviewed,recipientRef};
   const verifier=createStaffDevicePossessionChallenge({verifiedScope,publicKey});
   challenge={verifiedScope,publicKey,verifier};
   send(res,verifier.challenge);return;
  }
  if(req.url===prove){
   assert.equal(challenge.verifier.verifyOnce(JSON.parse(raw),challenge.verifiedScope),true);
   const {recipientRef}=challenge.verifiedScope;
   const transport=createSealedPrivateStaffDelivery({recipientDirectory:{async findVerifiedKey(ref){
    assert.equal(ref,recipientRef);return {status:'verified',recipientRef,publicKeyPem:challenge.publicKey.export({format:'pem',type:'spki'})};
   }},privateSink:{async putOnce(packet){assert.equal(fixturePacket,undefined);fixturePacket=packet;return true;}}});
   assert.equal(await transport.deliverPrivate({recipientRef,receipt,expiresAt:new Date(Date.now()+30000).toISOString(),code}),true);
   send(res,{receipt},{'Set-Cookie':'__Host-nextos-qa-grant=fixture-only; Secure; HttpOnly; SameSite=Strict; Path=/'});return;
  }
  if(req.url===google){
   assert.ok(issued&&!accepted);
   assert.match(req.headers.cookie??'',/__Host-nextos-qa-grant=fixture-only/);
   assert.equal(req.headers['content-type'],'application/json');
   assert.ok(JSON.parse(raw).invitation===code);accepted=true;
   send(res,{authorizeUrl:'https://accounts.google.com/o/oauth2/v2/auth?state=fixture'});return;
  }
  assert.equal(req.url,done);assert.equal(JSON.parse(raw).ok,true);assert.equal(accepted,true);
  send(res,{ok:true});resolveResult();
 }
 server=createServer({cert,key:await readFile(keyFile)},(req,res)=>{
  void serve(req,res).catch(()=>{
   if(!res.headersSent)res.writeHead(400);res.end();
   rejectResult(Error('Fixture recipient protocol did not complete'));
  });
 });
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 const resolver='--host-resolver-rules=MAP '+host+' 127.0.0.1:'+server.address().port+', MAP * ~NOTFOUND';
 chrome=spawn(process.env.NEXTOS_QA_CHROME??'chromium',[
  '--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-first-run',
  '--proxy-server=direct://',resolver,
  '--ignore-certificate-errors-spki-list='+spki,'--user-data-dir='+join(work,'profile'),origin+'/',
 ],{stdio:'ignore'});
 chrome.once('error',()=>rejectResult(Error('Chromium could not start')));
 chrome.once('exit',()=>rejectResult(Error('Chromium stopped before recipient QA finished')));
 await verified;
 process.stdout.write('NEXTOS_BROWSER_RECIPIENT_HTTPS_QA_OK\n');
}finally{
 clearTimeout(timeout);
 challenge?.verifier.cancel();
 if(chrome?.pid&&chrome.exitCode===null){const stopped=once(chrome,'exit');chrome.kill();await stopped.catch(()=>{});}
 if(server)await new Promise(ok=>server.close(ok));
 await rm(work,{recursive:true,force:true});
}
