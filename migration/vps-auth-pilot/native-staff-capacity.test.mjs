import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {policyMetadata} from '../../base44/shared/nextos-access.ts';
import {createNativeOperationalService,nativeScopeSql} from './native-operational-service.mjs';
import {nativeCommercialStaffLimit,nativeStaffCapacity} from './native-staff-capacity.mjs';

const commercial={start:3,business:10,pro:20,pro_max:40};
test('native display matches the checkout-managed SQL caps without rewriting legacy limits',async()=>{
 const sql=await readFile(new URL('./native-sales-entitlement.sql',import.meta.url),'utf8');
 const projection=sql.match(/user_limit:=CASE sold.plan ([^;]+);/)?.[1]??'';
 assert.deepEqual(Object.fromEntries([...projection.matchAll(/WHEN '([a-z_]+)' THEN (\d+)/g)].map(([,p,n])=>[p,Number(n)])),commercial);
 assert.deepEqual(Object.fromEntries(Object.keys(commercial).map(p=>[p,nativeCommercialStaffLimit(p)])),commercial);
 assert.deepEqual(Object.fromEntries(Object.keys(commercial).map(p=>[p,policyMetadata(p).planUserLimit])),
  {start:2,business:5,pro:15,pro_max:30});
 assert.equal(nativeCommercialStaffLimit('interno'),null);
 assert.equal(nativeCommercialStaffLimit('constructor'),null);
 assert.equal(nativeCommercialStaffLimit('unknown'),null);
 for(const limit of [undefined,null,false,0,-1,1.5,'10',Infinity,Number.MAX_SAFE_INTEGER+1]){
  assert.deepEqual(nativeStaffCapacity({plano:'business',limite_usuarios:limit}),{commercialLimit:10,configuredLimit:null});
 }
 assert.deepEqual(nativeStaffCapacity({plano:'business',limite_usuarios:5}),{commercialLimit:10,configuredLimit:5});
 assert.deepEqual(nativeStaffCapacity({plano:'business',limite_usuarios:10}),{commercialLimit:10,configuredLimit:10});
 assert.deepEqual(nativeStaffCapacity({plano:'interno',limite_usuarios:500}),{commercialLimit:null,configuredLimit:500});
});

test('native access metadata and admin roster report different limits without opening staff enrollment',async()=>{
 const tenant='tenant-a', email='test@example.invalid', actor='actor-a', raw='A'.repeat(43);
 const hash=createHash('sha256').update(raw).digest('hex');
 let role='admin', limit=5;
 const events=[];
 const calls=[];
 const db={async query(query,args){
  calls.push({query,args});
  const papel=role==='admin'?'admin':'producao';
  const profile={id:'profile-a',empresa_id:tenant,user_id:actor,email_normalizado:email,nome:'Fixture',
   arquivado:false,status:'ativo',papel,modulos_habilitados:role==='admin'?['usuarios','tarefas']:['tarefas'],categorias_responsabilidade:[]};
  if(query===nativeScopeSql)return {rows:args[0]===hash&&args[1]===tenant?[{id:actor,email,role,
   company:{id:tenant,nome:'Fixture',status:'ativa',arquivado:false,plano:'business',limite_usuarios:limit},
   profile,manualTaskReady:false}]:[]};
  assert.match(query,/SELECT p.profile_id AS id,p.identity_id AS identity/);
  assert.deepEqual(args,[tenant]);
  return {rows:[{id:profile.id,identity:actor,email,role,memberEnabled:true,identityEnabled:true,profile}]};
 }};
 const service=createNativeOperationalService({withTransaction:fn=>fn(db),record:async e=>events.push(e),key:Buffer.alloc(32,7)});
 const call=async(operation,empresaId=tenant)=>{
  const res=await service({token:raw,body:{operation,empresaId}});
  return [res.status,await res.json()];
 };
 let [status,res]=await call('resolve_current_access');
 assert.equal(status,200);
 assert.equal(res.allowed,true);
 assert.equal(res.policy.planUserLimit,10);
 assert.equal(res.nativeInviteSupported,false);
 assert.equal(res.nativeResendSupported,false);
 assert.equal(res.nativeRemovalSupported,false);
 assert.equal(res.staffCapacity,undefined);
 [status,res]=await call('list_access_profiles');
 assert.equal(status,200);
 assert.equal(res.readOnly,true);
 assert.deepEqual(res.staffCapacity,{commercialLimit:10,configuredLimit:5});
 limit=undefined;
 [status,res]=await call('list_access_profiles');
 assert.equal(status,200);
 assert.deepEqual(res.staffCapacity,{commercialLimit:10,configuredLimit:null});
 [status,res]=await call('list_access_profiles','other-company');
 assert.equal(status,403);
 assert.equal(res.staffCapacity,undefined);
 role='operations';
 [status,res]=await call('list_access_profiles');
 assert.equal(status,403);
 assert.equal(res.staffCapacity,undefined);
 const queries=calls.length;
 assert.equal((await call('create_access_profile'))[0],503);
 assert.equal(calls.length,queries);
 assert.ok(events.some(e=>e.action==='access'&&e.outcome==='allowed'&&e.companyId===tenant));
 assert.ok(calls.every(({query})=>/^SELECT/.test(query)));
});
