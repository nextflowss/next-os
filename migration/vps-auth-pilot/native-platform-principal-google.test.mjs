import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {Readable} from 'node:stream';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {createNativeSocialHttp} from './native-social-http.mjs';
import {createSocialProtocol} from './native-social-protocol.mjs';
import {createGooglePrincipalSessionIssuer,createGooglePrincipalReservationCheck} from './native-platform-principal.mjs';

const origin='https://nextflowss.com';
const issuer='https://accounts.google.com';
const principal='/auth/platform/start/google';
const clientId='fixture-client.apps.googleusercontent.com';
const grantId='00000000-0000-4000-8000-000000000001';
const now=1770000000000;
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'fixture-key',alg:'RS256',use:'sig'};
const b64=obj=>Buffer.from(JSON.stringify(obj)).toString('base64url');
const hash=x=>createHash('sha256').update(x).digest('hex');

function fixture({configured=true,grant=true,validSignature=true,rows=new Map(),auditFail=false,subject='fixture-principal-sub',reservationUnavailable=false,privateGoogleProof,proofOnly=false,privatePlatform,unifiedPrincipalLogin=false}={}){
 const origin=unifiedPrincipalLogin?'https://www.nextflowss.com':'https://nextflowss.com';
 const events={signed:0,provider:[],principal:[],reservation:[],normal:[],enrollment:[],revoked:[]};
 let nonce,providerState;
 const json=obj=>new Response(JSON.stringify(obj),{headers:{'Content-Type':'application/json'}});
 const protocol=createSocialProtocol({origin,providers:{google:{clientId,clientSecret:'fixture-only'}},now:()=>now,async fetcher(url,opt){
  events.provider.push(url);
  if(url==='https://www.googleapis.com/oauth2/v3/certs')return json({keys:[jwk]});
  assert.equal(url,'https://oauth2.googleapis.com/token');
  assert.equal(opt.body.get('redirect_uri'),origin+'/auth/callback/google');
  const data=b64({alg:'RS256',kid:'fixture-key'})+'.'+b64({iss:issuer,sub:subject,aud:clientId,
   iat:now/1000,exp:now/1000+60,nonce,email_verified:true,email:'fixture@example.invalid'});
  const sig=sign('sha256',Buffer.from(data),privateKey);
  if(!validSignature)sig[0]=sig[0]^1;
  events.signed++;
  return json({id_token:data+'.'+sig.toString('base64url')});
 }});
 const principalIssue=createGooglePrincipalSessionIssuer({grantId,renewalOnly:unifiedPrincipalLogin,pool:{async query(sql,params){
  events.principal.push({sql,params});return {rows:[{granted:grant}]};
 }}});
 const principalCheck=createGooglePrincipalReservationCheck({grantId,renewalOnly:unifiedPrincipalLogin,pool:{async query(sql,params){
  events.reservation.push({sql,params});
  return {rows:[{reserved:reservationUnavailable?null:params[2]==='fixture-principal-sub'}]};
 }}});
 const http=createNativeSocialHttp({origin,protocol,
  state:{async start(flow){rows.set(flow.stateHash,{...flow,createdAt:now});return true;},
   async consume({stateHash,provider,browserHash}){
    const flow=rows.get(stateHash);
    if(!flow||flow.provider!==provider||flow.browserHash!==browserHash)return null;
    rows.delete(stateHash);return flow;
   }},
  store:{async grantFederatedSession(data){events.normal.push(data);return true;}},
  async revokeSessionHash(tokenHash){events.revoked.push(tokenHash);},
  async record(event){if(auditFail&&event.outcome==='ok')throw Error('fixture unavailable');},
  ...((proofOnly||unifiedPrincipalLogin)?{}:{async redeemGoogleInvitation(data){events.enrollment.push(data);return true;}}),
  unifiedPrincipalLogin,
  proofOnly,
  ...(privateGoogleProof===undefined?{}:{privateGoogleProof}),
  ...(privatePlatform===undefined?{}:{privatePlatform}),
  ...(configured?{issueGooglePrincipalSession:principalIssue,isReservedGooglePrincipal:principalCheck}:{}),now:()=>now,
 });
 async function request(path,{method='GET',headers={},body}={}){
  const raw=body?Buffer.from(JSON.stringify(body)):Buffer.alloc(0);
  const req=Object.assign(Readable.from(raw.length?[raw]:[]),{url:path,method,socket:{encrypted:true},
   headers:{host:new URL(origin).host,origin,'content-length':String(raw.length),...(body?{'content-type':'application/json'}:{}),...headers}});
  const result={};
  await http(req,{writeHead(status,h){result.status=status;result.headers=h;},end(data){result.body=data;}});
  if(method==='POST'&&result.status===200&&JSON.parse(result.body).authorizeUrl){
   const u=new URL(JSON.parse(result.body).authorizeUrl);
   nonce=u.searchParams.get('nonce');providerState=u.searchParams.get('state');result.authorize=u;
  }
  return result;
 }
 return {request,events,rows,state:()=>providerState};
}
const post={method:'POST'};
const cookie=r=>r.headers['Set-Cookie'].split(';')[0];
const cb=state=>'/auth/callback/google?state='+encodeURIComponent(state)+'&code=fixture-code';

