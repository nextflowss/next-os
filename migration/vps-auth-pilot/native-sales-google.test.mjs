import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import assert from 'node:assert/strict';
import test from 'node:test';
import {createNativeSocialHttp} from './native-social-http.mjs';
import {postgresSocialState} from './native-social-state.mjs';
const origin='https://nextflowss.com',path='/auth/checkout/google',activationToken='a'.repeat(43);
const checkout={sessionId:'cs_test_SandboxFixture',activationToken};
const receipt={sessionId:checkout.sessionId,activationHash:createHash('sha256').update(activationToken).digest('hex')};
function setup({enabled=true,claimable=true,verified=true,entitled=true}={}){
 let current,flow;
 const checked=[],redeemed=[];
 const handler=createNativeSocialHttp({origin,
  protocol:{availableProviders:['google'],authorize(_p,opts){current=opts;return 'https://accounts.google.com/o/oauth2/v2/auth';},
   async exchange(){return {issuer:'https://accounts.google.com',subject:'google-fixture',...(verified?{verifiedEmail:'buyer@example.invalid'}:{})};}},
  state:{start:async data=>{flow=data;return true;},consume:async data=>{
   if(flow?.stateHash!==data.stateHash||flow?.browserHash!==data.browserHash)return null;
   const row=flow;flow=undefined;return row;
  }},
  store:{grantFederatedSession(){assert.fail('Checkout callback must not issue a session');}},
  revokeSessionHash(){assert.fail('Checkout callback must not replace anyone’s session');},
  record:async()=>{},
  ...(enabled?{checkoutActivation:{canClaim:async data=>{checked.push(data);return claimable;},redeem:async data=>{redeemed.push(data);return entitled;}}}:{}),
 });
 async function request(url,{body,headers={},method=body?'POST':'GET'}={}){
  const raw=body?Buffer.from(JSON.stringify(body)):Buffer.alloc(0);
  const req=Object.assign(Readable.from(raw.length?[raw]:[]),{url,method,socket:{encrypted:true},headers:{host:'nextflowss.com',origin,'content-type':'application/json','content-length':String(raw.length),...headers}});
  const r={};await handler(req,{writeHead(status,out){r.status=status;r.headers=out;},end(data){r.data=data;}});
  return r;
 }
 return {request,checked,redeemed,current:()=>current,flow:()=>flow,
  callback:()=>'/auth/callback/google?state='+current.state+'&code=fixture'};
}
test('checkout claim binds proof to browser and grants no session from the return page',async()=>{
 const o=setup();
 assert.equal((await o.request(path,{body:checkout,headers:{origin:'https://another.invalid'}})).status,403);
 assert.equal((await o.request(path,{body:{...checkout,verifiedEmail:'supplied@example.invalid'}})).status,400);
 const r=await o.request(path,{body:checkout});assert.equal(r.status,200);
 const cookie=r.headers['Set-Cookie'].split(';')[0];
 assert.equal(o.current().enrollment,true);assert.deepEqual(o.flow().checkout,receipt);
 assert.equal(JSON.stringify(o.flow()).includes(activationToken),false);
 assert.deepEqual(o.checked,[receipt]);
 assert.equal((await o.request(o.callback())).status,401);
 assert.equal(o.redeemed.length,0);
 const done=await o.request(o.callback(),{headers:{cookie}});
 assert.equal(done.status,200);assert.match(done.data,/Conta vinculada/);
 assert.equal(o.redeemed.length,1);assert.equal(o.redeemed[0].verifiedEmail,'buyer@example.invalid');
 assert.equal((await o.request(o.callback(),{headers:{cookie}})).status,401);
 assert.equal(o.redeemed.length,1);
});
test('disabled, pending or unverified claims cannot provision a workspace',async()=>{
 assert.equal((await setup({enabled:false}).request(path,{body:checkout})).status,404);
 const pending=setup({claimable:false});
 assert.equal((await pending.request(path,{body:checkout})).status,404);assert.equal(pending.current(),undefined);
 for(const input of [{verified:false},{entitled:false}]){
  const s=setup(input),start=await s.request(path,{body:checkout});
  const done=await s.request(s.callback(),{headers:{cookie:start.headers['Set-Cookie'].split(';')[0]}});
  assert.equal(done.status,401);assert.doesNotMatch(done.data,/Conta vinculada/);
  assert.equal(s.redeemed.length,input.verified===false?0:1);
 }
});
test('only distinct checkout state with null prior session is eligible for persistence',async()=>{
 const capture=[];const params={provider:'google',stateHash:'b'.repeat(64),browserHash:'c'.repeat(64),nonceHash:'d'.repeat(64),verifier:'z'.repeat(43),previousSessionHash:null};
 const pool={query:async(sql,args)=>{capture.push([sql,args]);return {rowCount:1};}};
 const state=postgresSocialState(pool,{checkoutEnabled:true,enrollmentEnabled:true});
 await assert.rejects(state.start({...params,checkout:receipt,enrollment:{hash:'e'.repeat(64),company:'existing'}}),/Invalid checkout/);
 await assert.rejects(state.start({...params,checkout:receipt,previousSessionHash:'f'.repeat(64)}),/Invalid checkout/);
 await assert.rejects(postgresSocialState(pool).start({...params,checkout:receipt}),/Invalid checkout/);
 assert.equal(await state.start({...params,checkout:receipt}),true);
 assert.match(capture[0][0],/checkout_session_id,checkout_activation_hash/);
 assert.deepEqual(capture[0][1].slice(6),[null,null,receipt.sessionId,receipt.activationHash]);
});
