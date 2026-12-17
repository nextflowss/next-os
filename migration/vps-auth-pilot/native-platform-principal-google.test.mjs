import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {Readable} from 'node:stream';
import {test} from 'node:test';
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

function fixture({configured=true,grant=true,validSignature=true,rows=new Map(),auditFail=false,subject='fixture-principal-sub',reservationUnavailable=false}={}){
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
 const principalIssue=createGooglePrincipalSessionIssuer({grantId,pool:{async query(sql,params){
  events.principal.push({sql,params});return {rows:[{granted:grant}]};
 }}});
 const principalCheck=createGooglePrincipalReservationCheck({grantId,pool:{async query(sql,params){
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
  async redeemGoogleInvitation(data){events.enrollment.push(data);return true;},
  ...(configured?{issueGooglePrincipalSession:principalIssue,isReservedGooglePrincipal:principalCheck}:{}),now:()=>now,
 });
 async function request(path,{method='GET',headers={},body}={}){
  const raw=body?Buffer.from(JSON.stringify(body)):Buffer.alloc(0);
  const req=Object.assign(Readable.from(raw.length?[raw]:[]),{url:path,method,socket:{encrypted:true},
   headers:{host:'nextflowss.com',origin,'content-length':String(raw.length),...(body?{'content-type':'application/json'}:{}),...headers}});
  const result={};
  await http(req,{writeHead(status,h){result.status=status;result.headers=h;},end(data){result.body=data;}});
  if(method==='POST'&&result.status===200){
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
