import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {createNativeSocialHttp} from './native-social-http.mjs';
import {createSocialProtocol} from './native-social-protocol.mjs';

const origin='https://nextflowss.com',issuer='https://accounts.google.com';
const clientId='nominal-proof-test.apps.googleusercontent.com',address='reviewed+target@example.invalid';
const channelRef='C'.repeat(43),reviewRef='R'.repeat(43),otherRef='D'.repeat(43);
const proofStart='/auth/private-proof/start/google',staffStart='/auth/start/google';
const rsa=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...rsa.publicKey.export({format:'jwk'}),alg:'RS256',use:'sig',kid:'nominal-test'};
const sha=(s,format='hex')=>createHash('sha256').update(s).digest(format);
const base64=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
function signClaims(claims){
 const data=base64({alg:'RS256',kid:jwk.kid})+'.'+base64(claims);
 return data+'.'+sign('RSA-SHA256',Buffer.from(data),rsa.privateKey).toString('base64url');
}
function fixture({nominal=true,privateProof=true,publicMode=false}={}){
 const flows=new Map(),records=[],legacyRecords=[],staffCalls=[],logs=[],revisions=new Map();
 revisions.set(channelRef,{channelRef,reviewRef,purpose:'google_nominal_identity_only',expectedAddress:address});
 revisions.set(otherRef,{channelRef:otherRef,reviewRef:'S'.repeat(43),purpose:'google_nominal_identity_only',expectedAddress:address});
 let oauth,evidenceWritable=true,afterExchange,clock=Date.now();
 const protocol=createSocialProtocol({origin,providers:{google:{clientId,clientSecret:'fixture-google'}},now:()=>clock,
  fetcher:async(url,options)=>{
   assert.equal(options.redirect,'error');
   if(options.method==='POST'){
    assert.equal(options.body.get('redirect_uri'),origin+'/auth/callback/google');
    assert.equal(options.body.get('code'),'provider-code');
    assert.equal(sha(options.body.get('code_verifier'),'base64url'),oauth.url.searchParams.get('code_challenge'));
    afterExchange?.();
    return Response.json({id_token:oauth.token,access_token:'do-not-retain'});
   }
   return Response.json({keys:[jwk]});
  }});
 const candidate={
  origin,protocol,now:()=>clock,
  state:{async start(fields){flows.set(fields.stateHash,{...fields,createdAt:clock});return true;},
   async consume({provider,stateHash,browserHash}){const f=flows.get(stateHash);
    if(!f||f.provider!==provider||f.browserHash!==browserHash)return null;
    flows.delete(stateHash);return f;}},
  store:{async grantFederatedSession(input){staffCalls.push(input);return true;}},
  revokeSessionHash:async()=>assert.fail('unexpected staff-session revocation'),record:async event=>{logs.push(event);},
  ...(privateProof?{privateGoogleProof:{
   resolvePrivateChannel:async req=>req.headers.cookie?.includes('fixture-private=approved')?channelRef:
    req.headers.cookie?.includes('fixture-private=other')?otherRef:null,
   async recordVerifiedSubjectOnce(fields){legacyRecords.push(fields);return true;}
  }}:{}),
  proofOnly:privateProof&&!publicMode,
  ...(nominal?{privateNominalGoogleProof:{
   async resolveReviewedAddress({channelRef:ref}){return revisions.get(ref)??null;},
   async recordMatchedSubjectOnce(receipt){if(!evidenceWritable)return false;
    records.push(receipt);return true;}
  }}:{})
 };
 const handler=createNativeSocialHttp(candidate);
 async function call(path,{method='GET',cookie='',headers={},remoteAddress='127.0.0.1'}={}){
  const req=Object.assign(Readable.from([]),{method,url:path,socket:{encrypted:true,remoteAddress},
   headers:{origin,host:'nextflowss.com',cookie,...headers}});
  const res={writeHead(status,nextHeaders){this.status=status;this.headers=nextHeaders;},end(body){this.body=body;}};
  await handler(req,res);
  return res;
 }
 function prepare(url,claims={}){
  const tick=Math.floor(clock/1000);
  oauth={url,token:signClaims({iss:issuer,aud:clientId,sub:'provider-subject',nonce:url.searchParams.get('nonce'),
   iat:tick,exp:tick+300,...claims})};
 }
 async function begin({flow=proofStart,privateCookie='fixture-private=approved',claims}={}){
  const result=await call(flow,{method:'POST',cookie:privateCookie});assert.equal(result.status,200);
  const loginUrl=new URL(JSON.parse(result.body).authorizeUrl);
  const flowCookie=result.headers['Set-Cookie'].split(';')[0];
  const callback='/auth/callback/google?'+new URLSearchParams({state:loginUrl.searchParams.get('state'),code:'provider-code'});
  if(claims!==undefined)prepare(loginUrl,claims);
  return {loginUrl,flowCookie,done:(cookie=privateCookie,headers={})=>call(callback,{cookie:flowCookie+'; '+cookie,headers})};
 }
 return {call,begin,records,legacyRecords,staffCalls,logs,revisions,flows,prepare,advance:ms=>clock+=ms,
  setAfterExchange:fn=>{afterExchange=fn;},disableWriter:()=>{evidenceWritable=false;}};
}
function assertNoStaff(f){
 assert.deepEqual(f.staffCalls,[]);assert.deepEqual(f.legacyRecords,[]);
 assert.ok(f.logs.every(x=>!JSON.stringify(x).match(/provider-subject|target@example/)));
}
test('nominal mode is unavailable outside proof-only and requires both isolated capabilities',()=>{
 assert.throws(()=>fixture({publicMode:true}),/proof-only capabilities/);
 assert.throws(()=>fixture({privateProof:false}),/proof-only capabilities/);
});
test('exact signed reviewed address records only digest and matched boolean, never a staff session',async()=>{
 const f=fixture(),p=await f.begin({claims:{email:address.toUpperCase(),email_verified:true}});
 assert.equal(p.loginUrl.searchParams.get('scope'),'openid email');
 assert.equal(p.loginUrl.searchParams.get('prompt'),'select_account');
 assert.equal(p.loginUrl.searchParams.has('login_hint'),false);
 assert.doesNotMatch(p.loginUrl.href,/reviewed|target|provider-subject/);
 const r=await p.done();
 assert.equal(r.status,200);
 assert.match(r.body,/Nenhum acesso ao Next OS foi ativado/);
 assert.doesNotMatch(r.body,/reviewed|target|provider-subject/);
 assert.ok(r.headers['Set-Cookie'].every(c=>!c.startsWith('__Host-nextos_staff=')));
 assert.deepEqual(f.records,[{channelRef,reviewRef,issuer,subjectDigest:sha('provider-subject'),expectedAddressMatched:true}]);
 assert.equal((await p.done()).status,401);
 assert.equal(f.records.length,1);
 assertNoStaff(f);
});
test('missing verified claim, mismatch and alias all fail closed after signed exchange',async()=>{
 for(const claims of [{email:address,email_verified:false},{email:address},{email_verified:true},
  {email:'other@example.invalid',email_verified:true},{email:'reviewed@example.invalid',email_verified:true},
  {email:address,email_verified:'true'},{email:' '+address,email_verified:true},{email:address+'\n',email_verified:true}]){
  const f=fixture(),p=await f.begin({claims}),res=await p.done();
  assert.equal(res.status,401);assert.deepEqual(f.records,[]);
  assert.doesNotMatch(res.body,/reviewed|target|provider-subject/);
  assertNoStaff(f);
 }
});
test('unverified private session, forwarded request and absent review cannot start',async()=>{
 const f=fixture();
 assert.equal((await f.call(proofStart,{method:'POST'})).status,403);
 assert.equal((await f.call(proofStart,{method:'POST',cookie:'fixture-private=approved',headers:{'x-forwarded-for':'127.0.0.1'}})).status,404);
 assert.equal((await f.call(proofStart,{method:'POST',cookie:'fixture-private=approved',remoteAddress:'192.0.2.20'})).status,404);
 f.revisions.delete(channelRef);
 assert.equal((await f.call(proofStart,{method:'POST',cookie:'fixture-private=approved'})).status,403);
 assert.equal(f.flows.size,0);assertNoStaff(f);
});
test('different channel, changed review and mid-exchange revocation cannot record proof',async()=>{
 const f=fixture(),p=await f.begin({claims:{email:address,email_verified:true}});
 assert.equal((await p.done('fixture-private=other')).status,401);
 assert.equal((await p.done('')).status,401);
 f.revisions.get(channelRef).expectedAddress='changed@example.invalid';
 assert.equal((await p.done()).status,401);
 f.revisions.get(channelRef).expectedAddress=address;
 f.setAfterExchange(()=>f.revisions.delete(channelRef));
 assert.equal((await p.done()).status,401);
 assert.deepEqual(f.records,[]);assertNoStaff(f);
});
test('the existing signature, audience, issuer, nonce and expiry checks still protect nominal proof',async()=>{
 for(const extra of [{iss:'https://other.invalid'},{aud:'unrelated-client'},{nonce:'different-nonce'},{exp:10}]){
  const f=fixture(),p=await f.begin({claims:{email:address,email_verified:true,...extra}});
  assert.equal((await p.done()).status,401);assert.deepEqual(f.records,[]);
 }
 const f=fixture(),p=await f.begin({claims:{email:address,email_verified:true}});
 f.advance(301000);
 assert.equal((await p.done()).status,401);
 assert.deepEqual(f.records,[]);assertNoStaff(f);
});
test('uncertain writer result cannot return success or fall back to the old recorder',async()=>{
 const f=fixture(),p=await f.begin({claims:{email:address,email_verified:true}});
 f.disableWriter();
 assert.equal((await p.done()).status,401);
 assert.equal((await p.done()).status,401);
 assertNoStaff(f);
});
test('old isolated proof and ordinary staff login keep openid-only behavior and the normal staff session',async()=>{
 const privateFixture=fixture({nominal:false}),proof=await privateFixture.begin({claims:{}});
 assert.equal(proof.loginUrl.searchParams.get('scope'),'openid');
 assert.equal((await proof.done()).status,200);
 assert.equal(privateFixture.legacyRecords.length,1);assert.deepEqual(privateFixture.staffCalls,[]);
 const f=fixture({nominal:false,privateProof:false}),p=await f.begin({flow:staffStart,privateCookie:'',claims:{}});
 assert.equal(p.loginUrl.searchParams.get('scope'),'openid');
 const r=await p.done();
 assert.equal(r.status,200);
 assert.match(r.body,/location\.replace\('\/os\/'\)/);
 assert.match(r.headers['Set-Cookie'][1],/Secure; HttpOnly; SameSite=Strict/);
 assert.equal(f.staffCalls.length,1);assert.deepEqual(f.records,[]);
});