test('defaults off: privileged start is 404, normal Google login and enrollment remain distinct',async()=>{
 const f=fixture({configured:false});
 assert.equal((await f.request(principal,post)).status,404);
 assert.deepEqual(JSON.parse((await f.request('/auth/providers')).body),{providers:['google'],firstAccess:true});
 const normal=await f.request('/auth/start/google',post);
 assert.doesNotMatch(f.state(),/^platform\./);
 assert.equal((await f.request(cb(f.state()),{headers:{cookie:cookie(normal)}})).status,200);
 assert.equal(f.events.normal.length,1);
 const enroll=await f.request('/auth/first-access/google',{...post,body:{invitation:'qa-org.'+'a'.repeat(43)}});
 assert.equal((await f.request(cb(f.state()),{headers:{cookie:cookie(enroll)}})).status,200);
 assert.equal(f.events.enrollment.length,1);assert.equal(f.events.normal.length,1);
 assert.equal(f.events.principal.length,0);
});
test('verified Google callback issues a short principal session only and uses server-fixed grant',async()=>{
 const f=fixture();
 assert.deepEqual(JSON.parse((await f.request('/auth/providers')).body),{providers:['google'],firstAccess:true,platformPrincipal:true});
 assert.equal((await f.request(principal,{...post,headers:{origin:'https://elsewhere.invalid'}})).status,403);
 assert.equal((await f.request(principal,{...post,body:{grantId}})).status,403);
 const start=await f.request(principal,post);
 const raw=f.state();
 assert.match(raw,/^platform\.[A-Za-z0-9_-]{43}$/);
 assert.equal(start.authorize.searchParams.get('prompt'),'select_account');
 assert.equal(start.authorize.searchParams.get('scope'),'openid');
 assert.equal(start.authorize.searchParams.get('code_challenge_method'),'S256');
 assert.equal(f.rows.has(hash('nextos-platform-oidc-v1\0'+raw)),true);
 assert.equal(f.rows.has(hash(raw)),false);
 assert.equal((await f.request(cb(raw))).status,401);
 const success=await f.request(cb(raw),{headers:{cookie:cookie(start)}});
 assert.equal(success.status,200);assert.equal(f.events.normal.length,0);
 assert.match(success.headers['Set-Cookie'][1],/Max-Age=900$/);
 assert.deepEqual(f.events.provider,['https://oauth2.googleapis.com/token','https://www.googleapis.com/oauth2/v3/certs']);
 const [call]=f.events.principal;
 assert.match(call.sql,/nextos_platform\.issue_google_principal_session/);
 assert.deepEqual(call.params.slice(0,3),[grantId,issuer,'fixture-principal-sub']);
 assert.match(call.params[3],/^[a-f0-9]{64}$/);
 assert.equal(call.params[4].valueOf(),now+900000);
 assert.equal((await f.request(cb(raw),{headers:{cookie:cookie(start)}})).status,401);
 assert.equal(f.events.principal.length,1);
});
test('stripping the purpose prefix and disabling the feature cannot downgrade a pending flow',async()=>{
 const f=fixture();
 const start=await f.request(principal,post), raw=f.state(), headers={cookie:cookie(start)};
 assert.equal((await f.request(cb(raw.slice('platform.'.length)),{headers})).status,401);
 assert.equal(f.events.signed,0);assert.equal(f.events.normal.length,0);
 const disabled=fixture({configured:false,rows:f.rows});
 assert.equal((await disabled.request(cb(raw),{headers})).status,401);
 assert.equal(disabled.events.signed,0);assert.equal(disabled.events.normal.length,0);
 assert.equal(f.rows.size,1);
});
test('invalid signature never hits the privileged issuer; issuer denial and audit failure never fall back',async()=>{
 for(const scenario of [{validSignature:false},{grant:false},{auditFail:true}]){
  const f=fixture(scenario);
  const start=await f.request(principal,post);
  const result=await f.request(cb(f.state()),{headers:{cookie:cookie(start)}});
  assert.equal(result.status,401);assert.equal(f.events.normal.length,0);
  assert.equal(f.events.principal.length,scenario.validSignature===false?0:1);
  assert.equal(f.events.revoked.length,scenario.validSignature===false?0:1);
  assert.equal(result.headers['Set-Cookie'].join(' ').includes('__Host-nextos_staff'),false);
 }
});

