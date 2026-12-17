import test from 'node:test';
import assert from 'node:assert/strict';
import {preflightPlatformStaffHold,preflightSingleStaffStage} from './native-staff-provisioning-preflight.mjs';
import {stagePlatformStaffHold} from './native-platform-staff-hold.mjs';

function sample(role='user'){
 const company={id:'org-A',plano:'interno',status:'ativa',arquivado:false,is_plataforma:true};
 const snapshot=()=>({companies:[{...company}],users:[{id:'staff-A',role,email:'fixture-a@example.com'}],
  accessProfiles:[{id:'profile-A',empresa_id:'org-A',user_id:'staff-A',email_normalizado:'fixture-a@example.com',
   papel:'admin',status:'ativo',arquivado:false,modulos_habilitados:['trabalhos','projetos'],
   categorias_responsabilidade:['edicao']}]});
 return {source:{historical:snapshot(),current:snapshot(),selection:{companyId:'org-A',userId:'staff-A',profileId:'profile-A'},
  targetIdentities:[],expectedCounts:{historical:1,current:1}},review:{reviewRef:'approval-A',
   expectedAuthority:role==='admin'?'platform_principal':'platform_company_admin'}};
}
test('preserves distinct platform approvals without credentials or effective grants',()=>{
 for(const role of ['user','admin']){
  const fixture=sample(role), result=preflightPlatformStaffHold(fixture);
  assert.equal(result.platformAuthority,fixture.review.expectedAuthority);
  assert.equal(result.sourceNativeRole,role);
  assert.equal(result.status,'held_no_auth');
  assert.deepEqual(result.modules,['projetos','trabalhos']);
  assert.deepEqual(result.categories,['edicao']);
  assert.equal(JSON.stringify(result).includes('example.com'),false);
  assert.throws(()=>preflightSingleStaffStage(fixture.source),/platform_admin_not_supported|administrative_identity_not_supported/);
 }
});
test('requires a matching private review and matching source identifiers',()=>{
 const wrong=sample();wrong.review.expectedAuthority='platform_principal';
 assert.throws(()=>preflightPlatformStaffHold(wrong),/platform_authority_mismatch/);
 const missing=sample();delete missing.review;
 assert.throws(()=>preflightPlatformStaffHold(missing),/platform_authority_review_required/);
 const id=sample();id.source.selection.userId='another';
 assert.throws(()=>preflightPlatformStaffHold(id),/not_eligible_by_source_id/);
});
test('rejects changed native role, permission scope, revoked source and existing identity',()=>{
 for(const mutate of [
  f=>f.source.current.users[0].role='admin',
  f=>f.source.current.accessProfiles[0].categorias_responsabilidade=[],
  f=>f.source.current.accessProfiles[0].status='revogado',
  f=>f.source.targetIdentities.push({id:'other',email:'fixture-a@example.com'}),
 ]){
  const fixture=sample();mutate(fixture);
  assert.throws(()=>preflightPlatformStaffHold(fixture));
 }
});
function db({actual='nextos_migration_fixture',identity=0,ins=1}={}){
 const queries=[];
 const pool={async connect(){return {async query(q,params=[]){
  queries.push({q,params});if(q.includes('current_database'))return {rows:[{name:actual}]};
  if(q.startsWith('SELECT payload'))return {rows:[{payload:{id:'org-A',status:'ativa',arquivado:false,is_plataforma:true,plano:'interno'}}]};
  if(q.startsWith('SELECT count'))return {rows:[{n:identity}]};
  return {rowCount:ins};
 },release(){}};}};
 return {pool,queries};
}
test('writes exactly one private hold, not any active service table',async()=>{
 const {pool,queries}=db();
 assert.deepEqual(await stagePlatformStaffHold({...sample('admin'),pool,expectedDatabase:'nextos_migration_fixture'}),
  {status:'held_only',holdRows:1,identityRows:0,grants:0,invites:0});
 const insert=queries.filter(q=>q.q.startsWith('INSERT'));
 assert.equal(insert.length,1);assert.match(insert[0].q,/nextos_migration_review\.platform_staff_hold/);
 assert.deepEqual(insert[0].params.slice(3,6),['admin','admin','platform_principal']);
 assert.equal(JSON.stringify(queries).includes('example.com'),false);
 assert.equal(queries.at(-1).q,'COMMIT');
});
test('wrong target, existing identity and duplicate hold roll back without activating anything',async()=>{
 for(const scenario of [{actual:'nextos_live'},{identity:1},{ins:0}]){
  const {pool,queries}=db(scenario);
  await assert.rejects(stagePlatformStaffHold({...sample(),pool,expectedDatabase:'nextos_migration_fixture'}),
   /PLATFORM_HOLD_DATABASE_NOT_APPROVED|PLATFORM_HOLD_CONFLICT/);
  assert.equal(queries.at(-1).q,'ROLLBACK');
  assert.equal(queries.some(x=>/(?:UPDATE|INSERT INTO) nextos_auth/.test(x.q)),false);
 }
});
