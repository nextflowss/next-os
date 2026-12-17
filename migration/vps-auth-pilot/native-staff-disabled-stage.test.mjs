import assert from 'node:assert/strict';
import test from 'node:test';
import {stageDisabledStaff} from './native-staff-disabled-stage.mjs';
import {createProtectedStaffEnrollment} from './native-staff-protected-enrollment.mjs';
const database='nextos_migration_staffqa';
function source(role='producao',platform=false){
 const snap=()=>({companies:[{id:'org-A',status:'ativa',arquivado:false,plano:'interno',is_plataforma:platform}],
  users:[{id:'source-A',role:'user',email:'fixture-staff@example.com'}],
  accessProfiles:[{id:'profile-A',empresa_id:'org-A',user_id:'source-A',email_normalizado:'fixture-staff@example.com',
   papel:role,status:'ativo',arquivado:false,modulos_habilitados:['pecas','tarefas'],
   categorias_responsabilidade:['edicao','gravacao']}]});
 return {historical:snap(),current:snap(),expectedCounts:{historical:1,current:1},
  selection:{companyId:'org-A',userId:'source-A',profileId:'profile-A'},targetIdentities:[]};
}
function fixturePool({dbName=database,platform=false,conflictAt='',errAt=''}={}){
 const calls=[];const persisted=[];let writes=[],released=null;
 return {calls,persisted,get released(){return released;},pool:{
  async connect(){return {
   async query(sql,params=[]){
    calls.push({sql,params});
    if(errAt&&sql.includes(errAt))throw Object.assign(new Error('private-error-details'),{detail:'sensitive-payload'});
    if(sql==='SELECT current_database() AS name')return {rows:[{name:dbName}]};
    if(sql.startsWith('SELECT payload'))return {rows:[{payload:{id:'org-A',status:'ativa',arquivado:false,plano:'interno',is_plataforma:platform}}]};
    if(sql.startsWith('INSERT')){
     if(conflictAt&&sql.includes(conflictAt))return {rowCount:0};
     writes.push({sql,params});return {rowCount:1};
    }
    if(sql==='ROLLBACK')writes=[];
    if(sql==='COMMIT'){persisted.push(...writes);writes=[];}
    return {rowCount:0};
   },
   release(arg){released=arg;},
  };},
 }};
}
test('four role mappings stage only a disabled tenant-scoped identity, membership and ACL projection',async()=>{
 for(const [legacy,native] of [['producao','operations'],['comercial','commercial'],['financeiro','finance'],['admin','admin']]){
  const f=fixturePool();
  assert.deepEqual(await stageDisabledStaff({pool:f.pool,expectedDatabase:database,source:source(legacy)}),
   {status:'staged_disabled',identityRows:1,membershipRows:1,profileRows:1,invitationRows:0});
  assert.deepEqual(f.calls.map(x=>x.sql.split(' ')[0]),['BEGIN','SELECT','SELECT','INSERT','INSERT','INSERT','COMMIT']);
  assert.equal(f.persisted.length,3);
  assert.match(f.persisted[0].sql,/false/);
  assert.match(f.persisted[0].params[2],/^scrypt[.]v1[.]/);
  assert.match(f.persisted[1].sql,/false/);
  assert.deepEqual(f.persisted[1].params,['source-A','org-A',native]);
  const p=JSON.parse(f.persisted[2].params[3]);
  assert.deepEqual(p.modulos_habilitados,['pecas','tarefas']);
  assert.deepEqual(p.categorias_responsabilidade,['edicao','gravacao']);
  assert.equal(p.papel,legacy);
  assert.equal(f.released,false);
 }
});
test('platform admin, legacy global admin and isolated DB mismatch do not stage',async()=>{
 const f=fixturePool({dbName:'wrong_database'});
 await assert.rejects(stageDisabledStaff({pool:f.pool,expectedDatabase:database,source:source('admin',true)}),/platform_admin_not_supported/);
 assert.equal(f.calls.length,0);
 const s=source('admin');s.historical.users[0].role='admin';s.current.users[0].role='admin';
 await assert.rejects(stageDisabledStaff({pool:f.pool,expectedDatabase:database,source:s}),/administrative_identity_not_supported/);
 await assert.rejects(stageDisabledStaff({pool:f.pool,expectedDatabase:database,source:source()}),/STAFF_STAGE_DATABASE_NOT_APPROVED/);
 assert.equal(f.persisted.length,0);assert.equal(f.calls.at(-1).sql,'ROLLBACK');
});
test('identity or profile conflict rolls back; DB errors do not expose source details',async()=>{
 for(const config of [{conflictAt:'nextos_auth.identity'},{conflictAt:'operational_profile'},{errAt:'operational_profile'}]){
  const f=fixturePool(config);
  await assert.rejects(stageDisabledStaff({pool:f.pool,expectedDatabase:database,source:source()}),
   error=>['STAFF_STAGE_CONFLICT','STAFF_STAGE_TRANSACTION_UNCONFIRMED'].includes(error.message));
  assert.equal(f.calls.at(-1).sql,'ROLLBACK');assert.equal(f.persisted.length,0);
 }
});
const args={identity:'source-A',company:'org-A',approvalRef:'a'.repeat(23)};
function fixtureEnrollment({proof,deliver=true,claim=true}={}){
 let reads=0;const calls=[],deliveries=[];
 const canonical={...args,status:'verified',channel:'private_verified',recipientRef:'b'.repeat(23),expiresAtMs:40000};
 const agent=createProtectedStaffEnrollment({now:()=>10000,
  pool:{async query(sql,params){
   calls.push({sql,params});
   if(sql.includes('revoke_'))return {rows:[{revoked:true}]};
   return {rows:[{expiry:new Date(Date.now()+600000)}]};
  }},
  approvalStore:{async findVerified(){reads++;return proof?proof(canonical,reads):canonical;},
   async claimDelivery(request){assert.equal(request.recipientRef,canonical.recipientRef);return claim;}},
  transport:{async deliverPrivate(payload){deliveries.push(payload);return deliver;}},
 });
 return {agent,calls,deliveries};
}
test('mismatched, expired or unverified private approval never executes issuer',async()=>{
 for(const fields of [{identity:'other'},{company:'org-B'},{expiresAtMs:10000},{channel:'email'},{status:'pending'}]){
  const f=fixtureEnrollment({proof:a=>({...a,...fields})});
  assert.deepEqual(await f.agent.issue(args),{status:'denied'});
  assert.equal(f.calls.length,0);assert.equal(f.deliveries.length,0);
 }
});
test('approved invitation reaches only its verified destination and never appears in the return',async()=>{
 const f=fixtureEnrollment();
 const result=await f.agent.issue(args);
 assert.equal(result.status,'delivered');
 assert.equal(f.deliveries.length,1);
 assert.equal(f.deliveries[0].recipientRef,'b'.repeat(23));
 assert.equal(JSON.stringify(result).includes(f.deliveries[0].code),false);
 assert.equal(JSON.stringify(f.calls).includes(f.deliveries[0].code),false);
});
test('rechecks approval at delivery; rotation or unconfirmed delivery revokes the receipt',async()=>{
 for(const opts of [{proof:(a,n)=>n===1?a:{...a,recipientRef:'c'.repeat(23)}},{deliver:false},{claim:false}]){
  const f=fixtureEnrollment(opts);
  const result=await f.agent.issue(args);
  assert.equal(result.status,'delivery_unconfirmed_revoked');
  assert.match(f.calls.at(-1).sql,/revoke_google_staff_invitation/);
  if(opts.proof||opts.claim===false)assert.equal(f.deliveries.length,0);
 }
});