test('separately started regular Google denies the reserved principal and leaves other staff unchanged',async()=>{
 for(const run of [
  {args:{},status:401,normal:0},
  {args:{subject:'fixture-normal-user'},status:200,normal:1},
  {args:{reservationUnavailable:true},status:401,normal:0}
 ]){
  const f=fixture(run.args), start=await f.request('/auth/start/google',post);
  const result=await f.request(cb(f.state()),{headers:{cookie:cookie(start)}});
  assert.equal(result.status,run.status);
  assert.equal(f.events.normal.length,run.normal);
  assert.equal(f.events.principal.length,0);
  assert.deepEqual(f.events.reservation,[{
   sql:'SELECT nextos_platform.is_configured_google_principal($1,$2,$3) AS reserved',
   params:[grantId,issuer,run.args.subject??'fixture-principal-sub']
  }]);
 }
});

const proofRoute='/auth/private-proof/start/google';
const fixtureChannel='Q'.repeat(43);
function privateProofFixture(options={}){
 let available,accepted=true;
 const recorded=[];
 const privateGoogleProof={
  async resolvePrivateChannel(){return available;},
  async recordVerifiedSubjectOnce(data){recorded.push(data);return accepted;},
 };
 const f=fixture({privateGoogleProof,...options});
 return {...f,recorded,channel(value){available=value;},accept(value){accepted=value;}};
}
test('only a preverified private channel may start Google evidence; canonical callback never grants access',async()=>{
 assert.equal((await fixture().request(proofRoute,post)).status,404);
 const f=privateProofFixture();
 assert.equal((await f.request(proofRoute,post)).status,403);
 f.channel(fixtureChannel);
 assert.equal((await f.request(proofRoute,{...post,headers:{origin:'https://elsewhere.invalid'}})).status,403);
 assert.equal((await f.request(proofRoute,{...post,body:{channelRef:fixtureChannel}})).status,403);
 const start=await f.request(proofRoute,post);
 const value=f.state();
 assert.equal(start.status,200);
 assert.match(value,/^proof\.[A-Za-z0-9_-]{43}$/);
 assert.equal(start.authorize.searchParams.get('scope'),'openid');
 assert.equal(start.authorize.searchParams.get('redirect_uri'),origin+'/auth/callback/google');
 const headers={cookie:cookie(start)};
 f.channel('Z'.repeat(43));
 assert.equal((await f.request(cb(value),{headers})).status,401);
 f.channel(fixtureChannel);
 assert.equal((await f.request(cb(value.slice(6)),{headers})).status,401);
 const result=await f.request(cb(value),{headers});
 assert.equal(result.status,200);
 assert.match(result.body,/Nenhum acesso/);
 assert.equal(result.body.includes('fixture-principal-sub'),false);
 assert.equal(result.headers['Set-Cookie'].includes('__Host-nextos_staff'),false);
 assert.deepEqual(f.recorded,[{channelRef:fixtureChannel,issuer:'https://accounts.google.com',subject:'fixture-principal-sub'}]);
 assert.equal((await f.request(cb(value),{headers})).status,401);
 assert.equal(f.recorded.length,1);
 assert.deepEqual([f.events.principal,f.events.normal,f.events.enrollment],[[],[],[]]);
});
test('private proof cannot fall back on malformed provider signatures, removed gate or durable rejection',async()=>{
 for(const scenario of ['signature','disabled','write-rejected']){
  const f=privateProofFixture({validSignature:scenario!=='signature'});
  f.channel(fixtureChannel);
  f.accept(scenario!=='write-rejected');
  const start=await f.request(proofRoute,post);
  const run=scenario==='disabled'?fixture({rows:f.rows}):f;
  const result=await run.request(cb(f.state()),{headers:{cookie:cookie(start)}});
  assert.equal(result.status,401);
  assert.equal(f.recorded.length,scenario==='write-rejected'?1:0);
  assert.deepEqual([run.events.principal,run.events.normal,run.events.enrollment],[[],[],[]]);
 }
});

