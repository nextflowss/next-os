import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {Readable} from 'node:stream';
import {createStandaloneNominalResolver,createStandaloneProofHandler,parseStandaloneProofSettings,
 privateProofOrigin as origin} from './native-private-google-proof-launcher.mjs';

const issuer='https://accounts.google.com',port=18450;
const google={clientId:'proof-launcher-fixture.apps.googleusercontent.com',clientSecret:'fixture-only-protocol'};
const role='nextos_app_private_proof',bearer='B'.repeat(43),channelRef='C'.repeat(43),reviewRef='R'.repeat(43);
const expectedAddress='fixture-nominal@example.invalid',subject='synthetic-proof-subject';
const sha=(value,format='hex')=>createHash('sha256').update(value).digest(format);
const start='/auth/private-proof/start/google';
const approved='__Host-nextos_private_proof='+bearer,epoch=Date.now();
const reviewed={channelRef,reviewRef,expectedAddress,reviewedAtMs:epoch-1000,expiresAtMs:epoch+60000};
const nominalSettings={database:'nextos_proof_nominal_qa',port,nominalProof:true};
const ordinarySettings={database:'nextos_proof_legacy_qa',port};
const rsa=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...rsa.publicKey.export({format:'jwk'}),alg:'RS256',use:'sig',kid:'standalone-fixture'};
const compact=x=>Buffer.from(JSON.stringify(x)).toString('base64url');