const productionReview={companyId:'org-A',userId:'source-A',profileId:'profile-A',
 destinationRole:'producao',reviewRef:'fixture-reviewed-production-change'};

test('only the exactly reviewed tenant admin becomes a disabled, restricted Produção candidate',async()=>{
 const input=source('admin',true);
 for(const snap of [input.historical,input.current])
  snap.accessProfiles[0].modulos_habilitados.push('financeiro','contratos','usuarios','configuracoes','trabalhos');
 const original=structuredClone(input);
 const f=fixturePool({platform:true});
 const result=await stageDisabledStaff({pool:f.pool,expectedDatabase:database,source:input,productionReview});
 assert.equal(result.invitationRows,0);
 assert.equal(f.persisted.length,3);
 assert.deepEqual(f.persisted[1].params,['source-A','org-A','operations']);
 assert.match(f.persisted[1].sql,/false/);
 const payload=JSON.parse(f.persisted[2].params[3]);
 assert.equal(payload.papel,'producao');
 assert.deepEqual(payload.modulos_habilitados,['pecas','tarefas']);
 assert.deepEqual(payload.categorias_responsabilidade,['edicao','gravacao']);
 assert.deepEqual(input,original);
});

test('declines missing/mismatched review, platform principal, changed source ACL and an existing target',async()=>{
 for(const [make,review,error] of [
  [()=>source('admin',true),null,/production_scope_review_required/],
  [()=>source('admin',true),{...productionReview,userId:'other'},/production_scope_review_required/],
  [()=>source('admin',true),{...productionReview,destinationRole:'admin'},/production_scope_review_required/],
  [()=>{const s=source('admin',true);for(const x of [s.historical,s.current])x.users[0].role='admin';return s;},productionReview,/administrative_identity_not_supported/],
  [()=>{const s=source('admin',true);s.current.accessProfiles[0].modulos_habilitados=[];return s;},productionReview,/source_acl_changed/],
  [()=>{const s=source('admin',true);s.targetIdentities=[{id:'source-A',email:'fixture-existing@example.com'}];return s;},productionReview,/target_identity_exists/],
 ]){
  const f=fixturePool({platform:true});
  await assert.rejects(stageDisabledStaff({pool:f.pool,expectedDatabase:database,source:make(),productionReview:review}),error);
  assert.equal(f.calls.length,0);
 }
});

