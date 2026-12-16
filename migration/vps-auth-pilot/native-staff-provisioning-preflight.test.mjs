import assert from 'node:assert/strict';
import test from 'node:test';
import {preflightSingleStaff} from './native-staff-provisioning-preflight.mjs';

function source(){
 return {
  companies:[{id:'org-A',status:'ativa',arquivado:false,plano:'interno',is_plataforma:true}],
  users:[{id:'staff-A',role:'user',email:'fixture-a@example.com'}],
  accessProfiles:[{id:'profile-A',empresa_id:'org-A',user_id:'staff-A',email_normalizado:'fixture-a@example.com',
   papel:'producao',status:'ativo',arquivado:false,modulos_habilitados:['pecas','tarefas'],
   categorias_responsabilidade:['edicao','gravacao']}],
 };
}
const fixture=()=>({historical:source(),current:source(),expectedCounts:{historical:1,current:1},
 selection:{companyId:'org-A',userId:'staff-A',profileId:'profile-A'},targetIdentities:[]});

test('plans only one disabled scoped identity; preserves categories and modules, not a credential or invitation',()=>{
 const input=fixture();
 const result=preflightSingleStaff(input);
 assert.equal(result.identity.enabled,false);
 assert.deepEqual(result.membership,{identity_id:'staff-A',company_id:'org-A',role:'operations',enabled:false});
 assert.deepEqual(result.sourceProfileAcl.categorias_responsabilidade,['edicao','gravacao']);
 assert.deepEqual(result.sourceProfileAcl.modulos_habilitados,['pecas','tarefas']);
 assert.deepEqual(result.candidateReadGrants,{projects:true,clients:false});
 assert.deepEqual(input,fixture());
 assert.equal(result.status,'disabled_candidate_only');
 assert.equal(/password|issuer|subject|invite/i.test(JSON.stringify(result)),false);
});

test('never resolves selected identity by email when source IDs do not match',()=>{
 const input=fixture();input.selection.userId='other-user';
 assert.throws(()=>preflightSingleStaff(input),/not_eligible_by_source_id/);
});
test('rejects stale company policy and category/module changes instead of granting defaults',()=>{
 for(const mutate of [
   s=>s.companies[0].is_plataforma=false,
   s=>s.accessProfiles[0].categorias_responsabilidade=['programacao'],
   s=>s.accessProfiles[0].modulos_habilitados=['pecas'],
 ]){
  const input=fixture();mutate(input.current);
  assert.throws(()=>preflightSingleStaff(input),/source_acl_changed/);
 }
});
test('rejects missing, malformed, duplicate or unknown categories',()=>{
 for(const bad of [undefined,null,['unknown'],['edicao','edicao']]){
  const input=fixture();input.current.accessProfiles[0].categorias_responsabilidade=bad;
  assert.throws(()=>preflightSingleStaff(input),/invalid_acl/);
 }
});
test('refuses active destination ID or email collisions rather than linking or restoring',()=>{
 for(const [id,email] of [['staff-A','other@example.com'],['other','Fixture-a@example.com']]){
  const input=fixture();input.targetIdentities=[{id,email}];
  assert.throws(()=>preflightSingleStaff(input),/target_identity_exists/);
 }
});
test('never stages administrative roles or identities',()=>{
 for(const [update,error] of [
  [s=>s.accessProfiles[0].papel='admin',/administrative_profile_not_supported/],
  [s=>s.users[0].role='admin',/administrative_identity_not_supported/],
 ]){
  const input=fixture();update(input.historical);update(input.current);
  assert.throws(()=>preflightSingleStaff(input),error);
 }
});
test('does not elevate inactive profiles, cross-tenant identity or incomplete source manifests',()=>{
 const disabled=fixture();disabled.current.accessProfiles[0].status='revogado';
 assert.throws(()=>preflightSingleStaff(disabled),/not_eligible_by_source_id/);
 const cross=fixture();cross.current.companies.push({...cross.current.companies[0],id:'org-B'});
 cross.current.accessProfiles.push({...cross.current.accessProfiles[0],id:'profile-B',empresa_id:'org-B'});
 cross.expectedCounts.current=2;
 assert.throws(()=>preflightSingleStaff(cross),/multi_company_identity_not_supported/);
 const truncated=fixture();truncated.expectedCounts.current=2;
 assert.throws(()=>preflightSingleStaff(truncated),/invalid_snapshot/);
});
