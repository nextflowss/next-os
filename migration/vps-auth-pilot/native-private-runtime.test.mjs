import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {Readable} from 'node:stream';
import {privateRoles,privateCredentialModeAllowed,parsePrivateSettings,privateDbConfig,parsePrivateKeys,parsePrivateGoogle,privateTransaction,verifyPrivateRole,openPrivatePools,openPrivateGooglePrincipal,createPrivateHandler} from './native-private-runtime.mjs';
const secret=()=>randomBytes(32).toString('hex');
test('private service accepts only explicit local target and port; no arbitrary DB URI',()=>{
 assert.deepEqual(parsePrivateSettings({database:'nextos_migration_p0_20261216',port:18443}),{database:'nextos_migration_p0_20261216',port:18443,firstAccess:false,portalPdfs:false});
 for(const settings of [{database:'postgres',port:18443},{database:'nextos',port:443},{database:'nextos',port:18443,host:'0.0.0.0'},{database:'nextos',port:18443,firstAccess:'yes'}])assert.throws(()=>parsePrivateSettings(settings));
 const pass=secret(),conf=privateDbConfig('nextos','operational',pass);
 assert.equal(conf.host,'/run/nextos/postgres');
 assert.equal(conf.user,'nextos_app_operational');
 assert.equal(conf.password,pass);
 assert.throws(()=>privateDbConfig('nextos','owner',pass));
 assert.throws(()=>privateDbConfig('postgres','auth',pass));
});
test('PDF storage is opt-in and restricted to a migration database',()=>{
 assert.equal(parsePrivateSettings({database:'nextos_migration_pdfqa',port:18443,portalPdfs:true}).portalPdfs,true);
 assert.throws(()=>parsePrivateSettings({database:'nextos',port:18443,portalPdfs:true}));
 assert.throws(()=>parsePrivateSettings({database:'nextos_migration_pdfqa',port:18443,portalPdfs:'true'}));
});
test('credential keys independent; provider configuration does not accept arbitrary URLs',()=>{
 const keys=Object.fromEntries(['audit','limiter','identifier','portal','crm','operational'].map(k=>[k,secret()]));
 assert.equal(parsePrivateKeys(keys).audit.length,32);
 assert.throws(()=>parsePrivateKeys({...keys,portal:keys.audit}));
 assert.throws(()=>parsePrivateGoogle({clientId:'test.apps.googleusercontent.com',clientSecret:'x',url:'https://elsewhere.invalid'}));
 assert.deepEqual(parsePrivateGoogle({clientId:'test.apps.googleusercontent.com',clientSecret:'test-secret'}),{clientId:'test.apps.googleusercontent.com',clientSecret:'test-secret'});
});
const validRow={role:privateRoles.operational,database:'nextos',direct_login:true,rolcanlogin:true,independent:true,nonowner:true,no_ddl:true,no_activation:true,rolsuper:false,rolcreaterole:false,rolcreatedb:false,rolreplication:false,rolbypassrls:false,rolinherit:false,password_read:false};
test('role must connect directly, without owner, elevated or activation grants',async()=>{
 const mock=row=>({query:async sql=>({rows:[sql.endsWith(' AS permitted')?{permitted:true}:row]})});
 await verifyPrivateRole(mock(validRow),'operational','nextos');
 for(const bad of [{direct_login:false},{nonowner:false},{rolsuper:true},{independent:false},{password_read:true},{no_activation:false},{no_ddl:false},{role:'postgres'},{database:'other'}])await assert.rejects(verifyPrivateRole(mock({...validRow,...bad}),'operational','nextos'),/ROLE_INVALID/);
 const passwords=Object.fromEntries(Object.keys(privateRoles).map(k=>[k,'a'.repeat(64)]));
 await assert.rejects(openPrivatePools({Pool:class{},database:'nextos',passwords}),/CONFIG_INVALID/);
});
test('private transactions commit or rollback, and discard a broken connection',async()=>{
 const queries=[],released=[];
 let failRollback=false;
 const client={async query(sql){queries.push(sql);if(sql==='ROLLBACK'&&failRollback)throw Error('broken');},release(destroy){released.push(destroy);}};
 const run=privateTransaction({connect:async()=>client});
 assert.equal(await run(async c=>{await c.query('select 1');return 7;}),7);
 await assert.rejects(run(async()=>{throw Error('operation');}),/operation/);
 failRollback=true;await assert.rejects(run(async()=>{throw Error('operation');}),/operation/);
 assert.deepEqual(queries,['BEGIN','select 1','COMMIT','BEGIN','ROLLBACK','BEGIN','ROLLBACK']);
 assert.deepEqual(released,[false,false,true]);
});

