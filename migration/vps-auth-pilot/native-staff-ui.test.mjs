import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {readFile,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createNativeStaffUi,loadNativeStaffUi,nativeStaffPackagedFiles,nativePublicLegalFiles} from './native-staff-ui.mjs';
const origin='https://nextflowss.com';
const fixture=()=>new Map([
 ['/index.html',['text/html',Buffer.from('<html>STATIC UI</html>')]],
 ['/nextos-ui/assets/app.js',['text/javascript',Buffer.from('void 0')]],
 ['/nextos-ui/assets/app.css',['text/css',Buffer.from('body{}')]],
 ['/os/push-worker.js',['text/javascript',Buffer.from('void 0')]],
 ['/nextos-ui/manifest.webmanifest',['application/manifest+json',Buffer.from('{}')]],
 ...['next-os-n-v4-192','next-os-n-v4-180','next-os-n-v4-32','next-os-icon-192','next-os-icon-512'].map(name=>['/'+name+'.png',['image/png',Buffer.from('fixture')]]),
 ...['next-os-icon','next-logo-white','next-logo-black'].map(name=>['/'+name+'.webp',['image/webp',Buffer.from('fixture')]])
]);
test('native staff UI routes are explicit, HTTPS-bound, never serve arbitrary files',async()=>{
 const assets=fixture(),ui=createNativeStaffUi({origin,assets});
 const call=async (url,method='GET',host='nextflowss.com',encrypted=true)=>{
  let result={};await ui.handle({url,method,headers:{host},socket:{encrypted}},{writeHead(status,headers){result={status,headers};},end(body){result.body=body;}});return result;
 };
 assert.equal((await call('/os')).headers.Location,'/os/');
 assert.equal((await call('/next-os/entrar')).headers.Location,'/entrar');
 assert.equal((await call('/os/tarefas?view=agenda')).body.toString(),'<html>STATIC UI</html>');
 assert.equal((await call('/os/tarefas','HEAD')).body,undefined);
 assert.equal((await call('/os/tarefas','POST')).status,405);
 assert.equal((await call('/os/tarefas','GET','other.invalid')).status,403);
 assert.equal((await call('/os/tarefas','GET','nextflowss.com',false)).status,403);
 assert.equal((await call('/nextos-ui/assets/unknown.js')).status,404);
 assert.equal((await call('/nextos-ui/assets/app.js?x=1')).status,404);
 assert.equal((await call('/os/push-worker.js')).headers['Service-Worker-Allowed'],'/os/');
 assert.equal((await call('/os/push-worker.js')).headers['Cache-Control'],'no-store');
 for(const path of ['/portal','/entrar','/os/unknown','/api/v1/native/authorized-data','/health/ready','/index.html','/service-worker.js'])assert.equal(ui.matches(path),false);
 assert.equal((await call('/index.html')).status,404);
 assets.delete('/os/push-worker.js');assert.throws(()=>createNativeStaffUi({origin,assets}),/Incomplete/);
});
test('native staff worker never caches data or displays provider payload, stays in staff scope',async()=>{
 const callbacks={},notifications=[],opened=[],focused=[];
 const self={location:{origin},addEventListener:(n,fn)=>callbacks[n]=fn,registration:{showNotification:async(title,options)=>notifications.push({title,options})},clients:{matchAll:async()=>[{url:origin+'/portal',focus:()=>focused.push('portal')},{url:'https://evil.invalid/os/',focus:()=>focused.push('evil')}],openWindow:async path=>opened.push(path)}};
 runInNewContext(await readFile(new URL('./native-staff-push-worker.js',import.meta.url),'utf8'),{self,URL});
 assert.equal(callbacks.fetch,undefined);let pending;
 callbacks.push({data:{json:()=>({body:'PRIVATE',url:'https://evil.invalid'})},waitUntil:p=>pending=p});await pending;
 assert.ok(!JSON.stringify(notifications).includes('PRIVATE'));assert.equal(notifications[0].options.data.path,'/os/');
 callbacks.notificationclick({notification:{data:{path:'https://evil.invalid'},close(){}},waitUntil:p=>pending=p});await pending;
 assert.deepEqual(opened,['/os/']);assert.deepEqual(focused,[]);
});

