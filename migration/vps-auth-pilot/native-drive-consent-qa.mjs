import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {createNativeDriveConsentHttp,driveConsentPaths as routes} from './native-drive-consent-http.mjs';
import {postgresDriveConsentState} from './native-drive-consent-state.mjs';

export async function exerciseNativeDriveConsent(q,{origin='https://nextflowss.com',configuredRedirect}={}){
 await q(await readFile(new URL('./native-drive-consent-state.sql',import.meta.url),'utf8'));
 const host=new URL(origin).host, otherHost=host==='nextflowss.com'?'www.nextflowss.com':'nextflowss.com', driveScope='https://www.googleapis.com/auth/drive.file';
 const store=postgresDriveConsentState({query:q},randomBytes(32));
 const target={companyId:'qa-company',credentialRef:'qa-drive',expectedPermissionId:'qa-user',rootFolderId:'qa-root'};
 const operator={actorId:'qa-admin',sessionRef:'a'.repeat(64)};
 const observed=[],pending=[];
 let authorized=true,permissionId='qa-user',scope=driveScope;
 const handler=createNativeDriveConsentHttp({origin,clientId:'fixture-client-id',clientSecret:'fixture-client-secret',store,configuredRedirect,
  authorize:async(req,company)=>{
   if(!authorized||company!==target.companyId)return null;
   const cookie=req.headers.cookie?.split('; ')??[];
   if(cookie.includes('qa-staff=valid'))return operator;
   return cookie.includes('qa-staff=other-session')?{...operator,sessionRef:'b'.repeat(64)}:null;
  },
  lookupTarget:async company=>company===target.companyId?target:null,
  stageCredential:async p=>{pending.push(p);return true;},
  fetcher:async (input,init)=>{
   const url=new URL(input);observed.push([url.hostname,url.pathname,init.method]);
   assert.equal(init.redirect,'error');
   if(url.hostname==='oauth2.googleapis.com'){
    assert.equal(init.method,'POST');assert.equal(url.pathname,'/token');
    assert.equal(init.body.get('redirect_uri'),origin+routes.callback);
    assert.equal(init.body.get('client_secret'),'fixture-client-secret');
    assert.equal(init.body.get('grant_type'),'authorization_code');
    assert.match(init.body.get('code_verifier'),/^[A-Za-z0-9_-]{43}$/);
    assert.equal(init.body.get('code'),'fixture-code');
    return Response.json({token_type:'Bearer',scope,access_token:'fixture-access-token',refresh_token:'fixture-refresh-token'});
   }
   assert.equal(init.method,'GET');assert.equal(init.headers.Authorization,'Bearer fixture-access-token');assert.equal(url.hostname,'www.googleapis.com');
   if(url.pathname.endsWith('/about'))return Response.json({user:{permissionId},storageQuota:{limit:'1000000',usage:'3'}});
   if(url.pathname.endsWith('/permissions'))return Response.json({permissions:[{id:'qa-user',type:'user',role:'owner'}]});
   return Response.json({id:'qa-root',mimeType:'application/vnd.google-apps.folder',trashed:false,appProperties:{nextos_company_id:'qa-company'}});
  }});
 async function call(url,{method='GET',cookie='',body,host:requestHost=host,tls=true,ref=origin}={}){
  const request=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);
  Object.assign(request,{url,method,socket:{encrypted:tls},headers:{origin:ref,host:requestHost,cookie,...(body?{'content-type':'application/json'}:{})}});
  const result={headers:{}};
  await handler(request,{setHeader:(k,v)=>{result.headers[k]=v;},writeHead:(n,h)=>{result.status=n;Object.assign(result.headers,h);},end:(val)=>{result.body=val;}});
  return result;
 }
 async function start(){
  const r=await call(routes.start,{method:'POST',cookie:'qa-staff=valid',body:{companyId:'qa-company'}});
  assert.equal(r.status,200);
  assert.match(r.headers['Set-Cookie'],/HttpOnly; Secure; SameSite=Lax/);
  const link=new URL(JSON.parse(r.body).authorizationUrl);
  assert.equal(link.origin,'https://accounts.google.com');
  assert.equal(link.searchParams.get('redirect_uri'),origin+routes.callback);
  assert.equal(link.searchParams.get('scope'),driveScope);
  assert.equal(link.searchParams.get('code_challenge_method'),'S256');
  const state=link.searchParams.get('state'), browser=r.headers['Set-Cookie'].split(';')[0];
  const path=routes.callback+'?state='+state+'&code=fixture-code';
  return{path,browser,both:'qa-staff=valid; '+browser};
 }
 const panelPage=await call(routes.panel);
 assert.equal(panelPage.status,200);
 assert.match(panelPage.body,/Conectar Drive da empresa/);
 assert.match((await call(routes.panelScript)).body,/\/api\/v1\/staff\/workspaces/);
 assert.doesNotMatch((await call(routes.panelScript)).body,/localStorage|sessionStorage|refreshToken/);
 assert.equal((await call(routes.start,{method:'POST',body:{companyId:'qa-company'}})).status,403);
 assert.equal((await call(routes.start,{method:'POST',cookie:'qa-staff=valid',body:{companyId:'other-company'}})).status,403);
 assert.equal((await call(routes.start,{method:'POST',cookie:'qa-staff=valid',body:{companyId:'qa-company'},ref:'https://other.invalid'})).status,403);
 const f=await start();
 assert.equal((await call(routes.start,{method:'POST',cookie:'qa-staff=valid',body:{companyId:'qa-company'}})).status,409);
 assert.equal((await call(f.path)).status,400);
 assert.equal((await call(f.path,{cookie:f.browser,host:otherHost})).status,403);
 const callback=await call(f.path,{cookie:f.browser});
 assert.equal(callback.status,303);
 assert.equal(callback.headers.Location,routes.confirm);
 assert.equal(callback.headers['Referrer-Policy'],'no-referrer');
 assert.equal((await call(f.path,{cookie:f.browser})).status,400);
 assert.equal(observed.length,0);
 const {rows}=await q('SELECT verifier_cipher,code_cipher FROM nextos_drive_consent.flow');
 assert.ok(rows[0].code_cipher&&rows[0].verifier_cipher);
 assert.doesNotMatch(JSON.stringify(rows),/fixture-code/);
 assert.equal((await call(routes.confirm,{method:'POST',cookie:f.browser})).status,403);
 assert.equal((await call(routes.confirm,{method:'POST',cookie:'qa-staff=other-session; '+f.browser})).status,403);
 assert.equal((await call(routes.confirm,{method:'POST',cookie:f.both,ref:'https://other.invalid'})).status,403);
 assert.equal((await call(routes.confirm,{cookie:f.browser})).status,200);
 assert.equal(observed.length,0);
 const finished=await call(routes.confirm,{method:'POST',cookie:f.both});
 assert.equal(finished.status,200);
 assert.deepEqual(JSON.parse(finished.body),{status:'authorization_staged',activated:false,uploadVerified:false});
 assert.doesNotMatch(finished.body,/fixture|qa-admin/);
 assert.equal(pending.length,1);
 assert.equal(pending[0].refreshToken,'fixture-refresh-token');
 assert.equal(pending[0].companyId,'qa-company');
 assert.equal((await call(routes.confirm,{method:'POST',cookie:f.both})).status,403);
 assert.equal(observed.filter(x=>x[0]==='oauth2.googleapis.com').length,1);
 const newer=await start();
 assert.equal((await call(newer.path,{cookie:newer.browser})).status,303);
 authorized=false;
 assert.equal((await call(routes.confirm,{method:'POST',cookie:newer.both})).status,403);
 authorized=true;
 permissionId='other';
 assert.equal((await call(routes.confirm,{method:'POST',cookie:newer.both})).status,502);
 assert.equal(pending.length,1);
 permissionId='qa-user';
 const broader=await start();
 await call(broader.path,{cookie:broader.browser});
 scope=driveScope+' https://www.googleapis.com/auth/drive';
 assert.equal((await call(routes.confirm,{method:'POST',cookie:broader.both})).status,502);
 assert.equal(pending.length,1);
 const expired=await start();
 await q("UPDATE nextos_drive_consent.flow SET expires_at=clock_timestamp()-interval '1 second'");
 assert.equal((await call(expired.path,{cookie:expired.browser})).status,400);
}
