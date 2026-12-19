import {NEXTOS_MODULES,PLAN_MAX_MODULES,canAccessModule,canPerform} from '../../base44/shared/nextos-access.ts';
import {openNativeOperationalPolicy} from './native-operational-policy.mjs';

const plain=value=>value!==null&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype;
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(value);
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const validPlan=value=>typeof value==='string'&&Object.hasOwn(PLAN_MAX_MODULES,value);
const modules=new Set(NEXTOS_MODULES);
const scopedRules=Object.freeze({
 'agenda.internal.create':Object.freeze({module:'tarefas',action:'create',resource:'Agenda',roles:['admin','operations']}),
 'contract.internal_note':Object.freeze({module:'contratos',action:'update',resource:'Contrato',roles:['admin']}),
});
const roleByMembership=Object.freeze({admin:'admin',operations:'producao'});
const denied=reason=>Object.freeze({eligible:false,reason});

// Candidate-only evidence gate. reviewedWorkspace and the public key come
// from independent trusted deployment review, never from a request or grant.
// Inputs must be canonical rows read together under the existing scoped DB
// session. This does not authenticate a session or authorize any write directly.
export function createNativeOperationalEligibility({reviewedWorkspace,envelope,verifyKey,origin,database,now}={}){
 if(!plain(reviewedWorkspace)||Object.keys(reviewedWorkspace).length!==2||
    !Object.hasOwn(reviewedWorkspace,'companyId')||!Object.hasOwn(reviewedWorkspace,'plan')||
    !validId(reviewedWorkspace.companyId)||!validPlan(reviewedWorkspace.plan))
  throw Error('NATIVE_REVIEWED_WORKSPACE_INCOMPLETE');
 const {companyId,plan}=reviewedWorkspace;
 const signed=openNativeOperationalPolicy({envelope,verifyKey,origin,database,now});
 return input=>{
  if(!plain(input))return denied('incomplete_review_evidence');
  const {operation,company,companyReadReady,identity,membership,profile,profileDigest,operationGate}=input;
  if(typeof operation!=='string'||!Object.hasOwn(scopedRules,operation))return denied('unreviewed_operation');
  const rule=scopedRules[operation];
  if(![company,identity,membership,profile].every(plain)||
     company.id!==companyId||membership.company_id!==companyId||profile.empresa_id!==companyId||
     !validId(identity.id)||membership.identity_id!==identity.id||profile.user_id!==identity.id||!validId(profile.id))
   return denied('scope_mismatch');
  if(!validPlan(company.plano)||company.plano!==plan)return denied('plan_not_reviewed');
  if(companyReadReady!==true||company.status!=='ativa'||company.arquivado!==false||
     identity.enabled!==true||membership.enabled!==true||profile.status!=='ativo'||profile.arquivado!==false)
   return denied('inactive_scope');
  if(typeof identity.email!=='string'||!identity.email||profile.email_normalizado!==identity.email||
     !rule.roles.includes(membership.role)||profile.papel!==roleByMembership[membership.role])
   return denied('identity_or_role_mismatch');
  if(!Array.isArray(profile.modulos_habilitados)||profile.modulos_habilitados.some(module=>!modules.has(module)))
   return denied('module_not_available');
  const effective={...profile,empresa_plano:plan,empresa_is_plataforma:company.is_plataforma===true};
  if(!canAccessModule(effective,rule.module)||!canPerform(effective,rule.action,rule.resource)||
     (rule.resource==='Agenda'&&!canPerform(effective,'read','Projeto')))
   return denied('module_not_available');
  // A scoped pilot may coexist only with the existing explicitly closed broad gate.
  if(!plain(operationGate)||operationGate.company_id!==companyId||operationGate.write_ready!==false||
     (rule.resource==='Contrato'?operationGate.resource!=='Contrato':Object.hasOwn(operationGate,'resource')))
   return denied('missing_scoped_gate');
  // PostgreSQL emits the digest of the canonical JSONB profile, not browser JSON.
  const grant=signed.lookup({companyId,identityId:identity.id,profileId:profile.id,role:profile.papel,operation});
  if(!digest(profileDigest)||!grant||profileDigest!==grant.profileDigest)return denied('signed_review_not_current');
  return Object.freeze({eligible:true,reason:'scoped_review_verified'});
 };
}
