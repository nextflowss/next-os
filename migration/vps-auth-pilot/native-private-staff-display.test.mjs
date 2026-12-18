import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {openPrivateStaffDisplay,isCheckedPrivateStaffDisplayPool,staffDisplayPrivilegeSql,staffDisplaySchemaSql} from './native-private-staff-display.mjs';
import {openPrivateStaffDisplayFunction,displayFunctionAclSql,displayFunctionCatalogSql} from './native-private-staff-display-function.mjs';
import {createPrivateHandler,parsePrivateSettings,privateRoles} from './native-private-runtime.mjs';

const database='nextos_migration_staff_display_qa', role='nextos_app_staff_display';
const valid={database,password:'a'.repeat(64)};
test('launcher display config is optional and preserves exclusive activation, enrollment and sales modes',()=>{
 const base={database,port:18443};
 assert.equal(Object.hasOwn(parsePrivateSettings(base),'staffDisplayNameEdit'),false);
 assert.equal(Object.hasOwn(parsePrivateSettings({...base,staffDisplayNameEdit:false}),'staffDisplayNameEdit'),false);
 assert.equal(parsePrivateSettings({...base,googleOnly:true,staffDisplayNameEdit:true}).staffDisplayNameEdit,true);
 assert.ok(!Object.values(privateRoles).includes(role));
 assert.equal(parsePrivateSettings({...base,platformPrincipal:true,googleOnly:true,publicPrincipalRenewal:true,staffDisplayNameEdit:true}).staffDisplayNameEdit,true);
 for(const bad of [{database:'nextos'},{firstAccess:true},{salesSandbox:true},{salesPreview:true},
  {platformPrincipal:true,googleOnly:true,privatePlatformActivation:true},
  {platformPrincipal:false,googleOnly:true,publicPrincipalRenewal:true}])
  assert.throws(()=>parsePrivateSettings({...base,...bad,staffDisplayNameEdit:true}),/PRIVATE_RUNTIME_CONFIG_INVALID/);
 assert.throws(()=>parsePrivateSettings({...base,staffDisplayNameEdit:'true'}),/PRIVATE_RUNTIME_CONFIG_INVALID/);
});

test('launcher validates an independent loopback socket pool and closes on role or audit-schema mismatch',async()=>{
 const queries=[];let closed=0;let bad;
 class Pool{
  constructor(config){
   assert.equal(config.host,'/run/nextos/postgres');
   assert.equal(config.user,role);
   assert.equal(config.database,database);
   assert.equal(config.ssl,false);
  }
  on(){}
  async query(sql,args){
   queries.push([sql,args]);
   return {rows:sql===staffDisplayPrivilegeSql?[{permitted:bad!=='role'}]:[{present:bad!=='schema'}]};
  }
  async end(){closed++;}
 }
 const pool=await openPrivateStaffDisplay({...valid,Pool});
 assert.ok(isCheckedPrivateStaffDisplayPool(pool));
 assert.equal(isCheckedPrivateStaffDisplayPool({}),false);
 assert.equal(queries[0][1][0],role);
 assert.equal(queries[0][1][1],database);
 assert.equal(queries[1][0],staffDisplaySchemaSql);
 await assert.rejects(openPrivateStaffDisplay({...valid,Pool,excluded:[valid.password]}),/PRIVATE_STAFF_DISPLAY_ROLE_INVALID/);
 assert.equal(closed,0);
 bad='role'; await assert.rejects(openPrivateStaffDisplay({...valid,Pool}),/PRIVATE_STAFF_DISPLAY_ROLE_INVALID/);
 bad='schema'; await assert.rejects(openPrivateStaffDisplay({...valid,Pool}),/PRIVATE_STAFF_DISPLAY_ROLE_INVALID/);
 assert.equal(closed,2);
});