test('the confirmation screen is private and starts only Google proof after an explicit click',async()=>{
 const path='/auth/private-proof';
 assert.equal((await fixture().request(path)).status,404);
 const f=privateProofFixture();
 assert.equal((await f.request(path)).status,404);
 f.channel(fixtureChannel);
 assert.equal((await f.request(path+'?identity=untrusted')).status,404);
 assert.equal((await f.request(path,{headers:{authorization:'Bearer untrusted'}})).status,404);
 assert.equal((await f.request(path,{headers:{cookie:'__Host-nextos_staff='+'S'.repeat(43)}})).status,404);
 const page=await f.request(path);
 assert.equal(page.status,200);
 assert.match(page.body,/Não ativa o perfil/);
 assert.match(page.headers['Cache-Control'],/no-store/);
 assert.equal(page.headers['Set-Cookie'],undefined);
 const source=page.body.match(/<script>([\s\S]+)<\/script>/)[1];
 assert.ok(page.headers['Content-Security-Policy'].includes("script-src 'sha256-"+createHash('sha256').update(source).digest('base64')+"'"));
 assert.equal(page.body.includes(fixtureChannel),false);
 let click;
 const actions=[], status={textContent:''}, button={disabled:false,addEventListener(_,fn){click=fn;}};
 const authorization=await f.request(proofRoute,post);
 const valid=authorization.authorize.href;
 let redirectUrl=valid.replace('accounts.google.com','example.invalid');
 runInNewContext(source,{
  document:{getElementById:id=>id==='verify-google'?button:status},
  location:{origin,assign:url=>actions.push(['navigate',url])},URL,Error,
  fetch:async(path,options)=>{actions.push(['fetch',path,options.method,options.body]);return {ok:true,json:async()=>({authorizeUrl:redirectUrl})};}
 });
 assert.equal(actions.length,0);
 await click();
 assert.deepEqual(actions,[['fetch',proofRoute,'POST',undefined]]);
 assert.equal(button.disabled,false);
 redirectUrl=valid;
 await click();
 assert.deepEqual(actions.slice(-2),[['fetch',proofRoute,'POST',undefined],['navigate',valid]]);
 assert.deepEqual([f.events.principal,f.events.normal,f.events.enrollment],[[],[],[]]);
});

test('pairing establishes a proof cookie only and excludes all existing login modes',async()=>{
 const pair='/auth/private-proof/pair';
 const oneTime='B'.repeat(43), bearer='C'.repeat(43), seen=[];
 const f=fixture({configured:false,proofOnly:true,privateGoogleProof:{
  async claimReviewedPair(code){
   seen.push(code);
   return code===oneTime&&seen.length===1?bearer:null;
  },
  async resolvePrivateChannel(req){
   return req.headers.cookie?.includes('='+bearer)?fixtureChannel:null;
  },
  async recordVerifiedSubjectOnce(){return true;},
 }});
 assert.equal((await f.request('/auth/start/google',post)).status,404);
 assert.equal((await f.request('/auth/providers')).status,404);
 assert.equal((await f.request(pair,{...post,headers:{origin:'https://elsewhere.invalid'},body:{pairingCode:oneTime}})).status,403);
 assert.equal((await f.request(pair,{...post,body:{pairingCode:oneTime,role:'admin'}})).status,400);
 assert.deepEqual(seen,[]);
 const paired=await f.request(pair,{...post,body:{pairingCode:oneTime}});
 assert.equal(paired.status,200);
 assert.match(paired.headers['Set-Cookie'],/^__Host-nextos_private_proof=.*; Secure; HttpOnly; SameSite=Lax; Max-Age=300$/);
 assert.equal(paired.body.includes(bearer),false);
 assert.equal((await f.request(pair,{...post,body:{pairingCode:oneTime}})).status,404);
 const proofCookie=cookie(paired);
 assert.equal((await f.request('/auth/private-proof',{headers:{cookie:proofCookie}})).status,200);
 const start=await f.request(proofRoute,{...post,headers:{cookie:proofCookie}});
 const result=await f.request(cb(f.state()),{headers:{cookie:proofCookie+'; '+cookie(start)}});
 assert.equal(result.status,200);
 assert.equal(result.headers['Set-Cookie'].some(value=>value.includes('__Host-nextos_staff')),false);
 assert.equal(result.headers['Set-Cookie'].some(value=>value.startsWith('__Host-nextos_private_proof=;')&&value.endsWith('Max-Age=0')),true);
 assert.deepEqual([f.events.principal,f.events.normal,f.events.enrollment],[[],[],[]]);
});

