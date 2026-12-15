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
 assert.ok(!JSON.stringify(notifications).includes('PRIVATE'));assert.equal(notifications[0].options.data.path,'/next-os');
 callbacks.notificationclick({notification:{data:{path:'https://evil.invalid'},close(){}},waitUntil:p=>pending=p});await pending;
 assert.deepEqual(opened,['/next-os']);
 callbacks.push({data:{json:()=>({audience:'portal'})},waitUntil:p=>pending=p});await pending;
 assert.equal(notifications[1].options.data.path,'/portal');
});