test('composed private HTTPS route reads the verified display pool and preserves Google entry',async()=>{
 const origin='https://nextflowss.com',host='nextflowss.com';
 const company={id:'tenant-a',status:'ativa',arquivado:false,plano:'start'};
 const actor={id:'admin-profile',empresa_id:company.id,user_id:'admin',email_normalizado:'admin@example.invalid',
  status:'ativo',arquivado:false,papel:'admin',modulos_habilitados:['usuarios'],categorias_responsabilidade:[]};
 const target={id:'target-profile',empresa_id:company.id,user_id:'target',email_normalizado:'target@example.invalid',
  status:'ativo',arquivado:false,papel:'producao',modulos_habilitados:['tarefas'],categorias_responsabilidade:[],nome:'Original'};
 const calls=[];
 const definition=await readFile(new URL('./native-staff-display-function-capability.sql',import.meta.url),'utf8');
 const catalog=[
  {name:'eligible',args:'text, text, text, text[]',result:'TABLE(profile_id text)',lang:'sql',volatility:'s',tag:'elig',callable:false},
  {name:'read_names',args:'text, text, text, text[]',result:'TABLE(profile_id text, revision integer, display_name text)',lang:'sql',volatility:'s',tag:'read',callable:true},
  {name:'append_name',args:'text, text, text, text, integer, text, text',result:'integer',lang:'plpgsql',volatility:'v',tag:'write',callable:true},
 ].map(r=>({...r,source:definition.split('$'+r.tag+'$')[1],owner:true,definer:r.callable,settings:true,private_acl:true}));
 let altered,closed=0;
 class DisplayPool {
  constructor(settings){
   assert.equal(settings.user,'nextos_app_staff_display_cap');
   assert.equal(settings.options,'-c search_path=pg_catalog,pg_temp');
  }
  on(){}
  async end(){closed++;}
  async query(q,p){
   if(q===displayFunctionAclSql)return {rows:[{permitted:altered!=='acl'}]};
   if(q===displayFunctionCatalogSql){
    return {rows:catalog.map(r=>r.name==='read_names'&&altered&&altered!=='schema'?{...r,[altered]:false}:r)};
   }
   if(q===staffDisplaySchemaSql)return {rows:[{present:altered!=='schema'}]};
   assert.match(q,/nextos_staff_display_api\.read_names/);
   assert.equal(p[1],company.id);assert.equal(p[2],'admin');assert.deepEqual(p[3],['target-profile']);
   calls.push('display');
   return {rows:[{profileId:target.id,revision:1,displayName:'Revisado'}]};
  }
 }
 const noDb=async()=>assert.fail('unexpected original DB call');
 const pools=Object.fromEntries(Object.keys(privateRoles).map(k=>[k,{query:noDb}]));
 pools.operational.query=async sql=>{assert.equal(sql,'SELECT current_database() AS database');return {rows:[{database}]};};
 pools.operational.connect=async()=>({release(){},query:async sql=>{
   if(sql.includes('SELECT i.id,i.email'))return {rows:[{id:'admin',email:actor.email_normalizado,role:'admin',company,profile:actor,manualTaskReady:false}]};
   if(sql.includes('SELECT p.profile_id AS id'))return {rows:[{id:target.id,identity:'target',email:target.email_normalizado,role:'operations',identityEnabled:true,memberEnabled:true,profile:target}]};
   assert.match(sql,/^(BEGIN|COMMIT)$/);return {rows:[]};
 }});
 pools.audit.query=async sql=>{assert.match(sql,/INSERT INTO nextos_privacy.auth_event/);return {rowCount:1,rows:[]};};
 const config={origin,pools,keys:Object.fromEntries(['audit','limiter','identifier','portal','crm','operational'].map((k,i)=>[k,Buffer.alloc(32,i+1)])),
  google:{clientId:'staff.apps.googleusercontent.com',clientSecret:'fixture-only'},googleOnly:true,
  assets:{nativeLoginAssets:{html:'<!doctype html><html data-staff-login-policy="native-v1"><body></body></html>',js:'void "google-only";',css:'body{}'}}};
 for(const mismatch of ['acl','schema','source','args','private_acl','owner','settings','callable','definer']){
  altered=mismatch;
  await assert.rejects(openPrivateStaffDisplayFunction({...valid,Pool:DisplayPool}),/CAPABILITY_INVALID/);
 }
 assert.equal(closed,9);
 altered=undefined;
 const staffDisplayFunctionPool=await openPrivateStaffDisplayFunction({...valid,Pool:DisplayPool});
 await assert.rejects(createPrivateHandler({...config,staffDisplayFunctionPool:pools.operational}),/CONFIG_INVALID/);
 await assert.rejects(createPrivateHandler({...config,staffDisplayFunctionPool,pools:{...pools,operational:staffDisplayFunctionPool}}),/CONFIG_INVALID/);
 await assert.rejects(createPrivateHandler({...config,staffDisplayFunctionPool,pools:{...pools,operational:{query:async()=>({rows:[{database:'nextos_migration_other'}]})}}}),/CONFIG_INVALID/);
 const route=await createPrivateHandler({...config,staffDisplayFunctionPool});
 async function call(url,operation){
  const result={};
  await route({url,method:operation?'POST':'GET',headers:{host,origin,'content-type':'application/json',
   cookie:'__Host-nextos_staff='+'A'.repeat(43)},socket:{encrypted:true},resume(){},
   async* iterator(){yield Buffer.from(JSON.stringify({operation,empresaId:company.id}));}},
   {writeHead(status){result.status=status;this.headersSent=true;},end(body){result.body=JSON.parse(body);}});
  return result;
 }
 assert.deepEqual(await call('/auth/providers'),{status:200,body:{providers:['google']}});
 assert.deepEqual(calls,[]);
 const r=await call('/api/v1/native/authorized-data','list_access_profiles');
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.deepEqual(calls,['display']);
 assert.equal(r.body.profiles[0].nome,'Revisado');
 assert.equal(r.body.profiles[0].displayNameRevision,1);
});