test('only a trusted canonical systemd credential directory permits its 0440 ACL mask',async()=>{
 const dir='/run/credentials/nextos-private.service';
 const uid=1234;
 const file={isFile:()=>true,uid:0,gid:0,mode:0o100440};
 const dirStat={isDirectory:()=>true,uid:0,mode:0o40755};
 const checked=[];
 const inspect=async path=>{checked.push(path);return path===dir?{...dirStat,mode:0o40550}:dirStat;};
 assert.equal(await privateCredentialModeAllowed(dir,file,uid,inspect),true);
 assert.deepEqual(checked,['/','/run','/run/credentials',dir]);
 checked.length=0;
 for(const [path,attrs,user] of [
  ['/tmp/private',{},uid],[dir+'/../nextos-private.service',{},uid],[dir+'/',{},uid],
  [dir,{},0],[dir,{uid},uid],[dir,{gid:uid},uid],[dir,{mode:0o100444},uid],
  [dir,{mode:0o100640},uid],[dir,{mode:0o104440},uid],[dir,{isFile:()=>false},uid]
 ])assert.equal(await privateCredentialModeAllowed(path,{...file,...attrs},user,inspect),false);
 assert.deepEqual(checked,[]);
 for(const unsafe of [{mode:0o40775},{mode:0o40757},{uid},{isDirectory:()=>false}]){
  assert.equal(await privateCredentialModeAllowed(dir,file,uid,async path=>path==='/run/credentials'?{...dirStat,...unsafe}:dirStat),false);
 }
 assert.equal(await privateCredentialModeAllowed('/tmp/private',{...file,mode:0o100400},uid,inspect),true);
 assert.equal(await privateCredentialModeAllowed('/tmp/private',{...file,uid,mode:0o100600},uid,inspect),true);
 assert.equal(await privateCredentialModeAllowed('/tmp/private',{...file,uid:uid+1,mode:0o100600},uid,inspect),false);
});


