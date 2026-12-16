import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import {test} from 'node:test';
import {createNativeSocialHttp} from './native-social-http.mjs';

const origin='https://nextflowss.com';
const secret='q'.repeat(43);
const invitation='QA-A.'+secret;
function setup(withEnrollment=true){
 let current, flow, calls=[], verifiedEmail='fixture@example.invalid';
 const handler=createNativeSocialHttp({origin,
  protocol:{availableProviders:['google'],authorize(_p,data){current=data;return 'https://accounts.google.com/o/oauth2/v2/auth?state='+data.state;},
   async exchange(){return {issuer:'https://accounts.google.com',subject:'verified-fixture',...(verifiedEmail?{verifiedEmail}:{})};}},
  state:{async start(data){flow=data;return true;},async consume(data){
   if(!flow||flow.stateHash!==data.stateHash||flow.browserHash!==data.browserHash)return null;
   const stored=flow;flow=null;return stored;
  }},
  store:{async grantFederatedSession(){assert.fail('first access must not issue a session');}},
  async revokeSessionHash(){assert.fail('first access must not revoke a session');},async record(){},
  ...(withEnrollment?{redeemGoogleInvitation:async data=>{calls.push(data);return true;}}:{})
 });
 async function request(path,{body,headers={},method=body?'POST':'GET'}={}){
  const raw=body?JSON.stringify(body):'';
  const req=Object.assign(Readable.from(raw?[Buffer.from(raw)]:[]),{url:path,method,socket:{encrypted:true},
   headers:{host:'nextflowss.com',origin,'content-length':String(Buffer.byteLength(raw)),...(raw?{'content-type':'application/json'}:{}),...headers}});
  const r={};await handler(req,{writeHead(status,h){r.status=status;r.headers=h;},end(content){r.body=content;}});
  return r;
 }
 return {request,calls,getCurrent:()=>current,setVerifiedEmail:x=>{verifiedEmail=x;}};
}
test('gated first access binds the POST to its original browser, verifies claims and does not issue a session',async()=>{
 const {request,calls,getCurrent}=setup();
 assert.deepEqual(JSON.parse((await request('/auth/providers')).body),{providers:['google'],firstAccess:true});
 const path='/auth/first-access/google';
 assert.equal((await request(path,{body:{invitation},headers:{origin:'https://elsewhere.invalid'}})).status,403);
 assert.equal((await request(path,{body:{invitation:'x'.repeat(600)}})).status,400);
 assert.equal((await request(path,{body:{invitation},headers:{cookie:'__Host-nextos_staff='+'X'.repeat(43)}})).status,403);
 const start=await request(path,{body:{invitation}});
 assert.equal(start.status,200);
 assert.equal(start.body.includes(secret),false);
 assert.equal(getCurrent().enrollment,true);
 const cookie=start.headers['Set-Cookie'].split(';')[0];
 const callback='/auth/callback/google?state='+getCurrent().state+'&code=fixture';
 assert.equal((await request(callback)).status,401);
 assert.equal(calls.length,0);
 const done=await request(callback,{headers:{cookie}});
 assert.match(done.body,/Conta vinculada/);
 assert.doesNotMatch(done.headers['Set-Cookie'],/__Host-nextos_staff/);
 assert.equal((await request(callback,{headers:{cookie}})).status,401);
 assert.deepEqual(calls,[{hash:createHash('sha256').update(secret).digest('hex'),company:'QA-A',issuer:'https://accounts.google.com',subject:'verified-fixture',email:'fixture@example.invalid'}]);
});
test('disabled endpoint and missing verification never reach redemption',async()=>{
 const path='/auth/first-access/google';
 const disabled=setup(false);
 assert.deepEqual(JSON.parse((await disabled.request('/auth/providers')).body),{providers:['google']});
 assert.equal((await disabled.request(path,{body:{invitation}})).status,404);
 const enabled=setup();
 enabled.setVerifiedEmail(null);
 const start=await enabled.request(path,{body:{invitation}});
 const callback='/auth/callback/google?state='+enabled.getCurrent().state+'&code=fixture';
 assert.equal((await enabled.request(callback,{headers:{cookie:start.headers['Set-Cookie'].split(';')[0]}})).status,401);
 assert.equal(enabled.calls.length,0);
});
