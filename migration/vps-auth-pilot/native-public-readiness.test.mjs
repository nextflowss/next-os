import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createNativePublicReadiness,publicReadinessCapabilities,serveNativePublicReadiness} from './native-public-readiness.mjs';

const fixtures=()=>Object.fromEntries(publicReadinessCapabilities.map(name=>[name,async()=>true]));

test('partial actual registrations, standby and invalid proof do not permit release',async()=>{
 assert.equal(await createNativePublicReadiness({postgres_runtime:async()=>true,tenant_access:async()=>true})(),false);
 const probes=fixtures();
 delete probes.client_portal;
 const partial=createNativePublicReadiness(probes);
 probes.client_portal=async()=>true;
 assert.equal(await partial(),false);
 assert.equal(await createNativePublicReadiness({...fixtures(),postgres_runtime:async()=>false})(),false);
 assert.equal(await createNativePublicReadiness({...fixtures(),tenant_access:async()=>({ok:true})})(),false);
 assert.throws(()=>createNativePublicReadiness({...fixtures(),forceReady:async()=>true}));
 assert.throws(()=>createNativePublicReadiness({...fixtures(),client_portal:true}));
});

test('every registered proof is required anew after going green',async()=>{
 for(const name of publicReadinessCapabilities){
  let current=true,calls=0;
  const probe=createNativePublicReadiness({...fixtures(),[name]:async()=>{
   ++calls;
   if(!current)throw Error('private dependency failure');
   return true;
  }});
  assert.equal(await probe(),true,name);
  current=false;
  assert.equal(await probe(),false,name);
  assert.equal(calls,2);
 }
});

test('an unresponsive capability times out closed without queuing duplicate work',async()=>{
 let calls=0,release;
 const probe=createNativePublicReadiness({...fixtures(),client_portal:()=>{
  ++calls;return new Promise(done=>{release=done;});
 }},{deadlineMs:10});
 assert.deepEqual(await Promise.all([probe(),probe(),probe()]),[false,false,false]);
 assert.equal(await probe(),false);assert.equal(calls,1);
 release(true);
 await new Promise(resolve=>setImmediate(resolve));
 const retry=probe();
 await new Promise(resolve=>setImmediate(resolve));
 release(true);
 assert.equal(await retry,true);assert.equal(calls,2);
});

async function request(overrides={},probe=async()=>true){
 let status,headers,body,calls=0;
 const matched=await serveNativePublicReadiness({
  url:'/health/ready',method:'GET',socket:{encrypted:true},headers:{host:'nextflowss.com'},...overrides,
 },{writeHead(code,h){status=code;headers=h;},end(out){body=out===undefined?undefined:JSON.parse(out);}},
 {host:'nextflowss.com',probe:()=>{++calls;return probe();}});
 return {status,headers,body,calls,matched};
}

test('public HTTP only reveals availability; HEAD has no body',async()=>{
 const failed=await request({},async()=>{throw Error('password and tenant must stay private');});
 assert.equal(failed.status,503);assert.deepEqual(failed.body,{status:'unavailable'});
 assert.equal(failed.headers['Cache-Control'],'no-store');
 const success=await request();assert.equal(success.status,200);assert.deepEqual(success.body,{status:'ready'});
 assert.equal((await request({method:'HEAD'})).body,undefined);
 for(const overrides of [{url:'/health/ready?detail=true'},{url:'/health/private-ready'},{method:'POST'},
  {socket:{encrypted:false}},{headers:{host:'foreign.invalid'}}]){
  const response=await request(overrides);assert.equal(response.matched,false);assert.equal(response.calls,0);
 }
});
