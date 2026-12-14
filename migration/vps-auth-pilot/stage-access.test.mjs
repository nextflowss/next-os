import {test} from 'node:test';import assert from 'node:assert/strict';import {generateKeyPairSync,sign} from 'node:crypto';import {stageAccessVerifier} from './stage-access.mjs';
const issuer='https://mock-team.cloudflareaccess.com', audience='a'.repeat(64),email='owner@example.invalid';
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'one',alg:'RS256'};
const now=Date.parse('2026-12-14T17:20:00Z'), sec=now/1000;
const b64=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
function encode(claims={},header={}){
  const body=b64({alg:'RS256',kid:'one',...header})+'.'+b64({iss:issuer,aud:[audience],email,exp:sec+60,...claims});
  return body+'.'+sign('RSA-SHA256',Buffer.from(body),privateKey).toString('base64url');
}
test('staging accepts only a signed token for the owner and application',async()=>{
  let reads=0;
  const check=stageAccessVerifier({issuer,audience,email,clock:()=>now,fetchKeys:async url=>{
    assert.equal(url,issuer+'/cdn-cgi/access/certs');reads++;return {ok:true,json:async()=>({keys:[jwk]})};
  }});
  assert.equal(await check(undefined),false);
  for(const bad of [encode({email:'other@example.invalid'}),encode({aud:['b'.repeat(64)]}),encode({iss:'https://other.cloudflareaccess.com'}),
                    encode({exp:sec}),encode({nbf:sec+60}),encode({}, {alg:'HS256'})])
    assert.equal(await check(bad),false);
  assert.equal(reads,0);
  assert.equal(await check(encode()),true);
  const sections=encode().split('.');sections[2]=Buffer.alloc(256).toString('base64url');
  assert.equal(await check(sections.join('.')),false);
  assert.equal(reads,1);
});
test('staging denies access if Access keys cannot be verified',async()=>{
 const check=stageAccessVerifier({issuer,audience,email,clock:()=>now,fetchKeys:async()=>{throw Error('offline');}});
 assert.equal(await check(encode()),false);
});
