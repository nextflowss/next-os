import assert from 'node:assert/strict';
import {createPublicKey,webcrypto} from 'node:crypto';
import test from 'node:test';
import {createStaffDevicePossessionChallenge} from './native-staff-device-possession.mjs';
import {
 staffRecipientBootstrapOrigin as origin,staffRecipientBootstrapWwwOrigin as www,staffRecipientBootstrapPath as path,
} from './native-staff-recipient-bootstrap-contract.mjs';
import {createPrivateStaffRecipientBootstrapHttp,withPrivateStaffRecipientBootstrap} from './native-staff-recipient-bootstrap-http.mjs';
import {staffEnvelopePath} from './native-staff-envelope-http.mjs';
import {bootstrapBrowserStaffRecipientSession} from './native-staff-recipient-bootstrap-client.mjs';

function fixture(overrides={},site=origin,compose=false){
 let time=1_798_000_000_000,callCount=0;
 const now=()=>time,advance=ms=>{time+=ms;};
 const scope={origin:site,company:'tenant-a',identity:'staff-a',reviewRef:'a'.repeat(24),channelRef:'h'.repeat(43)};
 const claim={verified:true,purpose:'private_recipient_enrollment',role:'producao',scope,authenticatedAtMs:time,
  expiresAtMs:time+60000,...overrides};
 const req={method:'POST',url:path,socket:{encrypted:true},
  headers:{host:new URL(site).host,origin:site,'sec-fetch-site':'same-origin',cookie:'__Host-fixture=redacted-for-test'}};
 const config={now,origin:site,authorizeBootstrap:async r=>{
  callCount++;
  return r.headers.cookie===req.headers.cookie?claim:null;
 }};
 const handler=compose?withPrivateStaffRecipientBootstrap((_,res)=>{
  res.writeHead(204,{});res.end();
 },config):createPrivateStaffRecipientBootstrapHttp(config);
 async function run(input=req){
  const res={writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};
  await handler(input,res);
  return res;
 }
 return {run,req,scope,now,advance,getCalls:()=>callCount};
}

function fixtureBrowser(transport,override={},site=origin){
 const browser={location:{origin:site,assign(){throw Error('Unexpected navigation in bootstrap');}},isSecureContext:true,
  crypto:webcrypto,fetch:transport,...override};
 browser.top=browser;return browser;
}

function resultResponse(res,url=origin+path,redirected=false){
 const response=new Response(res.body,{status:res.status,headers:res.headers});
 Object.defineProperties(response,{url:{value:url},redirected:{value:redirected}});
 return response;
}

test('verified bootstrap responds only with safe scope metadata and shortest deadline',async()=>{
 const f=fixture({expiresAtMs:1_798_000_900_000});
 const res=await f.run();
 assert.equal(res.status,200);
 assert.deepEqual(JSON.parse(res.body),{version:'nextos-staff-recipient-bootstrap-v1',scope:f.scope,expiresAtMs:f.now()+300000});
 assert.equal(res.headers['Cache-Control'],'private, no-store');
 assert.equal(res.headers['Set-Cookie'],undefined);
 assert.match(res.headers['Content-Security-Policy'],/frame-ancestors 'none'/);
 assert.equal(f.getCalls(),1);
 assert.doesNotMatch(res.body,/__Host|redacted-for-test|authenticatedAt|subject|credential|token/);
});

test('unencrypted, wrong route/origin, wrong method, caller bearer and request bodies cannot reach authorization',async()=>{
 const f=fixture();
 for(const req of [{...f.req,method:'GET'},{...f.req,url:path+'?review=a'},{...f.req,socket:{}},
  {...f.req,headers:{...f.req.headers,origin:'https://other.invalid'}},
  {...f.req,headers:{...f.req.headers,'sec-fetch-site':'same-site'}},
  {...f.req,headers:{...f.req.headers,authorization:'Bearer fixture'}},
  {...f.req,headers:{...f.req.headers,'transfer-encoding':'chunked'}},
  {...f.req,headers:{...f.req.headers,'content-length':'1'}}]){
  const res=await f.run(req);assert.equal(res.status,404);assert.equal(res.body,'{"error":"not_found"}');
 }
 assert.equal(f.getCalls(),0);
});

test('unverified, stale, wrong-role or overbroad authorization cannot return scope',async()=>{
 for(const overrides of [{verified:false},{role:'platform_admin'},{purpose:'other'},
  {authenticatedAtMs:1_797_999_600_000},{expiresAtMs:1_798_000_000_000},
  {identityToken:'must-not-leak'},{scope:{origin,unexpected:'must-not-leak'}}]){
  const response=await fixture(overrides).run();
  assert.equal(response.status,404);
  assert.doesNotMatch(response.body,/must-not-leak/);
 }
});

test('protected HTTP response initializes real WebCrypto session without copying identity or review into request',async()=>{
 const f=fixture();
 let req;
 const browser=fixtureBrowser(async(url,options)=>{
  req={url,options};return resultResponse(await f.run(),url);
 });
 const session=await bootstrapBrowserStaffRecipientSession({browser,now:f.now});
 assert.ok(session);
 assert.equal(req.url,origin+path);
 assert.deepEqual(req.options,{method:'POST',mode:'same-origin',credentials:'same-origin',
  cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:undefined});
 assert.deepEqual(Object.keys(session.device),['recipientRef','publicKeySpki']);
 const verifiedScope={...f.scope,recipientRef:session.device.recipientRef};
 const publicKey=createPublicKey({key:Buffer.from(session.device.publicKeySpki,'base64url'),type:'spki',format:'der'});
 const v=createStaffDevicePossessionChallenge({verifiedScope,publicKey,now:f.now});
 const proof=await session.answerOnce(v.challenge);
 assert.equal(v.verifyOnce(proof,verifiedScope),true);
 session.cancel();
});