test('reviewed platform screen and callback require the same private browser and an independently armed authorization',async()=>{
 const path='/auth/platform/verify';
 let ref,armed=false;
 const f=fixture({privatePlatform:{
  async resolveReviewedBrowser(){return ref;},
  async hasArmedApproval(ref){return armed&&ref==='R'.repeat(43);},
 }});
 assert.equal((await f.request(path)).status,404);
 assert.equal((await f.request(principal,post)).status,403);
 ref='R'.repeat(43);
 const page=await f.request(path);
 assert.equal(page.status,200);
 assert.match(page.body,/Aguarde o aviso/);
 assert.equal(page.body.includes(ref),false);
 assert.equal(page.headers['Set-Cookie'],undefined);
 assert.equal((await f.request(principal,post)).status,403);
 assert.equal(f.rows.size,0);
 assert.equal((await f.request('/auth/providers')).body.includes('platformPrincipal'),false);
 armed=true;
 const started=await f.request(principal,post);
 assert.equal(started.status,200);
 const state=f.state(), headers={cookie:cookie(started)};
 armed=false;
 assert.equal((await f.request(cb(state),{headers})).status,401);
 armed=true;
 ref='T'.repeat(43);
 assert.equal((await f.request(cb(state),{headers})).status,401);
 assert.equal(f.events.signed,0);
 ref='R'.repeat(43);
 const result=await f.request(cb(state),{headers});
 assert.equal(result.status,200);
 assert.equal(f.events.principal.length,1);
 assert.equal(f.events.normal.length,0);
 assert.equal((await f.request(cb(state),{headers})).status,401);
});

test('WWW renewal offers one Google path and the verified subject gets the owner session',async()=>{
 const owner=fixture({unifiedPrincipalLogin:true});
 assert.deepEqual(JSON.parse((await owner.request('/auth/providers')).body),{providers:['google']});
 assert.equal((await owner.request(principal,post)).status,404);
 assert.equal((await owner.request('/auth/platform/verify')).status,404);
 const started=await owner.request('/auth/start/google',post), raw=owner.state();
 assert.doesNotMatch(raw,/^platform\./);
 assert.equal(started.authorize.searchParams.get('prompt'),'select_account');
 assert.equal(started.authorize.searchParams.get('redirect_uri'),'https://www.nextflowss.com/auth/callback/google');
 assert.equal((await owner.request(cb(raw))).status,401);
 const returned=await owner.request(cb(raw),{headers:{cookie:cookie(started)}});
 assert.equal(returned.status,200);
 assert.match(returned.headers['Set-Cookie'][1],/Max-Age=7200$/);
 assert.equal(owner.events.normal.length,0);
 assert.equal(owner.events.principal.length,1);
 assert.match(owner.events.principal[0].sql,/issue_renewal_google_principal_session/);
 assert.match(owner.events.reservation[0].sql,/is_renewal_google_principal/);
 assert.equal((await owner.request(cb(raw),{headers:{cookie:cookie(started)}})).status,401);

 // The signed e-mail is identical to that in the owner's stub token: only
 // the exact identity's Google subject changes the server-side decision.
 const other=fixture({unifiedPrincipalLogin:true,subject:'fixture-staff-sub'});
 const ordinary=await other.request('/auth/start/google',post);
 const accepted=await other.request(cb(other.state()),{headers:{cookie:cookie(ordinary)}});
 assert.equal(accepted.status,200);
 assert.match(accepted.headers['Set-Cookie'][1],/Max-Age=28800$/);
 assert.equal(other.events.principal.length,0);
 assert.equal(other.events.normal.length,1);
});

test('one-button flow never downgrades a denied owner or unknown reservation into a staff session',async()=>{
 for(const options of [{grant:false},{reservationUnavailable:true},{validSignature:false},{auditFail:true}]){
  const f=fixture({unifiedPrincipalLogin:true,...options});
  const start=await f.request('/auth/start/google',post);
  assert.equal((await f.request(cb(f.state()),{headers:{cookie:cookie(start)}})).status,401);
  assert.equal(f.events.normal.length,0);
  if(options.auditFail||options.grant===false)assert.equal(f.events.revoked.length,1);
 }
});
