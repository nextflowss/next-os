import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNativeClient} from './original-ui/native-client.mjs';

test('native React facade uses same-origin cookie requests and blocks unsupported operations',async()=>{
 const calls=[];const routes=[];
 const c=createNativeClient({navigate:p=>routes.push(p),transport:async(path,init)=>{const body=JSON.parse(init.body);calls.push({path,init,body});return Response.json(path==='/pilot/staff/logout'?{authenticated:false}:body.operation==='native_session'?{user:{id:'u'}}:body.operation==='native_workspaces'?{workspaces:[]}:{allowed:true});}});
 assert.equal((await c.auth.me()).id,'u');
 await c.functions.invoke('manageNextOSAccess',{operation:'list_my_workspaces',empresaId:'stale'});
 assert.deepEqual(calls[1].body,{operation:'native_workspaces'});
 await c.functions.invoke('manageNextOSAccess',{operation:'resolve_current_access',empresaId:'a'});
 await c.functions.invoke('nextosAuthorizedData',{operation:'settle_financial_batch',empresaId:'a',batchId:'test'});
 assert.ok(calls.every(x=>x.path==='/api/v1/native/authorized-data'&&x.init.credentials==='same-origin'&&x.init.redirect==='error'));
 await assert.rejects(c.functions.invoke('other',{operation:'anything'}),{code:'NATIVE_OPERATION_NOT_READY'});
 await assert.rejects(c.entities.Cliente.list(),{code:'NATIVE_OPERATION_NOT_READY'});
 assert.equal(calls.length,4);
 await c.auth.logout();assert.equal(calls[4].path,'/pilot/staff/logout');assert.deepEqual(routes,['/entrar']);
});
test('native React facade never substitutes success for expired session or refused writes',async()=>{
 const routes=[];
 const c=createNativeClient({navigate:path=>routes.push(path),transport:async()=>Response.json({error:'UNAUTHENTICATED'},{status:401})});
 assert.equal(await c.auth.isAuthenticated(),false);
 await assert.rejects(c.functions.invoke('nextosAuthorizedData',{operation:'settle_financial',empresaId:'a'}),{status:401});
 c.auth.redirectToLogin();
 assert.deepEqual(routes,['/entrar']);
});
test('authorization denial and provider failure do not masquerade as an expired session',async()=>{
 for(const status of [403,503]){
  const c=createNativeClient({navigate:()=>assert.fail('unexpected login redirect'),transport:async()=>Response.json({code:'FORBIDDEN'},{status})});
  await assert.rejects(c.auth.me(),{status});
 }
});

test('native directory bridge forwards only the selected tenant and eligible resource',async()=>{
 let sent;
 const c=createNativeClient({transport:async(path,init)=>{sent={path,body:JSON.parse(init.body)};return Response.json({profiles:[]});}});
 assert.deepEqual(await c.functions.invoke('manageNextOSAccess',{operation:'list_responsible_directory',empresaId:'tenant',resource:'Tarefa',untrusted:'ignored'}),{data:{profiles:[]}});
 assert.deepEqual(sent,{path:'/api/v1/native/authorized-data',body:{operation:'list_responsible_directory',empresaId:'tenant',resource:'Tarefa'}});
});

test('logout waits for revocation, replaces once and does not navigate on rejection',async()=>{
 let finish; const routes=[];
 const c=createNativeClient({navigate:p=>routes.push(p),transport:()=>new Promise(resolve=>{finish=resolve;})});
 const done=c.auth.logout();
 assert.deepEqual(routes,[]);
 finish(Response.json({authenticated:false})); await done;
 assert.deepEqual(routes,['/entrar']);
 const rejected=createNativeClient({navigate:()=>assert.fail('unexpected navigation'),
  transport:async()=>Response.json({error:'logout_unavailable'},{status:503})});
 await assert.rejects(rejected.auth.logout(),{status:503});
});