test('browser denies changed origin, redirects, invalid payload, canceled bootstrap and expired session',async()=>{
 const f=fixture();
 const res=await f.run();
 for(const response of [resultResponse(res,origin+'/alt'),resultResponse(res,origin+path,true),
  resultResponse({...res,body:JSON.stringify({...JSON.parse(res.body),extra:'x'.repeat(800)})}),
  resultResponse({...res,body:JSON.stringify({...JSON.parse(res.body),token:'not-metadata'})})]){
  assert.equal(await bootstrapBrowserStaffRecipientSession({now:f.now,browser:fixtureBrowser(async()=>response)}),null);
 }
 let called=false;
 const forbidden=fixtureBrowser(async()=>{called=true;return resultResponse(res);},{location:{origin:'https://other.invalid'}});
 assert.equal(await bootstrapBrowserStaffRecipientSession({browser:forbidden,now:f.now}),null);
 assert.equal(called,false);
 const ctrl=new AbortController();
 assert.equal(await bootstrapBrowserStaffRecipientSession({now:f.now,signal:ctrl.signal,browser:fixtureBrowser(async()=>{
  ctrl.abort();return resultResponse(res);
 })}),null);
 const session=await bootstrapBrowserStaffRecipientSession({now:f.now,browser:fixtureBrowser(async()=>resultResponse(res))});
 const verifiedScope={...f.scope,recipientRef:session.device.recipientRef};
 const publicKey=createPublicKey({key:Buffer.from(session.device.publicKeySpki,'base64url'),type:'spki',format:'der'});
 const v=createStaffDevicePossessionChallenge({verifiedScope,publicKey,now:f.now});
 f.advance(60000);
 assert.equal(await session.answerOnce(v.challenge),null,'device cannot outlive the independently authenticated scope');
 v.cancel();
});

test('explicit WWW install preserves exact host, origin and server-selected scope',async()=>{
 const f=fixture({},www,true);
 const res=await f.run();
 assert.equal(res.status,200);
 assert.equal(JSON.parse(res.body).scope.origin,www);
 const session=await bootstrapBrowserStaffRecipientSession({
  origin:www,now:f.now,browser:fixtureBrowser(async url=>resultResponse(res,url),{},www),
 });
 assert.ok(session);
 const verifiedScope={...f.scope,recipientRef:session.device.recipientRef};
 const publicKey=createPublicKey({key:Buffer.from(session.device.publicKeySpki,'base64url'),type:'spki',format:'der'});
 const challenge=createStaffDevicePossessionChallenge({verifiedScope,publicKey,now:f.now});
 const proof=await session.answerOnce(challenge.challenge);
 assert.equal(challenge.verifyOnce(proof,verifiedScope),true);
 session.cancel();
 for(const headers of [{host:'nextflowss.com'},{origin},{cookie:''},{cookie:undefined},
  {host:'nextflowss.com','x-forwarded-host':'www.nextflowss.com'}]){
  assert.equal((await f.run({...f.req,headers:{...f.req.headers,...headers}})).status,404);
 }
 assert.equal(f.getCalls(),1);
 assert.equal((await fixture({scope:{...f.scope,origin}},www).run()).status,404);
 assert.equal((await fixture({},origin).run(f.req)).status,404);
 let requests=0;
 const wrongBrowser=fixtureBrowser(async()=>{requests++;return resultResponse(res,www+path);},{},www);
 assert.equal(await bootstrapBrowserStaffRecipientSession({now:f.now,browser:wrongBrowser}),null);
 assert.equal(await bootstrapBrowserStaffRecipientSession({origin:'https://outside.invalid',now:f.now,browser:wrongBrowser}),null);
 assert.equal(requests,0);
 const crossScope=await fixture().run();
 assert.equal(await bootstrapBrowserStaffRecipientSession({
  origin:www,now:f.now,browser:fixtureBrowser(async url=>resultResponse(crossScope,url),{},www),
 }),null);
});

test('optional composition never forwards an unconfigured or malformed bootstrap to ordinary routing',async()=>{
 let calls=0;
 const handler=withPrivateStaffRecipientBootstrap((_,res)=>{
  calls++;res.writeHead(204,{});res.end();
 },{origin:www});
 const request=fixture({},www).req;
 async function invoke(url){
  const res={writeHead(status){this.status=status;},end(){}};
  await handler({...request,url},res);return res.status;
 }
 assert.equal(await invoke(path),404);
 assert.equal(await invoke(path+'?scope=untrusted'),404);
 assert.equal(await invoke(staffEnvelopePath),404);
 assert.equal(await invoke(staffEnvelopePath+'?receipt=untrusted'),404);
 assert.equal(await invoke('/auth/providers'),204);
 assert.equal(calls,1);
 const enabled=fixture({},www,true);
 assert.equal((await enabled.run({...enabled.req,url:path+'?scope=untrusted'})).status,404);
 assert.equal((await enabled.run({...enabled.req,url:'/auth/providers'})).status,204);
 assert.equal(enabled.getCalls(),0);
 assert.throws(()=>withPrivateStaffRecipientBootstrap(()=>{},{origin:'https://outside.invalid'}),/CAPABILITY_REQUIRED/);
 assert.throws(()=>withPrivateStaffRecipientBootstrap(()=>{},{authorizeBootstrap:null}),/CAPABILITY_REQUIRED/);
 assert.throws(()=>withPrivateStaffRecipientBootstrap(()=>{},{origin:www,authorizeEnvelopeRecipient(){}}),/CAPABILITY_REQUIRED/);
});
