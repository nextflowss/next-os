import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
test('PWA push contains no provider-controlled content and clicks remain same-origin',async()=>{
 const callbacks={},notifications=[],opened=[];
 const self={location:{origin:'https://nextflowss.com'},addEventListener:(n,fn)=>callbacks[n]=fn,registration:{showNotification:async(title,options)=>notifications.push({title,options})},clients:{matchAll:async()=>[],openWindow:async path=>opened.push(path)}};
 runInNewContext(await readFile(new URL('../../public/service-worker.js',import.meta.url),'utf8'),{self,URL});
 let pending;
 callbacks.push({data:{json:()=>({title:'PRIVATE',body:'PRIVATE',url:'https://evil.invalid'})},waitUntil:p=>pending=p});await pending;
 assert.equal(notifications[0].title,'Next OS');
 assert.ok(!JSON.stringify(notifications).includes('PRIVATE'));assert.equal(notifications[0].options.data.path,'/os');
 callbacks.notificationclick({notification:{data:{path:'https://evil.invalid'},close(){}},waitUntil:p=>pending=p});await pending;
 assert.deepEqual(opened,['/os']);
 callbacks.push({data:{json:()=>({audience:'portal'})},waitUntil:p=>pending=p});await pending;
 assert.equal(notifications[1].options.data.path,'/portal');
});

test('staff clicks focus only the staff app, and cache activation preserves other apps',async()=>{
 const callbacks={},focused=[],opened=[],deleted=[];
 const sameOrigin='https://nextflowss.com';
 const windowFor=(url,name)=>({url,focus:async()=>focused.push(name)});
 const self={location:{origin:sameOrigin},addEventListener:(name,callback)=>callbacks[name]=callback,
   clients:{claim(){},matchAll:async()=>[
     windowFor(sameOrigin+'/next-os','landing'),windowFor(sameOrigin+'/portal','portal'),
     windowFor('https://outside.invalid/os','outside'),windowFor(sameOrigin+'/os/tarefas','staff')
   ],openWindow:async path=>opened.push(path)}};
 const caches={keys:async()=>['next-os-shell-v8','next-os-shell-v9','next-studio-cache','next-os-shell-other'],
   delete:async name=>deleted.push(name)};
 runInNewContext(await readFile(new URL('../../public/service-worker.js',import.meta.url),'utf8'),{self,URL,caches});
 let pending;
 for (const [path, expected] of [['/os','staff'],['/portal','portal']]) {
  callbacks.notificationclick({notification:{data:{path},close(){}},waitUntil:p=>pending=p});
  await pending;
  assert.equal(focused.at(-1),expected);
 }
 assert.deepEqual(opened,[]);
 callbacks.activate({waitUntil:p=>pending=p});
 await pending;
 assert.deepEqual(deleted,['next-os-shell-v8']);
});
