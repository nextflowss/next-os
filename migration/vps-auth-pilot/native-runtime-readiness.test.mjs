import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNativeRuntimeProbe,createPlatformOperationalProbe,serveNativeRuntimeReadiness} from './native-runtime-readiness.mjs';

test('observes the real role and database shape, refreshes after expiry and recovers',async()=>{
 let now=0,calls=0,mode='up';
 const expected={role:'app-role',database:'nextos',recovering:false};
 const query=async conf=>{
  ++calls;
  assert.match(conf.text,/current_user.*current_database/);
  assert.equal(conf.query_timeout,1800);
  if(mode==='down')throw Error('private DSN information');
  return {rows:[{...expected,...(mode==='replica'?{recovering:true}:{})}]};
 };
 const probe=createNativeRuntimeProbe({pools:{auth:{query}},roles:{auth:'app-role'},database:'nextos',now:()=>now,ttlMs:10});
 assert.equal(await probe(),true);
 assert.equal(await probe(),true);assert.equal(calls,1);
 now=11;mode='down';assert.equal(await probe(),false);
 now=22;mode='replica';assert.equal(await probe(),false);
 now=33;mode='up';assert.equal(await probe(),true);
 assert.equal(calls,4);
});

test('deadline fails closed and concurrent requests do not enqueue repeated checks',async()=>{
 let now=0,calls=0,release;
 const query=()=>{++calls;return new Promise(done=>{release=done;});};
 const probe=createNativeRuntimeProbe({pools:{auth:{query}},roles:{auth:'app-role'},database:'nextos',now:()=>now,ttlMs:10,deadlineMs:10});
 assert.deepEqual(await Promise.all([probe(),probe(),probe()]),[false,false,false]);
 now=11;
 assert.equal(await probe(),false);assert.equal(calls,1);
 release({rows:[{role:'app-role',database:'nextos',recovering:false}]});
 await new Promise(resolve=>setImmediate(resolve));
 const retry=probe();
 release({rows:[{role:'app-role',database:'nextos',recovering:false}]});
 assert.equal(await retry,true);assert.equal(calls,2);
});

async function check(url,{ok=true,platform=true,method='GET',host='nextflowss.com',address='127.0.0.1',encrypted=true,headers={}}={}){
 let calls=0,status,head,body;
 const served=await serveNativeRuntimeReadiness({url,method,headers:{host,...headers},socket:{remoteAddress:address,encrypted}},
  {writeHead(s,h){status=s;head=h;},end(value){body=value===undefined?null:JSON.parse(value);}},
  {host:'nextflowss.com',probe:async()=>{++calls;if(ok==='throw')throw Error('private details');return ok;},platformProbe:async()=>platform});
 return {served,calls,status,head,body};
}

test('direct private readiness does not turn public readiness green or expose dependency errors',async()=>{
 const healthy=await check('/health/private-ready');
 assert.deepEqual(healthy.body,{privateReady:true,publicReady:false});assert.equal(healthy.status,200);
 assert.equal(healthy.head['Cache-Control'],'no-store');
 const unready=await check('/health/private-ready',{ok:'throw'});
 assert.equal(unready.status,503);
 assert.deepEqual(unready.body,{privateReady:false,publicReady:false,error:'runtime_dependency_unavailable'});
 assert.deepEqual((await check('/health/ready')).body,{error:'full_application_not_integrated'});
 assert.equal((await check('/health/ready')).status,503);
 assert.deepEqual((await check('/health/ready',{ok:false})).body,{error:'runtime_dependency_unavailable'});
 assert.equal((await check('/health/private-ready',{method:'HEAD'})).body,null);
});

test('does not probe on other routes, non-TLS, foreign Host, forwarding, or non-loopback',async()=>{
 for(const opts of [{host:'another.invalid'},{encrypted:false},{address:'192.0.2.1'},
  {headers:{'x-forwarded-for':'192.0.2.1'}},{method:'POST'}]){
  const r=await check('/health/private-ready',opts);assert.equal(r.served,false);assert.equal(r.calls,0);
 }
 const r=await check('/os');assert.equal(r.served,false);assert.equal(r.calls,0);
 assert.equal((await check('/health/private-ready?ignored')).served,false);
});

test('distinguishes a reachable database from the platform company gate',async()=>{
 let ready=false;
 const checkPlatform=createPlatformOperationalProbe({async query(q){
  assert.match(q.text,/COUNT\(\*\)=1.*bool_and/is);
  assert.match(q.text,/read_ready/);assert.equal(q.query_timeout,1800);
  return {rows:[{ready}]};
 }});
 assert.equal(await checkPlatform(),false);ready=true;assert.equal(await checkPlatform(),true);
 const r=await check('/health/private-ready',{platform:false});
 assert.equal(r.status,503);assert.equal(r.body.error,'platform_operational_not_ready');
 assert.equal((await check('/health/ready',{platform:false})).body.error,'platform_operational_not_ready');
});
