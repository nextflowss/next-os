import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign,verify} from 'node:crypto';
import {Readable} from 'node:stream';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createSocialProtocol,microsoftPersonalTenant} from './native-social-protocol.mjs';
import {createNativeSocialHttp} from './native-social-http.mjs';
import {postgresSocialState,postgresSocialFederation} from './native-social-state.mjs';

const origin='https://nextflowss.com',clientId='11111111-2222-3333-4444-555555555555';
const configs={
 google:{clientId:'fixture.apps.googleusercontent.com',clientSecret:'fixture-google'},
 microsoft:{clientId,clientSecret:'fixture-microsoft',allowedTenants:[microsoftPersonalTenant]},
 apple:{clientId:'com.fixture.nextos',teamId:'TEAM123456',keyId:'KEY1234567'}
};
const rsa=generateKeyPairSync('rsa',{modulusLength:2048});
const apple=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
configs.apple.privateKey=apple.privateKey.export({type:'pkcs8',format:'pem'});
const jwk={...rsa.publicKey.export({format:'jwk'}),alg:'RS256',use:'sig',kid:'fixture-key'};
const issuer={google:'https://accounts.google.com',microsoft:'https://login.microsoftonline.com/'+microsoftPersonalTenant+'/v2.0',apple:'https://appleid.apple.com'};
const compact=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
const digest=x=>createHash('sha256').update(x).digest('hex');
const providers=Object.keys(configs);
const states=new Map();
function jwt(claims,header={alg:'RS256',kid:'fixture-key'},key=rsa.privateKey){
 const data=compact(header)+'.'+compact(claims);return data+'.'+sign('RSA-SHA256',Buffer.from(data),key).toString('base64url');
}
function fixtureTransport(){
 const calls=[];let active=null;
 const protocol=createSocialProtocol({origin,providers:configs,fetcher:async(url,options)=>{
  calls.push({url,options});
  assert.equal(options.redirect,'error');
  const a=active;if(!a)throw Error('Unexpected network');
  if(options.method==='POST'){
   const form=options.body;
   assert.equal(form.get('grant_type'),'authorization_code');
   assert.equal(form.get('redirect_uri'),origin+'/auth/callback/'+a.provider);
   assert.equal(form.get('client_id'),configs[a.provider].clientId);
   assert.equal(form.get('code'),'fixture-code');
   if(a.provider==='apple'){
    assert.equal(form.has('code_verifier'),false);
    const parts=form.get('client_secret').split('.');
    assert.equal(JSON.parse(Buffer.from(parts[0],'base64url')).alg,'ES256');
    assert.equal(JSON.parse(Buffer.from(parts[1],'base64url')).sub,configs.apple.clientId);
    assert.equal(verify('sha256',Buffer.from(parts.slice(0,2).join('.')),{key:apple.publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(parts[2],'base64url')),true);
   }else assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'),a.url.searchParams.get('code_challenge'));
   return Response.json({id_token:a.token,access_token:'must-not-persist',refresh_token:'must-not-persist'});
  }
  return Response.json({keys:[{...jwk,...(a.provider==='microsoft'?{issuer:'https://login.microsoftonline.com/{tenantid}/v2.0'}:{})}]});
 }});
 function prepare(provider,url,changes={},header,key){
  const sec=Math.floor(Date.now()/1000),claims={iss:issuer[provider],aud:configs[provider].clientId,sub:'approved-subject',nonce:url.searchParams.get('nonce'),iat:sec,exp:sec+300,
    ...(provider==='microsoft'?{tid:microsoftPersonalTenant,ver:'2.0'}:{}),...changes};
  active={provider,url,token:jwt(claims,header,key)};return claims;
 }
 return {protocol,calls,prepare};
}
test('fixed provider endpoints, code exchange, PKCE, Apple ES256, signed issuer/audience/nonce',async()=>{
 for(const provider of providers){
  const f=fixtureTransport(),state='S'.repeat(43),nonce='N'.repeat(43),verifier='V'.repeat(43);
  const url=new URL(f.protocol.authorize(provider,{state,nonce,verifier}));
  assert.equal(url.searchParams.get('state'),state);assert.equal(url.searchParams.get('nonce'),nonce);
  assert.equal(url.searchParams.get('redirect_uri'),origin+'/auth/callback/'+provider);
  assert.equal(url.searchParams.get('response_type'),'code');
  assert.equal(url.searchParams.get('response_mode'),provider==='apple'?'form_post':'query');
  assert.equal(url.searchParams.has('code_challenge'),provider!=='apple');
  f.prepare(provider,url);
  const flow={provider,verifier,nonceHash:digest(nonce),createdAt:Date.now()};
  assert.deepEqual(await f.protocol.exchange(provider,{code:'fixture-code',flow}),{issuer:issuer[provider],subject:'approved-subject'});
  assert.equal(f.calls.length,2);
 }
});
test('rejects wrong audience, tenant, nonce, expiry, algorithm, signature and expired state',async()=>{
 const f=fixtureTransport(),state='S'.repeat(43),nonce='N'.repeat(43),verifier='V'.repeat(43),provider='microsoft';
 const url=new URL(f.protocol.authorize(provider,{state,nonce,verifier}));
 const flow={provider,verifier,nonceHash:digest(nonce),createdAt:Date.now()};
 for(const changes of [{aud:'unrelated'},{nonce:'wrong'},{exp:1},{iss:'https://evil.invalid'},{tid:'11111111-1111-1111-1111-111111111111'},{aud:[clientId,'other'],azp:'other'},{sub:''}]){
  f.prepare(provider,url,changes);await assert.rejects(f.protocol.exchange(provider,{code:'fixture-code',flow}),/verification failed/);
 }
 f.prepare(provider,url,{}, {alg:'none',kid:'fixture-key'});await assert.rejects(f.protocol.exchange(provider,{code:'fixture-code',flow}),/verification failed/);
 const alien=generateKeyPairSync('rsa',{modulusLength:2048});
 f.prepare(provider,url,{},undefined,alien.privateKey);await assert.rejects(f.protocol.exchange(provider,{code:'fixture-code',flow}),/verification failed/);
 f.prepare(provider,url);await assert.rejects(f.protocol.exchange(provider,{code:'fixture-code',flow:{...flow,createdAt:Date.now()-400000}}),/verification failed/);
});
test('SQL flow is one-use and provider/browser bound, grants only prelinked accounts, rotates and audits',async t=>{
 const engine=new PGlite();t.after(()=>engine.close());
 const db={async query(sql,args){const r=await engine.query(sql,args);return {...r,rowCount:r.affectedRows??r.rows.length};}};
 for(const name of ['schema','staff-federated-schema','native-social-schema'])await engine.exec(await readFile(new URL('./'+name+'.sql',import.meta.url),'utf8'));
 await db.query("INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES ('staff','staff@example.invalid',NULL,true)");
 await db.query("INSERT INTO nextos_auth.membership VALUES ('staff','company','admin',true)");
 for(const p of providers)await db.query('INSERT INTO nextos_auth.federated_identity VALUES($1,$2,$3,$4,true)',[p,issuer[p],'approved-subject','staff']);
 const f=fixtureTransport(),state=postgresSocialState(db),store=postgresSocialFederation(db),events=[];
 let auditUnavailable=false;
 const handler=createNativeSocialHttp({origin,protocol:f.protocol,state,store,revokeSessionHash:async hash=>{await db.query('DELETE FROM nextos_auth.session WHERE token_hash=$1',[hash]);},record:async event=>{if(auditUnavailable)throw Error('Audit unavailable');events.push(event);}});
 async function call(url,{method='GET',cookie='',body='',crossOrigin=false}={}){
  const req=Readable.from(body?[Buffer.from(body)]:[]);Object.assign(req,{url,method,socket:{encrypted:true},headers:{host:'nextflowss.com',origin:crossOrigin?'https://outside.invalid':origin,cookie,'content-length':String(Buffer.byteLength(body)),...(body?{'content-type':'application/x-www-form-urlencoded'}:{})}});
  const res={headersSent:false,writeHead(status,headers){this.status=status;this.headers=headers;this.headersSent=true;},end(payload){this.body=payload;},destroy(){throw Error('unexpected');}};
  await handler(req,res);
  if(res.headers['Content-Type']?.startsWith('application/json'))res.body=JSON.parse(res.body);
  return res;
 }
 const getCookie=(response,name)=>[].concat(response.headers['Set-Cookie']??[]).find(s=>s.startsWith(name+'='))?.split(';')[0];
 let staff='';
 for(const provider of providers){
  const start=await call('/auth/start/'+provider,{method:'POST',cookie:staff});assert.equal(start.status,200);
  const url=new URL(start.body.authorizeUrl),cookie=getCookie(start,'__Host-nextos_oauth');
  assert.ok(cookie);assert.match(start.headers['Set-Cookie'],/Secure; HttpOnly; SameSite=None/);
  f.prepare(provider,url);
  const params=new URLSearchParams({state:url.searchParams.get('state'),code:'fixture-code'}).toString();
  const path='/auth/callback/'+provider+(provider==='apple'?'':'?'+params);
  const options={method:provider==='apple'?'POST':'GET',body:provider==='apple'?params:'',cookie};
  if(provider==='google')assert.equal((await call(path,{...options,cookie:'__Host-nextos_oauth='+'X'.repeat(43)})).status,401);
  const done=await call(path,options);assert.equal(done.status,200);
  assert.doesNotMatch(done.body,/Sessão iniciada|Abrir Next OS/);
  const navigation=done.body.match(/<script>([^<]+)<\/script>/)[1];
  assert.equal(navigation,"location.replace('/os/');");
  assert.ok(done.headers['Content-Security-Policy'].includes("script-src 'sha256-"+
   createHash('sha256').update(navigation).digest('base64')+"'"));
  assert.equal(done.headers['Cache-Control'],'private, no-store');

  staff=getCookie(done,'__Host-nextos_staff');assert.ok(staff);
  assert.match(done.headers['Set-Cookie'][1],/Secure; HttpOnly; SameSite=Strict/);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_auth.session')).rows[0].n,1);
  assert.equal((await call(path,options)).status,401);
 }
 assert.equal((await call('/auth/start/google',{method:'POST',crossOrigin:true})).status,403);
 const denied=await call('/auth/start/google',{method:'POST',cookie:staff}),du=new URL(denied.body.authorizeUrl),dc=getCookie(denied,'__Host-nextos_oauth');
 f.prepare('google',du,{sub:'unlinked'});assert.equal((await call('/auth/callback/google?'+new URLSearchParams({state:du.searchParams.get('state'),code:'fixture-code'}),{cookie:dc})).status,401);
 const auditFail=await call('/auth/start/google',{method:'POST',cookie:staff}),au=new URL(auditFail.body.authorizeUrl),ac=getCookie(auditFail,'__Host-nextos_oauth');
 f.prepare('google',au);auditUnavailable=true;
 assert.equal((await call('/auth/callback/google?'+new URLSearchParams({state:au.searchParams.get('state'),code:'fixture-code'}),{cookie:ac})).status,503);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_auth.session')).rows[0].n,1);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_auth.social_flow')).rows[0].n,0);
 assert.equal(events.filter(e=>e.outcome==='ok').length,3);
 assert.ok(events.every(e=>Object.keys(e).sort().join(',')==='action,outcome,provider'));
});
