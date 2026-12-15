import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {readFile,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createNativeStaffUi,loadNativeStaffUi,nativeStaffPackagedFiles} from './native-staff-ui.mjs';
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
test('native staff UI routes are explicit, HTTPS-bound, never serve arbitrary files',()=>{
 const assets=fixture(),ui=createNativeStaffUi({origin,assets});
 const call=(url,method='GET',host='nextflowss.com',encrypted=true)=>{
  let result={};ui.handle({url,method,headers:{host},socket:{encrypted}},{writeHead(status,headers){result={status,headers};},end(body){result.body=body;}});return result;
 };
 assert.equal(call('/os').headers.Location,'/os/');
 assert.equal(call('/next-os/entrar').headers.Location,'/entrar');
 assert.equal(call('/os/tarefas?view=agenda').body.toString(),'<html>STATIC UI</html>');
 assert.equal(call('/os/tarefas','HEAD').body,undefined);
 assert.equal(call('/os/tarefas','POST').status,405);
 assert.equal(call('/os/tarefas','GET','other.invalid').status,403);
 assert.equal(call('/os/tarefas','GET','nextflowss.com',false).status,403);
 assert.equal(call('/nextos-ui/assets/unknown.js').status,404);
 assert.equal(call('/nextos-ui/assets/app.js?x=1').status,404);
 assert.equal(call('/os/push-worker.js').headers['Service-Worker-Allowed'],'/os/');
 assert.equal(call('/os/push-worker.js').headers['Cache-Control'],'no-store');
 for(const path of ['/portal','/entrar','/os/unknown','/api/v1/native/authorized-data','/health/ready','/index.html','/service-worker.js'])assert.equal(ui.matches(path),false);
 assert.equal(call('/index.html').status,404);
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
 const required=join(dir,nativeStaffPackagedFiles[0].file);
 await rm(required);
 await assert.rejects(loadNativeStaffUi({dist:dir}),e=>e.code==='ENOENT');
 const {symlink}=await import('node:fs/promises');
 await symlink(join(dir,'index.html'),required);
 await assert.rejects(loadNativeStaffUi({dist:dir}),/Invalid native UI artifact/);
});