test('nominal launcher requires explicit opt-in and separate nominal proof database',()=>{
 assert.deepEqual(parseStandaloneProofSettings(ordinarySettings),ordinarySettings);
 assert.deepEqual(parseStandaloneProofSettings(nominalSettings),nominalSettings);
 for(const unsafe of [null,true,{...ordinarySettings,nominalProof:true},
  {...nominalSettings,nominalProof:false},{database:nominalSettings.database,port},
  {...nominalSettings,host:'0.0.0.0'},{...nominalSettings,database:'nextos_migration_qa'},{...nominalSettings,port:443}]){
  assert.throws(()=>parseStandaloneProofSettings(unsafe),/PRIVATE_PROOF_SERVICE_INVALID/);
 }
});
test('protected review accepts one live approved address bound to exact channel/review, never overrides expiry',async()=>{
 let tick=epoch;
 const resolve=createStandaloneNominalResolver(reviewed,{now:()=>tick});
 assert.deepEqual(await resolve({channelRef,reviewRef}),{channelRef,reviewRef,expectedAddress});
 assert.equal(await resolve({channelRef:'X'.repeat(43),reviewRef,expectedAddress}),null);
 assert.equal(await resolve({channelRef,reviewRef:'X'.repeat(43),expectedAddress}),null);
 for(const wrong of [undefined,{...reviewed,address:expectedAddress},
  {...reviewed,expectedAddress:expectedAddress+'\n'},{...reviewed,reviewedAtMs:epoch+10},
  {...reviewed,expiresAtMs:epoch},{...reviewed,expiresAtMs:epoch+1200000}]){
  assert.throws(()=>createStandaloneNominalResolver(wrong,{now:()=>tick}),/PRIVATE_PROOF_SERVICE_INVALID/);
 }
 tick=reviewed.expiresAtMs;
 assert.equal(await resolve({channelRef,reviewRef}),null);
});
async function fixture({nominal=true,review=reviewed,mode=true}={}){
 let oauth,clock=epoch,consumed=false,started=[];
 const queries=[],state=new Map(),settings=nominal?nominalSettings:ordinarySettings;
 const pool={async connect(){return {release(){},async query(sql,args){
  queries.push({sql,args});
  if(sql.startsWith('SELECT current_database()')){
   assert.equal(sql.includes('AND NOT has_function_privilege'),nominal);
   return {rows:[{role,database:settings.database,allowed:mode}]};
  }
  if(sql.includes('resolve_session('))return {rows:!consumed&&args[0]===sha(bearer)
   ?[{channel_ref:channelRef,issued_at_ms:epoch,expires_at_ms:epoch+300000}]:[]};
  if(sql.includes('resolve_nominal_review('))return {rows:!consumed&&args[0]===channelRef?[{review_ref:reviewRef}]:[]};
  if(sql.includes('start_oauth(')){started=args;state.set(args[0],args);return {rows:[{accepted:true}]};}
  if(sql.includes('consume_oauth(')){
   const row=state.get(args[0]);
   if(!row||row[1]!==args[1])return {rows:[]};
   state.delete(args[0]);return {rows:[{nonce_hash:row[2],verifier:row[3],created_at_ms:clock}]};
  }
  if(sql.includes('record_nominal_subject_once($')||sql.includes('record_subject_once($')){
   assert.deepEqual(args,nominal?[channelRef,reviewRef,sha(subject),true]:[channelRef,sha(subject)]);
   consumed=true;return {rows:[{accepted:true}]};
  }
  return {rows:[]};
 }};}};
 const handler=await createStandaloneProofHandler({settings,pool,google,
  ...(nominal?{reviewedNominalContext:review}:{}),now:()=>clock,
  fetcher:async(_url,options)=>{
   if(options.method!=='POST')return Response.json({keys:[jwk]});
   assert.equal(options.body.get('redirect_uri'),origin+'/auth/callback/google');
   assert.equal(sha(options.body.get('code_verifier'),'base64url'),oauth.authUrl.searchParams.get('code_challenge'));
   assert.equal(options.body.get('code_verifier'),started[3]);
   return Response.json({id_token:oauth.token,access_token:'not-captured',refresh_token:'not-captured'});
  }});
 async function call(url,{method='GET',cookie='',remoteAddress='127.0.0.1'}={}){
  const request=Object.assign(Readable.from([]),{url,method,socket:{encrypted:true,remoteAddress},
   headers:{host:'nextflowss.com',origin,cookie}});
  const out={writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};
  await handler(request,out);return out;
 }
 async function login(extra={},cookie=approved){
  const response=await call(start,{method:'POST',cookie});
  assert.equal(response.status,200);
  const authUrl=new URL(JSON.parse(response.body).authorizeUrl),nonce=authUrl.searchParams.get('nonce');
  const sec=Math.floor(clock/1000);
  const claims={iss:issuer,aud:google.clientId,sub:subject,nonce,iat:sec,exp:sec+300,...extra};
  const compactToken=compact({alg:'RS256',kid:jwk.kid})+'.'+compact(claims);
  oauth={authUrl,token:compactToken+'.'+sign('RSA-SHA256',Buffer.from(compactToken),rsa.privateKey).toString('base64url')};
  const url='/auth/callback/google?'+new URLSearchParams({state:authUrl.searchParams.get('state'),code:'fake-code'});
  const browserCookie=response.headers['Set-Cookie'].split(';')[0]+'; '+cookie;
  return {authUrl,done:remoteAddress=>call(url,{cookie:browserCookie,remoteAddress})};
 }
 return {call,login,queries,moveClock:x=>{clock=x;}};
}
test('standalone protected launcher verifies signed nominal match and never exposes team login/session',async()=>{
 const f=await fixture();
 assert.equal((await f.call('/auth/start/google',{method:'POST'})).status,404);
 assert.equal((await f.call(start,{method:'POST'})).status,403);
 const l=await f.login({email:expectedAddress,email_verified:true});
 assert.equal(l.authUrl.searchParams.get('scope'),'openid email');
 assert.equal((await l.done('192.0.2.13')).status,404);
 const r=await l.done();
 assert.equal(r.status,200);
 assert.match(r.body,/Nenhum acesso ao Next OS foi ativado/);
 assert.ok(r.headers['Set-Cookie'].every(c=>!c.startsWith('__Host-nextos_staff')));
 assert.equal((await l.done()).status,401);
 assert.equal(f.queries.filter(x=>x.sql.includes('record_nominal_subject_once($')).length,1);
 assert.doesNotMatch(JSON.stringify([l.authUrl.href,r,f.queries]),/fixture-nominal@example|synthetic-proof-subject|not-captured/);
});
test('proof-only launcher refuses mismatch, unverified or expired reviewed account and bad storage ACLs',async()=>{
 await assert.rejects(fixture({mode:false}),/ROLE_REJECTED/);
 for(const claims of [{email:expectedAddress,email_verified:false},{email:'other@example.invalid',email_verified:true}]){
  const f=await fixture(),l=await f.login(claims);
  assert.equal((await l.done()).status,401);
  assert.equal(f.queries.filter(x=>x.sql.includes('record_nominal_subject_once($')).length,0);
 }
 const f=await fixture(),l=await f.login({email:expectedAddress,email_verified:true});
 f.moveClock(reviewed.expiresAtMs);
 assert.equal((await l.done()).status,401);
 assert.equal(f.queries.filter(x=>x.sql.includes('record_nominal_subject_once($')).length,0);
});
test('original standalone proof-only launcher stays on the subject-only path without nominal setting',async()=>{
 const f=await fixture({nominal:false}),l=await f.login();
 assert.equal(l.authUrl.searchParams.get('scope'),'openid');
 assert.equal((await l.done()).status,200);
 assert.equal(f.queries.filter(x=>x.sql.includes('record_subject_once($')).length,1);
 assert.doesNotMatch(JSON.stringify(f.queries),/resolve_nominal_review/);
});
