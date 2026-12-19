import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import {createNativeOperationalService} from './native-operational-service.mjs';
import {openNativeOperationalPolicy} from './native-operational-policy.mjs';

const tenant='tenant-a',id='actor',profileId='profile-a',profileDigest='a'.repeat(64);
const token='T'.repeat(43),startsAt=1800000000,expiresAt=startsAt+3600;
const origin='https://www.nextflowss.com',database='nextos_migration_p0_20261216';
const company={id:tenant,status:'ativa',arquivado:false,plano:'business'};
const profile={id:profileId,empresa_id:tenant,user_id:id,email_normalizado:'admin@example.invalid',
 status:'ativo',arquivado:false,papel:'admin',modulos_habilitados:['contratos'],categorias_responsabilidade:[]};
const contract={id:'contract',empresa_id:tenant,cliente_id:'client',status_contrato:'ativo',arquivado:false,observacoes:'original'};
const read={operation:'get_contract_internal_note',empresaId:tenant,id:'contract'};
const write={...read,operation:'update_contract_internal_note',commandId:randomUUID(),expectedRevision:'1',note:'changed'};
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const payload=Buffer.from(JSON.stringify({version:1,origin,database,startsAt,expiresAt,
 grants:[{companyId:tenant,identityId:id,profileId,profileDigest,role:'admin',operation:'contract.internal_note'}]}));
const sig=sign(null,Buffer.concat([Buffer.from('nextos.native-operational-policy.v1\0'),payload]),privateKey);
function harness({whileWaiting,duringFence}={}){
 const effects=[];
 let current=startsAt,validSession=true,archived=false,currentPlan=company.plano;
 const hasPlanFence=(sql,args)=>sql.includes("c.payload->>'plano'=$5")&&args[4]===currentPlan;
 const operationalPolicy=openNativeOperationalPolicy({envelope:{payload:payload.toString('base64url'),signature:sig.toString('base64url')},verifyKey:publicKey.export({format:'pem',type:'spki'}).toString(),origin,database,now:()=>current*1000});
 const service=createNativeOperationalService({key:Buffer.alloc(32,7),record:async()=>{},operationalPolicy,withTransaction:fn=>fn({query:async(sql,args)=>{
  if(sql.includes('nextos_auth.session')){
   effects.push('scope');
   return {rows:validSession?[{id,email:profile.email_normalizado,role:'admin',company:{...company,plano:currentPlan},profile,manualTaskReady:false}]:[]};
  }
  if(sql.includes('pg_advisory_xact_lock')){
   assert.deepEqual(args,[tenant]);effects.push('lock');
   // Represent committed changes while the request waits for the same
   // company lock that CRM holds. SQL ordering/rechecks are exercised
   // here; independent real connections are a separate rollout test.
   if(whileWaiting==='archive')archived=true;
   if(whileWaiting==='session')validSession=false;
   if(whileWaiting==='expiry')current=expiresAt;
   if(whileWaiting==='plan')currentPlan='start';
   return {rows:[]};
  }
  if(sql.includes('FROM nextos_native.module_lifecycle_gate')){
   effects.push('fence');
   if(duringFence==='plan')currentPlan='start';
   return {rows:hasPlanFence(sql,args)?[{}]:[]};
  }
  if(sql.includes("resource='Contrato'")&&sql.includes('SELECT payload')){
   effects.push(sql.endsWith('FOR UPDATE')?'contract-lock':'contract-read');
   return {rows:[{payload:contract,revision:'1'}]};
  }
  if(sql.includes('JOIN nextos_read_model.client_summary')){
   effects.push('client');return {rows:archived?[]:[{}]};
  }
  assert.fail('Unexpected SQL side effect: '+sql.split('\n')[0]);
 }})});
 return {effects,call:body=>service({token,body})};
}
test('CRM archive completed while write queued denies contract note before its receipt',async()=>{
 const {call,effects}=harness({whileWaiting:'archive'});
 assert.equal((await call(write)).status,409);
 assert.deepEqual(effects,['scope','lock','scope','fence','contract-lock','client']);
});
test('session revocation and policy expiry are rechecked after company lock',async()=>{
 for(const [whileWaiting,status] of [['session',403],['expiry',503],['plan',403]]){
  const {call,effects}=harness({whileWaiting});
  assert.equal((await call(write)).status,status);
  assert.deepEqual(effects,['scope','lock','scope']);
 }
});
test('reading a contract note does not acquire the company write lock',async()=>{
 const {call,effects}=harness({whileWaiting:'archive'});
 const response=await call(read);
 assert.equal(response.status,200);assert.equal((await response.json()).record.observacoes,'original');
 assert.deepEqual(effects,['scope','fence','contract-read','client']);
});

test('a committed plan change after the scoped lookup stops the note at the authoritative fence',async()=>{
 const {call,effects}=harness({duringFence:'plan'});
 assert.equal((await call(write)).status,503);
 assert.deepEqual(effects,['scope','lock','scope','fence']);
});
