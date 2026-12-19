import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {createNativeOperationalEligibility} from './native-operational-eligibility.mjs';

const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const verifyKey=publicKey.export({format:'pem',type:'spki'}).toString();
const prefix=Buffer.from('nextos.native-operational-policy.v1\0');
const origin='https://www.nextflowss.com',database='nextos_migration_p0_20261216',startsAt=1800000000;
const companyId='tenant-a',contract='contract.internal_note',agenda='agenda.internal.create';
const grants=[
 {companyId,identityId:'staff-admin',profileId:'profile-admin',profileDigest:'1'.repeat(64),role:'admin',operation:contract},
 {companyId,identityId:'staff-admin',profileId:'profile-admin',profileDigest:'1'.repeat(64),role:'admin',operation:agenda},
 {companyId,identityId:'staff-production',profileId:'profile-production',profileDigest:'2'.repeat(64),role:'producao',operation:agenda},
];
const payload=Buffer.from(JSON.stringify({version:1,origin,database,startsAt,expiresAt:startsAt+3600,grants}));
const envelope={payload:payload.toString('base64url'),signature:sign(null,Buffer.concat([prefix,payload]),privateKey).toString('base64url')};
const open=(opts={})=>createNativeOperationalEligibility({
 reviewedWorkspace:{companyId,plan:'business'},envelope,verifyKey,origin,database,
 now:()=>startsAt*1000,...opts,
});
function specimen(g=grants[0],plan='business'){
 const email=g.identityId+'@example.invalid';
 return {operation:g.operation,company:{id:companyId,plano:plan,arquivado:false,status:'ativa',is_plataforma:false},
  companyReadReady:true,identity:{id:g.identityId,email,enabled:true},
  membership:{company_id:companyId,identity_id:g.identityId,enabled:true,role:g.role==='admin'?'admin':'operations'},
  profile:{id:g.profileId,empresa_id:companyId,user_id:g.identityId,email_normalizado:email,
   papel:g.role,status:'ativo',arquivado:false,modulos_habilitados:g.role==='admin'?['contratos','tarefas','projetos']:['tarefas','projetos']},
  profileDigest:g.profileDigest,operationGate:{company_id:companyId,write_ready:false,...(g.operation===contract?{resource:'Contrato'}:{})}};
}
const denied=(decision,reason)=>assert.deepEqual(decision,{eligible:false,reason});

test('each existing signed operation matches its exact canonical tenant, staff role, module and closed rollout gate',()=>{
 const check=open();
 for(const grant of grants)assert.deepEqual(check(specimen(grant)),{eligible:true,reason:'scoped_review_verified'});
 for(const g of grants){
  const input=specimen(g);
  assert.equal(Object.isFrozen(check(input)),true);
  for(const plan of ['start','pro','pro_max','interno'])
   assert.deepEqual(open({reviewedWorkspace:{companyId,plan}})(specimen(g,plan)),{eligible:true,reason:'scoped_review_verified'});
 }
});

test('missing, unknown and broad action names cannot acquire rights from profile metadata',()=>{
 const check=open(), input=specimen();
 for(const operation of [undefined,null,'finance.settle','contract.save','agenda.external.create','constructor','*'])
  denied(check({...input,operation}),'unreviewed_operation');
 for(const arg of [undefined,null,[],42])denied(check(arg),'incomplete_review_evidence');
 for(const operationGate of [undefined,{},{
  company_id:companyId,write_ready:true,resource:'Contrato'
 },{company_id:companyId,write_ready:false,resource:'Tarefa'},{company_id:'other',write_ready:false,resource:'Contrato'}])
  denied(check({...input,operationGate}),'missing_scoped_gate');
 const staff=specimen(grants[2]);
 denied(check({...staff,operationGate:input.operationGate}),'missing_scoped_gate');
});

test('cross-company, wrong identities, unreconciled and revoked staff fail closed before signature eligibility',()=>{
 const check=open(),input=specimen();
 denied(check({...input,company:{...input.company,id:'other'}}),'scope_mismatch');
 denied(check({...input,membership:{...input.membership,company_id:'other'}}),'scope_mismatch');
 denied(check({...input,profile:{...input.profile,empresa_id:'other'}}),'scope_mismatch');
 denied(check({...input,identity:{...input.identity,id:'other'}}),'scope_mismatch');
 denied(check({...input,companyReadReady:false}),'inactive_scope');
 denied(check({...input,company:{...input.company,status:'suspensa'}}),'inactive_scope');
 denied(check({...input,company:{...input.company,arquivado:true}}),'inactive_scope');
 denied(check({...input,identity:{...input.identity,enabled:false}}),'inactive_scope');
 denied(check({...input,membership:{...input.membership,enabled:false}}),'inactive_scope');
 for(const status of ['convidado','revogado','suspenso'])denied(check({...input,profile:{...input.profile,status}}),'inactive_scope');
 denied(check({...input,profile:{...input.profile,arquivado:true}}),'inactive_scope');
 denied(check({...input,identity:{...input.identity,email:'other@example.invalid'}}),'identity_or_role_mismatch');
 denied(check({...input,membership:{...input.membership,role:'operations'}}),'identity_or_role_mismatch');
 denied(check({...input,profile:{...input.profile,papel:'producao'}}),'identity_or_role_mismatch');
});

test('a plan change needs renewed review; ineligible or different modules cannot imply a grant',()=>{
 const check=open(),input=specimen();
 for(const plan of ['start','pro','pro_max','interno','constructor','other',null,undefined])
  denied(check({...input,company:{...input.company,plano:plan}}),'plan_not_reviewed');
 for(const modulos_habilitados of [[],['financeiro'],['contratos','unknown'],'contratos',null])
  denied(check({...input,profile:{...input.profile,modulos_habilitados}}),'module_not_available');
 const staff=specimen(grants[2]);
 denied(check({...staff,profile:{...staff.profile,modulos_habilitados:['hoje','projetos']}}),'module_not_available');
 denied(check({...staff,operation:contract,operationGate:input.operationGate}),'identity_or_role_mismatch');
});

test('signature remains independent and profile changes and expiration are detected on each call',()=>{
 const options={reviewedWorkspace:{companyId,plan:'business'},verifyKey,origin,database};
 assert.throws(()=>createNativeOperationalEligibility(options),/NATIVE_OPERATIONAL_POLICY_INVALID/);
 const tampered={...envelope,signature:Buffer.alloc(64,0).toString('base64url')};
 assert.throws(()=>open({envelope:tampered}),/NATIVE_OPERATIONAL_POLICY_INVALID/);
 assert.throws(()=>open({reviewedWorkspace:{companyId,plan:'unknown'}}),/NATIVE_REVIEWED_WORKSPACE_INCOMPLETE/);
 assert.throws(()=>open({reviewedWorkspace:{companyId,plan:'business',allowAll:true}}),/NATIVE_REVIEWED_WORKSPACE_INCOMPLETE/);
 const mutableReview={companyId,plan:'business'};
 let now=startsAt*1000;
 const check=open({now:()=>now,reviewedWorkspace:mutableReview}),input=specimen();
 mutableReview.plan='start';
 for(const profileDigest of [undefined,'3'.repeat(64),'Z'.repeat(64)])
  denied(check({...input,profileDigest}),'signed_review_not_current');
 denied(check({...input,profile:{...input.profile,id:'another-profile'}}),'signed_review_not_current');
 assert.equal(check(input).eligible,true);
 now=(startsAt+3600)*1000;
 denied(check(input),'signed_review_not_current');
 now=(startsAt-1)*1000;
 denied(check(input),'signed_review_not_current');
});