test('principal runtime reuses no secret, pool or ordinary database; only its own two capabilities',async()=>{
 const database='nextos_migration_authqa';
 const {platformPrincipal}=parsePrivateSettings({database,port:18443,platformPrincipal:true});
 assert.equal(platformPrincipal,true);
 assert.throws(()=>parsePrivateSettings({database:'nextos',port:18443,platformPrincipal:true}));
 assert.throws(()=>parsePrivateSettings({database,port:18443,platformPrincipal:'true'}));
 const opts={database,password:secret(),grantId:'00000000-0000-4000-8000-000000000001'};
 const calls=[];
 let ended=0;
 class Pool {
  constructor(config){assert.equal(config.host,'/run/nextos/postgres');assert.equal(config.user,'nextos_app_google_principal');}
  on(){}
  async query(sql,args){calls.push([sql,args]);return args?{rows:[{permitted:true}]}:{rows:[{...validRow,role:'nextos_app_google_principal',database}]};}
  async end(){ended++;}
 }
 const cap=await openPrivateGooglePrincipal({...opts,Pool});
 assert.equal(cap.grantId,opts.grantId);
 assert.equal(calls[1][1].length,3);
 assert.equal(calls[1][1][2],null);
 const privateCap=await openPrivateGooglePrincipal({...opts,Pool,privateActivation:true});
 assert.equal(calls[3][1][2],'nextos_platform.is_principal_digest_nomination_armed(uuid,uuid)');
 assert.match(calls[1][0],/has_any_column_privilege/);
 assert.match(calls[1][0],/NOT IN \(to_regprocedure/);
 await assert.rejects(openPrivateGooglePrincipal({...opts,Pool,excluded:[opts.password]}),/CONFIG_INVALID/);
 class Excessive extends Pool {
  async query(sql,args){return args?{rows:[{permitted:false}]}:super.query(sql,args);}
 }
 await assert.rejects(openPrivateGooglePrincipal({...opts,Pool:Excessive}),/ROLE_INVALID/);
 assert.equal(ended,1);
 await cap.issuerPool.end();
 await privateCap.issuerPool.end();
});

test('Drive consent is explicitly opt-in in migration without sales and rejects reused runtime pools',async()=>{
 const database='nextos_migration_driveqa',port=18443;
 assert.equal(parsePrivateSettings({database,port}).driveConsent,undefined);
 assert.equal(parsePrivateSettings({database,port,driveConsent:false}).driveConsent,undefined);
 assert.equal(parsePrivateSettings({database,port,driveConsent:true}).driveConsent,true);
 assert.throws(()=>parsePrivateSettings({database:'nextos',port,driveConsent:true}));
 assert.throws(()=>parsePrivateSettings({database,port,driveConsent:'true'}));
 assert.throws(()=>parsePrivateSettings({database:'nextos_migration_sales_qa1',port,driveConsent:true,salesSandbox:true}));
 const primary={},other={};
 await assert.rejects(createPrivateHandler({pools:{operational:primary},
  driveConsent:{statePool:primary,vaultPool:other}}),/dedicated private pools/);
 await assert.rejects(createPrivateHandler({pools:{operational:primary},
  driveConsent:{statePool:other,vaultPool:other}}),/dedicated private pools/);
});

test('private startup retains readiness gate and routes Drive only with dedicated capabilities',async()=>{
 const noQuery=async()=>{throw Error('anonymous callback must not query the database');};
 const pool=()=>({query:noQuery});
 const pools=Object.fromEntries(Object.keys(privateRoles).map(key=>[key,pool()]));
 const keys=Object.fromEntries(['audit','limiter','identifier','portal','crm','operational'].map(k=>[k,randomBytes(32)]));
 const origin='https://nextflowss.com';
 const configuration={origin,pools,keys,google:{clientId:'staff.apps.googleusercontent.com',clientSecret:'staff-fixture'}};
 const configured={statePool:pool(),vaultPool:pool(),key:randomBytes(32),vaultKey:randomBytes(32),
  clientId:'drive.apps.googleusercontent.com',clientSecret:'drive-fixture',
  fetcher:async()=>{throw Error('local test may not call provider');}};
 const closed=await createPrivateHandler(configuration), opened=await createPrivateHandler({...configuration,driveConsent:configured});
 async function get(handler,url){
  let status;
  const res={headersSent:false,writeHead(value){status=value;this.headersSent=true;},end(){}};
  await handler({method:'GET',headers:{host:'nextflowss.com'},socket:{encrypted:true},url},res);
  return status;
 }
 assert.equal(await get(closed,'/oauth/google/callback'),404);
 assert.equal(await get(opened,'/oauth/google/callback'),400);
 assert.equal(await get(closed,'/health/ready'),503);
 assert.equal(await get(opened,'/health/ready'),503);
});

test('Google-only is explicit, requires Google and native UI, and denies password before limiter/body/SQL',async()=>{
 const noDb=async()=>assert.fail('blocked requests must not query the database');
 const pools=Object.fromEntries(Object.keys(privateRoles).map(key=>[key,{query:noDb}]));
 const keys=Object.fromEntries(['audit','limiter','identifier','portal','crm','operational'].map(key=>[key,randomBytes(32)]));
 const origin='https://nextflowss.com',host='nextflowss.com';
 const google={clientId:'staff.apps.googleusercontent.com',clientSecret:'fixture-only'};
 const nativeLoginAssets={html:'<!doctype html><html data-staff-login-policy="native-v1"><body></body></html>',
   js:"const mode=document.documentElement.dataset.staffLoginPolicy==='google-only';",css:'body{}'};
 const configuration={origin,pools,keys,google,assets:{nativeLoginAssets}};
 const settings={database:'nextos',port:18443};
 assert.equal(parsePrivateSettings({...settings,googleOnly:true}).googleOnly,true);
 assert.equal(parsePrivateSettings(settings).googleOnly,undefined);
 assert.throws(()=>parsePrivateSettings({...settings,googleOnly:'true'}));
 await assert.rejects(createPrivateHandler({...configuration,google:undefined,googleOnly:true}),/Google OAuth and the native login/);
 await assert.rejects(createPrivateHandler({...configuration,assets:undefined,googleOnly:true}),/Google OAuth and the native login/);
 const enabled=await createPrivateHandler({...configuration,googleOnly:true});
 const standard=await createPrivateHandler(configuration);
 const call=async(handler,url,method='GET',headers={host,origin})=>{
  const out={};await handler({method,url,headers,socket:{encrypted:true},resume(){},
   iterator(){assert.fail('blocked password body was read');}},
   {writeHead(status,h){out.status=status;out.headers=h;this.headersSent=true;},end(body){out.body=body?.toString();}});
  return out;
 };
 const passwordHeaders={host,origin,'content-type':'application/json'};
 for(const url of ['/pilot/staff/login','/pilot/staff/login?anything']){
  const blocked=await call(enabled,url,'POST',passwordHeaders);
  assert.equal(blocked.status,404);assert.equal(blocked.headers['Set-Cookie'],undefined);
 }
 for(const url of ['/entrar/sessao.js','/entrar/estilo.css'])assert.equal((await call(enabled,url)).status,404);
 assert.equal((await call(standard,'/pilot/staff/login','POST')).status,415);
 assert.match((await call(enabled,'/entrar')).body,/data-staff-login-policy="google-only"/);
 assert.match((await call(standard,'/entrar')).body,/data-staff-login-policy="native-v1"/);
 assert.deepEqual(JSON.parse((await call(enabled,'/auth/providers')).body),{providers:['google']});
 assert.equal((await call(enabled,'/auth/start/apple','POST')).status,404);
 assert.equal((await call(enabled,'/pilot/staff/access?company=fixture')).status,403);
 assert.equal((await call(enabled,'/pilot/staff/logout','POST')).status,200);
 assert.equal((await call(enabled,'/health/ready')).status,503);
});

test('commercial preview is opt-in, migration-only and exclusive of Stripe sandbox',()=>{
 const settings={database:'nextos_migration_p0_20261216',port:18443};
 assert.equal(parsePrivateSettings(settings).salesPreview,undefined);
 assert.equal(parsePrivateSettings({...settings,salesPreview:true}).salesPreview,true);
 assert.throws(()=>parsePrivateSettings({...settings,database:'nextos',salesPreview:true}));
 assert.throws(()=>parsePrivateSettings({...settings,database:'nextos_migration_sales_test',salesPreview:true,salesSandbox:true}));
});

test('private runtime exposes the native preview without billing, database reads or readiness changes',async()=>{
 const noQuery=async()=>assert.fail('public preview must not consult the database');
 const pools=Object.fromEntries(Object.keys(privateRoles).map(k=>[k,{query:noQuery}]));
 const keys=Object.fromEntries(['audit','limiter','identifier','portal','crm','operational'].map(k=>[k,randomBytes(32)]));
 const salesPreview=new Map(Object.entries({'/index.html':'<html><head></head><body>Next OS</body></html>',
  '/next-os/termos.html':'terms','/next-os/privacidade.html':'privacy',
  '/nextos-sales/assets/sales.js':'void 0','/nextos-sales/assets/sales.css':'body {}'}).map(([path,body])=>[path,Buffer.from(body)]));
 const config={origin:'https://nextflowss.com',pools,keys,google:{clientId:'staff.apps.googleusercontent.com',clientSecret:'fixture-only'}};
 const closed=await createPrivateHandler(config), preview=await createPrivateHandler({...config,salesPreview});
 async function call(handler,url,method='GET'){
  const result={};
  await handler({method,url,headers:{host:'nextflowss.com'},socket:{encrypted:true}},{
   writeHead(status){result.status=status;this.headersSent=true;},end(body){result.body=body?.toString();}
  });
  return result;
 }
 assert.equal((await call(closed,'/next-os')).status,404);
 assert.match((await call(preview,'/next-os')).body,/name="nextos-sales-preview"/);
 assert.equal((await call(preview,'/next-os')).status,200);
 assert.equal((await call(preview,'/health/ready')).status,503);
 assert.equal((await call(preview,'/next-os/ativar')).status,404);
 assert.equal((await call(preview,'/api/v1/public/checkout/start','POST')).status,404);
 assert.equal((await call(preview,'/api/v1/webhooks/stripe','POST')).status,404);
});

test('unified private runtime forwards reviewed platform capabilities only over direct TLS',async()=>{
 const noQuery=async()=>assert.fail('this gate must not consult the database');
 const pools=Object.fromEntries(Object.keys(privateRoles).map(k=>[k,{query:noQuery}]));
 const keys=Object.fromEntries(['audit','limiter','identifier','portal','crm','operational'].map(k=>[k,randomBytes(32)]));
 const issuerPool={query:noQuery}, grantId='00000000-0000-4000-8000-000000000001';
 const nativeLoginAssets={html:'<!doctype html><html data-staff-login-policy="native-v1"><body></body></html>',
   js:"const mode=document.documentElement.dataset.staffLoginPolicy==='google-only';",css:'body{}'};
 const config={origin:'https://nextflowss.com',pools,keys,googleOnly:true,assets:{nativeLoginAssets},
  platformPrincipal:{issuerPool,grantId},google:{clientId:'staff.apps.googleusercontent.com',clientSecret:'fixture-only'}};
 let resolved=0,armedChecks=0;
 const privatePlatform={resolveReviewedBrowser(){++resolved;return 'b'.repeat(43);},
  hasArmedApproval(){++armedChecks;return false;}};
 await assert.rejects(createPrivateHandler({...config,platformPrincipal:undefined,privatePlatform}),/CONFIG_INVALID/);
 await assert.rejects(createPrivateHandler({...config,googleOnly:false,privatePlatform}),/CONFIG_INVALID/);
 const handler=await createPrivateHandler({...config,privatePlatform});
 async function call(url,method='GET',more={}){
  const result={};
  await handler({method,url,headers:{host:'nextflowss.com',origin:'https://nextflowss.com',...more},
   socket:{encrypted:true,remoteAddress:'127.0.0.1'},resume(){}},{writeHead(status){result.status=status;this.headersSent=true;},
   end(body){result.body=body?.toString();}});
  return result;
 }
 assert.equal((await call('/auth/providers')).body,'{"providers":["google"]}');
 assert.equal((await call('/auth/platform/verify','GET',{'x-forwarded-for':'127.0.0.1'})).status,404);
 assert.equal(resolved,0);
 assert.equal((await call('/auth/platform/verify')).status,200);
 assert.equal(resolved,1);
 const unavailable=await call('/auth/platform/start/google','POST');
 assert.ok([403,404].includes(unavailable.status));
 assert.equal(armedChecks,1);
});

test('public renewal is isolated from private activation and enrollment, and exposes only recurring Google entry',async()=>{
 const database='nextos_migration_renewal_qa',port=18443;
 const settings={database,port,platformPrincipal:true,googleOnly:true,publicPrincipalRenewal:true};
 assert.equal(parsePrivateSettings(settings).publicPrincipalRenewal,true);
 for(const extra of [{googleOnly:false},{platformPrincipal:false},{privatePlatformActivation:true},
   {firstAccess:true},{salesSandbox:true},{salesPreview:true},{publicPrincipalRenewal:'true'}])
  assert.throws(()=>parsePrivateSettings({...settings,...extra}),/CONFIG_INVALID/);
 const noQuery=async()=>assert.fail('disabled routes must not consult the database');
 const pools=Object.fromEntries(Object.keys(privateRoles).map(k=>[k,{query:noQuery}]));
 const keys=Object.fromEntries(['audit','limiter','identifier','portal','crm','operational'].map(k=>[k,randomBytes(32)]));
 const grantId='00000000-0000-4000-8000-000000000001', calls=[];
 class RenewalPool {
  constructor(config){assert.equal(config.user,'nextos_app_google_renewal');assert.equal(config.host,'/run/nextos/postgres');}
  on(){}
  async query(sql,args){
   calls.push([sql,args]);
   return args?{rows:[{permitted:true}]}:{rows:[{...validRow,role:'nextos_app_google_renewal',database}]};
  }
  async end(){}
 }
 const capability=await openPrivateGooglePrincipal({Pool:RenewalPool,database,grantId,password:secret(),renewalOnly:true});
 assert.equal(capability.renewalOnly,true);
 assert.deepEqual(calls[1][1],[
  'nextos_platform.issue_renewal_google_principal_session(uuid,text,text,text,timestamptz)',
  'nextos_platform.is_renewal_google_principal(uuid,text,text)',null
 ]);
 const nativeLoginAssets={html:'<!doctype html><html data-staff-login-policy="native-v1"><body></body></html>',
  js:"const mode=document.documentElement.dataset.staffLoginPolicy==='google-only';",css:'body{}'};
 const config={origin:'https://www.nextflowss.com',pools,keys,googleOnly:true,assets:{nativeLoginAssets},
  platformPrincipal:{issuerPool:{query:noQuery},grantId,renewalOnly:true},
  google:{clientId:'staff.apps.googleusercontent.com',clientSecret:'fixture-only'}};
 await assert.rejects(createPrivateHandler({...config,origin:'https://nextflowss.com'}),/CONFIG_INVALID/);
 await assert.rejects(createPrivateHandler({...config,firstAccess:true}),/CONFIG_INVALID/);
 const handler=await createPrivateHandler(config);
 async function call(url,method='GET',origin=config.origin){
  const result={};
  await handler({method,url,headers:{host:'www.nextflowss.com',origin},
   socket:{encrypted:true,remoteAddress:'127.0.0.1'},resume(){}},{
   writeHead(status){result.status=status;this.headersSent=true;},
   end(body){result.body=body?.toString();}});
  return result;
 }
 assert.deepEqual(JSON.parse((await call('/auth/providers')).body),{providers:['google']});
 assert.equal((await call('/auth/platform/verify')).status,404);
 assert.equal((await call('/auth/platform/start/google','POST')).status,404);
 assert.equal((await call('/auth/start/google','POST','https://untrusted.example')).status,403);
 assert.equal((await call('/health/ready')).status,503);
});

test('private HTTP runtime denies finance writes before reaching the company-wide gate',async()=>{
 const noQuery=async()=>assert.fail('Unexpected nonoperational DB query');
 const pools=Object.fromEntries(Object.keys(privateRoles).map(k=>[k,{query:noQuery}]));
 const keys=Object.fromEntries(['audit','limiter','identifier','portal','crm','operational'].map(k=>[k,randomBytes(32)]));
 const origin='https://www.nextflowss.com',company='qa-company',user='qa-fin',date='2026-12-18';
 const row={id:user,email:'qa@example.invalid',role:'finance',manualTaskReady:false,
  company:{id:company,status:'ativa',arquivado:false,plano:'business'},
  profile:{id:'qa-profile',empresa_id:company,user_id:user,email_normalizado:'qa@example.invalid',papel:'financeiro',
   status:'ativo',arquivado:false,modulos_habilitados:['financeiro'],categorias_responsabilidade:[]}};
 const queryLog=[], audits=[];
 pools.audit.query=async(sql,params)=>{audits.push({sql,params});return {rowCount:1};};
 const invoice={id:'qa-invoice',empresa_id:company,natureza:'conta_receber',arquivado:false};
 const movement={id:'qa-movement',empresa_id:company,financeiro_origem_id:invoice.id,baixa_id:'qa-payment-old',
  baixa_tipo:'total',status_pagamento:'pago',total_previsto:25,arquivado:false};
 pools.operational.connect=async()=>({release(){},async query(sql){
  queryLog.push(sql);
  if(sql.includes('FROM nextos_auth.session s'))return {rows:[row]};
  if(sql.includes('operational_finance_gate'))return {rows:[{settlement_ready:true}]};
  if(sql.includes('FROM nextos_native.operational_record')&&sql.includes('AND record_id=$2'))return {rows:[{payload:invoice}]};
  if(sql.includes('FROM nextos_native.operational_record')&&sql.includes('payload @>'))return {rows:[{payload:movement}]};
  if(sql==='BEGIN'||sql==='COMMIT'||sql.includes('pg_advisory_xact_lock'))return {rows:[]};
  assert.fail('Unexpected operational query');
 }});
 const handler=await createPrivateHandler({origin,pools,keys});
 const send=async intent=>{
  const req=Readable.from([Buffer.from(JSON.stringify({...intent,empresaId:company}))]);
  Object.assign(req,{method:'POST',url:'/api/v1/native/authorized-data',socket:{encrypted:true},
   headers:{host:'www.nextflowss.com',origin,'content-type':'application/json',cookie:'__Host-nextos_staff='+'A'.repeat(43)}});
  const out={};
  await handler(req,{writeHead(status){out.status=status;this.headersSent=true;},end(body){out.body=JSON.parse(body);}});
  return out;
 };
 for(const intent of [
  {operation:'settle_financial',id:'qa-invoice',commandId:'qa-payment-01',data:{valor:25,data_pagamento:date,metodo_pagamento:'pix'}},
  {operation:'reverse_financial',id:'qa-invoice',commandId:'qa-reversal-01',data:{movementId:'qa-movement',data_estorno:date}},
  {operation:'settle_financial_batch',batchId:'qa-batch-01',date,accounts:[{id:'qa-invoice',natureza:'conta_receber',saldo_aberto:25,data_vencimento:date}],methods:[{method:'pix',amount:25}]},
 ]){
  const out=await send(intent);
  assert.equal(out.status,503);
  assert.equal(out.body.code,'NATIVE_FINANCE_RELEASE_UNAVAILABLE');
 }
 assert.equal(queryLog.filter(sql=>sql.includes('FROM nextos_auth.session s')).length,6);
 assert.equal(queryLog.filter(sql=>sql.includes('pg_advisory_xact_lock')).length,3);
 assert.ok(!queryLog.some(sql=>sql.includes('operational_finance_gate')));
 assert.equal(audits.length,0);
 const history=await send({operation:'list_financial_settlements',id:invoice.id});
 assert.equal(history.status,200);
 assert.equal(history.body.settlements.length,1);
 assert.equal(history.body.settlements[0].id,movement.id);
 assert.equal(audits.length,1);
 assert.ok(!queryLog.some(sql=>/^\s*(INSERT|UPDATE|DELETE)\b/i.test(sql)));
});
