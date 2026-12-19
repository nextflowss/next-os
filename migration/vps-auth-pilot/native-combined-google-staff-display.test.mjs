import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer,request} from 'node:https';
import {PGlite} from '@electric-sql/pglite';
import {createPrivateHandler,parsePrivateSettings,privateRoles} from './native-private-runtime.mjs';
import {staffDisplaySchemaSql} from './native-private-staff-display.mjs';
import {openPrivateStaffDisplayFunction,displayFunctionAclSql,displayFunctionCatalogSql} from './native-private-staff-display-function.mjs';

const host='www.nextflowss.com',origin='https://'+host,issuer='https://accounts.google.com';
const database='nextos_migration_display_combined_qa',company='tenant-a';
const grantId='00000000-0000-4000-8000-000000000001';
const digest=x=>createHash('sha256').update(x).digest('hex');
const compact=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
const asset={html:'<!doctype html><html data-staff-login-policy="native-v1"><body></body></html>',
 js:'void "google-only";',css:'body{}'};

test('combined Google HTTPS preserves issuer routes and auth records before and after an opted-in audited display edit',async t=>{
 const engine=new PGlite();
 const servers=[];
 const dir=await mkdtemp(join(tmpdir(),'nextos-display-combined-'));
 const fetchBefore=globalThis.fetch;
 t.after(async()=>{globalThis.fetch=fetchBefore;await Promise.all(servers.map(s=>new Promise(resolve=>s.close(resolve))));await engine.close();await rm(dir,{recursive:true,force:true});});
 const keyPath=join(dir,'key.pem'),certPath=join(dir,'cert.pem');
 const openssl=spawnSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-batch','-subj','/CN='+host,
  '-addext','subjectAltName=DNS:'+host,'-keyout',keyPath,'-out',certPath],{stdio:'ignore'});
 assert.equal(openssl.status,0,'test-only certificate creation failed');
 const key=await readFile(keyPath),cert=await readFile(certPath);
 const sql=async(query,args)=>{
  const r=await engine.query(query,args);
  return {...r,rowCount:r.affectedRows??r.rows.length};
 };
 const apply=async name=>engine.exec(await readFile(new URL('./'+name+'.sql',import.meta.url),'utf8'));
 for(const step of ['schema','staff-federated-schema','native-social-schema'])await apply(step);
 await engine.exec('CREATE SCHEMA nextos_native;');
 for(const step of ['native-operational-schema','native-staff-display-schema'])await apply(step);
 await sql("INSERT INTO nextos_native.operational_company VALUES($1,$2::jsonb,true,false)",
  [company,JSON.stringify({id:company,status:'ativa',arquivado:false,plano:'start',is_plataforma:true})]);
 for(const [id,pos,role,modules,enabled] of [
  ['principal','admin','admin',['usuarios'],true],['staff','producao','operations',['tarefas'],true],['held','producao','operations',['tarefas'],false]
 ]){
  const email=id+'@example.invalid',profileId=id+'-profile';
  await sql('INSERT INTO nextos_auth.identity(id,email,enabled) VALUES($1,$2,$3)',[id,email,enabled]);
  await sql('INSERT INTO nextos_auth.membership VALUES($1,$2,$3,$4)',[id,company,role,enabled]);
  await sql(`INSERT INTO nextos_auth.federated_identity VALUES('google',$1,$2,$3,$4)`,[issuer,id+'-subject',id,enabled]);
  await sql('INSERT INTO nextos_native.operational_profile VALUES($1,$2,$3,$4::jsonb)',[
   company,id,profileId,JSON.stringify({id:profileId,empresa_id:company,user_id:id,status:'ativo',arquivado:false,nome:id,
    papel:pos,email_normalizado:email,modulos_habilitados:modules,categorias_responsabilidade:[]})]);
 }
 const boundary=await readFile(new URL('./native-staff-display-function-capability.sql',import.meta.url),'utf8');
 // PGlite has a fixed database name. The exact unmodified schema/ACL SQL is
 // separately exercised in disposable PG16 with the real eligibility rule.
 await engine.exec(boundary.replace(/DO \$guard\$[\s\S]+?\$guard\$;/,''));
 const trace=[];
 const authSnapshots=async()=>{
  const tables=['nextos_auth.identity','nextos_auth.membership','nextos_auth.federated_identity','nextos_auth.session','nextos_native.operational_profile'];
  return Promise.all(tables.map(table=>sql('SELECT to_jsonb(t)::text AS value FROM '+table+' t ORDER BY 1').then(x=>x.rows)));
 };
 const settings={database,port:18443,platformPrincipal:true,googleOnly:true,publicPrincipalRenewal:true};
 assert.equal(parsePrivateSettings(settings).staffDisplayNameEdit,undefined);
 assert.equal(parsePrivateSettings({...settings,staffDisplayNameEdit:true}).staffDisplayNameEdit,true);
 const mkPool=name=>({query:async(q,p)=>{
  if(name==='operational'&&q==='SELECT current_database() AS database')return {rows:[{database}]};
  if(name==='audit'){assert.match(q,/INSERT INTO nextos_privacy.auth_event/);return {rowCount:1};}
  if(name==='social_federation')trace.push('federation');
  return sql(q,p);
 },async connect(){return {query:sql,release(){}};}});
 const pools=Object.fromEntries(Object.keys(privateRoles).map(k=>[k,mkPool(k)]));
 const config={origin,pools,assets:{nativeLoginAssets:asset},googleOnly:true,
  keys:Object.fromEntries(['audit','limiter','identifier','portal','crm','operational'].map((k,i)=>[k,Buffer.alloc(32,i+1)])),
  google:{clientId:'fixture.apps.googleusercontent.com',clientSecret:'fixture-only'},
  platformPrincipal:{grantId,renewalOnly:true,issuerPool:{query:async(q,p)=>{
   assert.equal(p[0],grantId);assert.equal(p[1],issuer);
   if(q.startsWith('SELECT nextos_platform.is_renewal_google_principal(')){trace.push('reservation');return {rows:[{reserved:p[2]==='principal-subject'}]};}
   assert.match(q,/^SELECT nextos_platform\.issue_renewal_google_principal_session\(/);
   trace.push('renewal');assert.equal(p[2],'principal-subject');
   // Isolated issuer capability fixture; SQL issuer itself is unchanged and tested separately on PG16.
   const r=await sql("INSERT INTO nextos_auth.session SELECT $1,id,credential_version,$2 FROM nextos_auth.identity WHERE id='principal' AND enabled RETURNING 1",[p[3],p[4]]);
   return {rows:[{granted:r.rows.length===1}]};
  }}}};
 let projectionUnavailable=false;
 class DisplayPool{
  on(){}
  async end(){}
  async query(q,p){
   if(q===displayFunctionAclSql)return {rows:[{permitted:true}]};
   if(q===displayFunctionCatalogSql){
    await engine.exec('SET ROLE nextos_app_staff_display_cap');
    try{return await sql(q,p);}finally{await engine.exec('RESET ROLE');}
   }
   assert.ok(q===staffDisplaySchemaSql||q.includes('nextos_staff_display_api.read_names'));
   if(projectionUnavailable&&q.includes('nextos_staff_display_api.read_names'))throw Error('fixture outage');
   return sql(q,p);
  }
  async connect(){return {query:sql,release(){}};}
 }
 const staffDisplayFunctionPool=await openPrivateStaffDisplayFunction({Pool:DisplayPool,database,password:'f'.repeat(64)});
 async function tls(serve){
  const server=createServer({key,cert},serve);
  servers.push(server);
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  return (path,{method='GET',body,cookie,requestOrigin=origin}={})=>new Promise((resolve,reject)=>{
   const data=body===undefined?null:Buffer.from(JSON.stringify(body));
   const req=request({hostname:'127.0.0.1',servername:host,port:server.address().port,ca:cert,method,path,agent:false,timeout:5000,
    headers:{Host:host,Origin:requestOrigin,...(cookie?{Cookie:cookie}:{}),...(data?{'Content-Type':'application/json','Content-Length':data.length}:{})}},res=>{
    const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text:Buffer.concat(chunks).toString()}));
   });
   req.on('error',reject);req.on('timeout',()=>req.destroy(Error('fixture HTTPS timeout')));req.end(data);
  });
 }
 const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const jwk={...publicKey.export({format:'jwk'}),alg:'RS256',use:'sig',kid:'fixture'};
 let googlePromise;
 globalThis.fetch=async(url,options)=>{
  assert.ok(googlePromise,'unexpected upstream network');
  assert.equal(options.redirect,'error');
  if(url==='https://www.googleapis.com/oauth2/v3/certs')return Response.json({keys:[jwk]});
  assert.equal(url,'https://oauth2.googleapis.com/token');
  assert.equal(options.body.get('redirect_uri'),origin+'/auth/callback/google');
  assert.equal(createHash('sha256').update(options.body.get('code_verifier')).digest('base64url'),googlePromise.challenge);
  return Response.json({id_token:googlePromise.token});
 };
 const closed=await createPrivateHandler(config),opened=await createPrivateHandler({...config,staffDisplayFunctionPool});
 const closedRead=await tls(closed),openedRead=await tls(opened);
 async function enter(client,subject){
  const start=await client('/auth/start/google',{method:'POST'});
  assert.equal(start.status,200);
  const url=new URL(JSON.parse(start.text).authorizeUrl);
  assert.equal(url.origin,issuer);assert.equal(url.searchParams.get('prompt'),'select_account');
  assert.equal(url.searchParams.get('redirect_uri'),origin+'/auth/callback/google');
  const authCookie=start.headers['set-cookie'][0].split(';')[0];
  assert.match(authCookie,/^__Host-nextos_oauth=/);
  const now=Math.floor(Date.now()/1000);
  const info=compact({alg:'RS256',kid:jwk.kid})+'.'+compact({iss:issuer,aud:config.google.clientId,sub:subject,
   nonce:url.searchParams.get('nonce'),iat:now,exp:now+300});
  googlePromise={challenge:url.searchParams.get('code_challenge'),token:info+'.'+sign('RSA-SHA256',Buffer.from(info),privateKey).toString('base64url')};
  const callback='/auth/callback/google?code=fixture-code&state='+encodeURIComponent(url.searchParams.get('state'));
  const done=await client(callback,{cookie:authCookie});
  googlePromise=null;
  assert.equal(done.status,200,done.text);assert.match(done.text,/location\.replace\('\/os\/'\)/);
  const set=done.headers['set-cookie'].find(x=>x.startsWith('__Host-nextos_staff='));
  assert.match(set,/Path=\/; Secure; HttpOnly; SameSite=Strict/);
  const [cookie,rest]=[set.split(';')[0],set.match(/Max-Age=(\d+)/)[1]];
  assert.equal((await client(callback,{cookie:authCookie})).status,401);
  return {cookie,ttl:rest};
 }
 for(const client of [closedRead,openedRead]){
  assert.deepEqual(JSON.parse((await client('/auth/providers')).text),{providers:['google']});
  for(const path of ['/auth/platform/verify','/auth/platform/start/google','/auth/first-access/google','/auth/start/microsoft','/auth/start/apple'])
   assert.equal((await client(path,{method:path.endsWith('verify')?'GET':'POST'})).status,404);
  assert.equal((await client('/health/ready')).status,503);
 }
 const oldPrincipal=await enter(closedRead,'principal-subject'),oldStaff=await enter(closedRead,'staff-subject');
 assert.deepEqual(trace,['reservation','renewal','reservation','federation']);
 assert.equal(oldPrincipal.ttl,'7200');assert.equal(oldStaff.ttl,'28800');
 async function confirmedIdentities(principal,staff){
  const hashes=[principal,staff].map(x=>digest(x.cookie.split('=')[1]));
  const {rows}=await sql('SELECT identity_id FROM nextos_auth.session WHERE token_hash=ANY($1::text[]) ORDER BY identity_id',[hashes]);
  assert.deepEqual(rows,[{identity_id:'principal'},{identity_id:'staff'}]);
 }
 await confirmedIdentities(oldPrincipal,oldStaff);
 const write={operation:'set_access_display_name',empresaId:company,profileId:'staff-profile',displayName:'Equipe Atualizada',expectedRevision:0};
 const edit=(client,cookie,body=write,requestOrigin=origin)=>client('/api/v1/native/authorized-data',{method:'POST',body,cookie,requestOrigin});
 const baseSnapshot=await authSnapshots();
 assert.equal((await edit(closedRead,oldPrincipal.cookie)).status,503);
 assert.equal((await edit(openedRead,oldStaff.cookie)).status,403);
 assert.equal((await edit(openedRead,oldPrincipal.cookie,{...write,profileId:'held-profile'})).status,409);
 assert.equal((await edit(openedRead,oldPrincipal.cookie,write,'https://untrusted.invalid')).status,403);
 await sql("UPDATE nextos_native.operational_company SET read_ready=false WHERE company_id=$1",[company]);
 assert.equal((await edit(openedRead,oldPrincipal.cookie)).status,403);
 await sql("UPDATE nextos_native.operational_company SET read_ready=true WHERE company_id=$1",[company]);
 const done=await edit(openedRead,oldPrincipal.cookie);
 assert.equal(done.status,200,done.text);
 assert.equal(JSON.parse(done.text).displayNameRevision,1);
 assert.equal((await edit(openedRead,oldPrincipal.cookie)).status,409);
 await sql('REVOKE INSERT(actor_ref) ON nextos_native.staff_display_event FROM nextos_staff_display_definer');
 assert.equal((await edit(openedRead,oldPrincipal.cookie,{...write,expectedRevision:1})).status,503);
 await sql('GRANT INSERT(actor_ref) ON nextos_native.staff_display_event TO nextos_staff_display_definer');
 assert.deepEqual(await authSnapshots(),baseSnapshot);
 const names=await edit(openedRead,oldPrincipal.cookie,{operation:'list_access_profiles',empresaId:company});
 assert.equal(names.status,200);
 assert.equal(JSON.parse(names.text).profiles.find(p=>p.id==='staff-profile').nome,'Equipe Atualizada');
 projectionUnavailable=true;
 const fallback=await edit(openedRead,oldPrincipal.cookie,{operation:'list_access_profiles',empresaId:company});
 const seeded=JSON.parse(fallback.text).profiles.find(p=>p.id==='staff-profile');
 assert.equal(seeded.nome,'staff');assert.equal(Object.hasOwn(seeded,'displayNameRevision'),false);
 projectionUnavailable=false;
 const reset=await edit(closedRead,oldPrincipal.cookie,{operation:'list_access_profiles',empresaId:company});
 assert.equal(JSON.parse(reset.text).profiles.find(p=>p.id==='staff-profile').nome,'staff');
 const audit=await sql('SELECT count(*)::int AS n FROM nextos_native.staff_display_event WHERE company_id=$1',[company]);
 assert.equal(audit.rows[0].n,1);
 const afterPrincipal=await enter(openedRead,'principal-subject'),afterStaff=await enter(openedRead,'staff-subject');
 assert.equal(afterPrincipal.ttl,oldPrincipal.ttl);assert.equal(afterStaff.ttl,oldStaff.ttl);
 await confirmedIdentities(afterPrincipal,afterStaff);
 assert.deepEqual(trace,['reservation','renewal','reservation','federation','reservation','renewal','reservation','federation']);
});