test('frontend package loads entirely from dist, missing or symlink assets fail closed',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'nextos-ui-package-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 await mkdir(join(dir,'assets'));await mkdir(join(dir,'native-static'));
 const source=fixture();
 await writeFile(join(dir,'index.html'),source.get('/index.html')[1]);
 await writeFile(join(dir,'assets/app.js'),source.get('/nextos-ui/assets/app.js')[1]);
 await writeFile(join(dir,'assets/app.css'),source.get('/nextos-ui/assets/app.css')[1]);
 for(const {route,file} of nativeStaffPackagedFiles)await writeFile(join(dir,file),source.get(route)[1]);
 const loaded=await loadNativeStaffUi({dist:dir});
 assert.equal(loaded.size,source.size);
 assert.deepEqual(loaded.get('/next-os-n-v4-192.png'),source.get('/next-os-n-v4-192.png'));
 assert.equal(JSON.parse(loaded.get('/nextos-ui/manifest.webmanifest')[1]).scope,'/os/');
 assert.equal(loaded.has('/service-worker.js'),false);
 assert.ok(createNativeStaffUi({origin,assets:loaded}).matches('/os/hoje'));
 assert.equal(createNativeStaffUi({origin,assets:loaded}).matches('/next-os/termos'),false);
 for(const {file,route} of nativePublicLegalFiles){
  await writeFile(join(dir,file),Buffer.from(route));
  if(file===nativePublicLegalFiles[0].file)
   await assert.rejects(loadNativeStaffUi({dist:dir}),/Incomplete native public legal bundle/);
 }
 const withLegal=await loadNativeStaffUi({dist:dir});
 for(const {alias,route} of nativePublicLegalFiles){
  assert.equal(withLegal.get(route)[1].toString(),route);
  assert.equal(createNativeStaffUi({origin,assets:withLegal}).matches(alias),true);
 }
 const required=join(dir,nativeStaffPackagedFiles[0].file);
 await rm(required);
 await assert.rejects(loadNativeStaffUi({dist:dir}),e=>e.code==='ENOENT');
 const {symlink}=await import('node:fs/promises');
 await symlink(join(dir,'index.html'),required);
 await assert.rejects(loadNativeStaffUi({dist:dir}),/Invalid native UI artifact/);
});

test('protected staff pages converge on one login without blocking static assets or accepting fake sessions',async()=>{
 let checked=0;
 const ui=createNativeStaffUi({origin,assets:fixture(),async hasStaffSession(cookie){
  checked++;
  if(cookie==='db-unavailable')throw Error('fixture');
  return cookie==='valid-fixture-session';
 }});
 async function visit(url,cookie){
  const result={};
  await ui.handle({url,method:'GET',headers:{host:'nextflowss.com',cookie},socket:{encrypted:true}},
   {writeHead(status,headers){Object.assign(result,{status,headers});},end(body){result.body=body;}});
  return result;
 }
 for(const url of ['/os','/os/','/os/tarefas?view=agenda']){
  const r=await visit(url,'expired-fixture-session');
  assert.equal(r.status,303);
  assert.equal(r.headers.Location,'/entrar');
  assert.equal(r.headers['Cache-Control'],'no-store');
  assert.equal(r.body,undefined);
 }
 assert.equal((await visit('/os','valid-fixture-session')).headers.Location,'/os/');
 assert.equal((await visit('/os/','valid-fixture-session')).status,200);
 assert.equal((await visit('/os/','db-unavailable')).status,503);
 assert.equal((await visit('/nextos-ui/assets/app.js')).status,200);
 assert.equal((await visit('/os/push-worker.js')).status,200);
 assert.equal(checked,6);
});


test('original legal URLs and existing .html links use the same public documents without opening commerce',async()=>{
 const assets=fixture();
 const docs={'privacidade':'Política de Privacidade','termos':'Termos de Serviço'};
 for(const {route} of nativePublicLegalFiles)assets.set(route,['text/html',Buffer.from(docs[route.split('/').at(-1).split('.')[0]])]);
 let loginChecks=0;
 const ui=createNativeStaffUi({origin,assets,hasStaffSession(){loginChecks++;return false;}});
 async function visit(url,method='GET',host='nextflowss.com',encrypted=true){
  const reply={}; await ui.handle({url,method,headers:{host},socket:{encrypted}},
   {writeHead(status,headers){Object.assign(reply,{status,headers});},end(body){reply.body=body;}});return reply;
 }
 for(const [slug,body] of Object.entries(docs)){
  const route='/next-os/'+slug;
  for(const url of [route,route+'.html']){
   assert.equal(ui.matches(url),true);
   const reply=await visit(url);
   assert.equal(reply.status,200);
   assert.equal(reply.body.toString(),body);
   assert.equal(reply.headers['Content-Type'],'text/html; charset=utf-8');
   assert.match(reply.headers['Content-Security-Policy'],/default-src 'none'/);
   assert.equal(reply.headers['Referrer-Policy'],'no-referrer');
   assert.equal(reply.headers['Set-Cookie'],undefined);
   assert.equal((await visit(url,'HEAD')).body,undefined);
   assert.equal((await visit(url,'POST')).status,405);
   assert.equal((await visit(url,'GET','another.invalid')).status,403);
   assert.equal((await visit(url,'GET','nextflowss.com',false)).status,403);
   assert.equal((await visit(url+'?q=1')).status,404);
  }
 }
 for(const url of ['/next-os','/next-os/ativar','/api/v1/public/checkout/start','/api/v1/public/checkout/status','/api/v1/webhooks/stripe','/contato','/portal']){
  assert.equal(ui.matches(url),false);
 }
 assert.equal(loginChecks,0);
 assert.equal((await visit('/os')).headers.Location,'/entrar');
 assert.equal(loginChecks,1);
 assets.delete(nativePublicLegalFiles[0].route);
 assert.throws(()=>createNativeStaffUi({origin,assets}),/Incomplete native public legal bundle/);
});
