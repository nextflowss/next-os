import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createStaffFederation, postgresStaffFederation, grantStatement } from './staff-federated.mjs';
const providers = { google:'https://accounts.google.com', microsoft:'https://issuer.example.invalid/microsoft', apple:'https://appleid.apple.com' };
const now = 1000;
const claims = (p, subject='approved') => ({issuer:providers[p],subject,email:'admin@example.invalid',role:'admin'});
function fixture(verifyCallback = async (p, ctx) => ctx) {
  const calls=[];
  const store={async grantFederatedSession(v){calls.push(v);return v.subject==='approved';}};
  return {calls,api:createStaffFederation({providers,verifyCallback,store,now:()=>now})};
}
test('all three configured providers issue opaque sessions for prelinked identities', async()=>{
  const {api,calls}=fixture();
  assert.deepEqual(api.availableProviders,['google','microsoft','apple']);
  for(const p of Object.keys(providers)){
    const result=await api.complete(p,claims(p));
    assert.equal(result.outcome,'ok'); assert.equal(result.expires,now+28800000);
    assert.match(result.token,/^[A-Za-z0-9_-]{43}$/);
    assert.equal(calls.at(-1).tokenHash,createHash('sha256').update(result.token).digest('hex'));
    assert.equal(calls.at(-1).provider,p);assert.equal(calls.at(-1).role,undefined);assert.equal(calls.at(-1).email,undefined);
  }
});
test('unknown identity never inherits an admin email or creates an account',async()=>{
  const {api,calls}=fixture();assert.deepEqual(await api.complete('google',claims('google','not-linked')),{outcome:'invalid'});
  assert.equal(calls.length,1);assert.equal(calls[0].email,undefined);
});
test('wrong provider, issuer, subject and failed callback fail closed',async()=>{
  const {api,calls}=fixture(async(p,ctx)=>{if(ctx===null)throw Error('bad state');return ctx;});
  for(const [provider,ctx] of [['unknown',claims('google')],['apple',claims('google')],['google',null],['google',claims('google','')],['google',claims('google','x\u0000')]]){
    assert.deepEqual(await api.complete(provider,ctx),{outcome:'invalid'});
  }
  assert.equal(calls.length,0);
});
test('unconfigured providers cannot initiate access',async()=>{
  const api=createStaffFederation({providers:{},verifyCallback:async()=>{throw Error('must not call');},store:{grantFederatedSession:async()=>true}});
  assert.deepEqual(api.availableProviders,[]);assert.deepEqual(await api.complete('google',{}),{outcome:'invalid'});
});
test('Postgres grant is scoped and parameterized, no role or identity creation',async()=>{
  const calls=[];const store=postgresStaffFederation({async query(...args){calls.push(args);return {rowCount:0};}});
  assert.equal(await store.grantFederatedSession({provider:'google',issuer:providers.google,subject:'approved',tokenHash:'a'.repeat(64),expires:1000}),false);
  assert.equal(calls[0][0],grantStatement);assert.deepEqual(calls[0][1],['google',providers.google,'approved','a'.repeat(64),new Date(1000)]);
  assert.match(grantStatement,/f\.enabled AND i\.enabled/);assert.match(grantStatement,/m\.enabled/);assert.match(grantStatement,/FOR UPDATE OF f,i/);
  assert.doesNotMatch(grantStatement,/INSERT INTO nextos_auth\.identity|email|role/);
});