const principalReview={companyId:'org-A',userId:'source-A',profileId:'profile-A',
 expectedAuthority:'platform_principal',reviewRef:'fixture-reviewed-platform-principal'};
const principalSource=()=>{
 const s=source('admin',true);
 s.historical.users[0].role='admin';
 s.current.users[0].role='admin';
 return s;
};
test('stages only the reviewed legacy platform principal without issuing any principal authority or login',async()=>{
 const f=fixturePool({platform:true});
 const result=await stageDisabledStaff({pool:f.pool,expectedDatabase:database,source:principalSource(),principalReview});
 assert.deepEqual(result,{status:'staged_disabled',identityRows:1,membershipRows:1,profileRows:1,invitationRows:0});
 assert.equal(f.persisted.length,3);
 assert.match(f.persisted[0].sql,/false/);
 assert.match(f.persisted[1].sql,/false/);
 assert.equal(JSON.parse(f.persisted[2].params[3]).papel,'admin');
 assert.equal(f.calls.some(x=>x.sql.includes('nextos_platform')||x.sql.includes('federated_identity')),false);
});
test('rejects platform-company admins, mismatched or mixed reviews and changed source before writing',async()=>{
 const changed=principalSource();
 changed.current.accessProfiles[0].arquivado=true;
 const defaultDb={expectedDatabase:database};
 for(const [s,fields,error] of [
  [source('admin',true),{principalReview},/principal_stage_source_is_not_principal/],
  [principalSource(),{principalReview:{...principalReview,profileId:'other'}},/principal_stage_review_required/],
  [principalSource(),{principalReview,productionReview},/STAFF_STAGE_AMBIGUOUS_REVIEW/],
  [changed,{principalReview},/not_eligible_by_source_id/],
 ]){
  const f=fixturePool({platform:true});
  await assert.rejects(stageDisabledStaff({...defaultDb,pool:f.pool,source:s,...fields}),error);
  assert.equal(f.calls.length,0);
 }
});
