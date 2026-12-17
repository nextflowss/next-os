import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,writeFile,symlink,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {checkDisabledStaffPair,stageDisabledStaffPair} from './native-staff-disabled-stage.mjs';
import {privateConnection,privateJson} from './native-staff-disabled-pair-cli.mjs';

const database='nextos_migration_staffpairqa';
const company={id:'org-A',status:'ativa',arquivado:false,plano:'interno',is_plataforma:true};
const roles={principal:'admin',production:'user'};
function pair(){
 const snapshot=()=>({companies:[{...company}],users:Object.entries(roles).map(([id,role])=>({id,role,email:id+'@example.invalid'})),
  accessProfiles:Object.keys(roles).map(id=>({id:'legacy-'+id,empresa_id:company.id,user_id:id,
   email_normalizado:id+'@example.invalid',papel:'admin',status:'ativo',arquivado:false,
   modulos_habilitados:['pecas','tarefas','financeiro','usuarios'],categorias_responsabilidade:['edicao','gravacao']}))});
 const entry=(userId,decision)=>{
  const selection={companyId:company.id,userId,profileId:'legacy-'+userId};
  return {selection,review:{...selection,reviewRef:'reviewed-'+userId,...decision}};
 };
 return {historical:snapshot(),current:snapshot(),expectedCounts:{historical:2,current:2},
  principal:entry('principal',{expectedAuthority:'platform_principal'}),
  production:entry('production',{destinationRole:'producao'})};
}
function db({actual=database,inventory=[],failAt=0,connection=false}={}){
 const calls=[],committed=[];let pending=[],opened=0;
 return {calls,committed,get opened(){return opened;},pool:{async connect(){
  opened++;if(connection)throw Error('sensitive-example');
  return {async query(sql,params=[]){
   calls.push(sql);
   if(sql.startsWith('SELECT current_database'))return {rows:[{name:actual}]};
   if(sql.startsWith('SELECT id,email'))return {rows:inventory};
   if(sql.startsWith('SELECT payload'))return {rows:[{payload:company}]};
   if(sql.startsWith('INSERT')){
    if(pending.length+1===failAt)return {rowCount:0};
    pending.push({sql,params});return {rowCount:1};
   }
   if(sql==='COMMIT')committed.push(...pending.splice(0));
   if(sql==='ROLLBACK')pending=[];
   return {rowCount:0};
  },release(){}};}}};
}
const run=(f,reviewed=pair())=>stageDisabledStaffPair({pool:f.pool,expectedDatabase:database,reviewed});

test('pair check verifies two distinct nominal decisions but does not claim destination or grant readiness',()=>{
 const reviewed=pair();
 assert.deepEqual(checkDisabledStaffPair(reviewed),{status:'sources_valid_destination_unchecked',profiles:2});
 reviewed.production.review.reviewRef=reviewed.principal.review.reviewRef;
 assert.throws(()=>checkDisabledStaffPair(reviewed),/STAFF_PAIR_INPUT_INVALID/);
});
test('one transaction stages just the two disabled roles without credential, invitation or principal grant',async()=>{
 const f=db();
 const result=await run(f);
 assert.deepEqual(result,{status:'staged_disabled_pair',identityRows:2,membershipRows:2,profileRows:2,invitationRows:0});
 assert.deepEqual(f.committed.filter(x=>x.sql.includes('INSERT INTO nextos_auth.membership')).map(x=>x.params),
  [['principal',company.id,'admin'],['production',company.id,'operations']]);
 assert.ok(f.committed.filter(x=>x.sql.includes('nextos_auth.')).every(x=>/false/.test(x.sql)));
 const profiles=f.committed.filter(x=>x.sql.includes('operational_profile')).map(x=>JSON.parse(x.params[3]));
 assert.deepEqual(profiles.map(p=>p.papel),['admin','producao']);
 assert.deepEqual(profiles[1].modulos_habilitados,['pecas','tarefas']);
 assert.ok(f.calls.every(x=>!/(invite|invitation|federated_identity|principal_grant|session)/.test(x)));
 assert.equal(f.calls.filter(x=>x==='COMMIT').length,1);
 assert.equal(f.calls[0],'BEGIN ISOLATION LEVEL SERIALIZABLE');
});
test('changed source refuses before connecting, including attempts to stage the first profile only',async()=>{
 const f=db(),reviewed=pair();
 reviewed.current.accessProfiles[1].categorias_responsabilidade=[];
 await assert.rejects(run(f,reviewed),/source_acl_changed/);
 assert.equal(f.opened,0);
});
test('live inventory includes disabled collisions, and a late second-account collision rolls back the first',async()=>{
 const f=db({inventory:[{id:'production',email:'existing@example.invalid'}]});
 await assert.rejects(run(f),/target_identity_exists/);
 assert.equal(f.committed.length,0);
 assert.equal(f.calls.at(-1),'ROLLBACK');
 const g=db({failAt:6});
 await assert.rejects(run(g),/STAFF_STAGE_CONFLICT/);
 assert.equal(g.committed.length,0);
 assert.equal(g.calls.at(-1),'ROLLBACK');
});
test('the live database and connection must be confirmed; raw DB errors do not escape',async()=>{
 const f=db({actual:'elsewhere'}),g=db({connection:true});
 await assert.rejects(run(f),/STAFF_STAGE_DATABASE_NOT_APPROVED/);
 assert.equal(f.committed.length,0);
 await assert.rejects(run(g),/STAFF_STAGE_CONNECTION_UNAVAILABLE/);
 const config={database,user:'fixture_operator',password:'a'.repeat(64)};
 assert.equal(privateConnection(config).host,'/run/nextos/postgres');
 for(const update of [{database:'nextos_prod'},{user:'nextos_app_auth'},{host:'localhost'},{password:'bad'}])
  assert.throws(()=>privateConnection({...config,...update}),/STAFF_PAIR_ISOLATED_OPERATOR_REQUIRED/);
});
test('checked inputs must be regular private files, not symlinks or files shared with another user',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'nextos-pair-fixture-'));
 try{
  const safe=join(dir,'safe.json'),link=join(dir,'link.json'),shared=join(dir,'shared.json');
  await writeFile(safe,'{"fixture":true}',{mode:0o600});
  await symlink(safe,link);
  await writeFile(shared,'{"fixture":true}',{mode:0o644});
  assert.deepEqual(await privateJson(safe,100),{fixture:true});
  for(const path of [link,shared,'safe.json'])await assert.rejects(privateJson(path,100),/STAFF_PAIR_PRIVATE_FILE_REQUIRED/);
  await assert.rejects(privateJson(safe,5),/STAFF_PAIR_PRIVATE_FILE_REQUIRED/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
