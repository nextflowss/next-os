import {test} from 'node:test';
import assert from 'node:assert/strict';
import {previewStaffMembership} from './staff-membership-preview.mjs';

const row=(changes={})=>({id:'p1',empresa_id:'a',user_id:'u1',email_normalizado:'team@example.invalid',status:'ativo',
 papel:'producao',modulos_habilitados:'["financeiro","tarefas"]',arquivado:'false',...changes});
const report=(profiles,companies=[{id:'a',status:'ativa',plano:'start',arquivado:'false'}])=>previewStaffMembership({
 companies,users:[{id:'u1',email:' TEAM@example.invalid ',role:'admin'}],accessProfiles:profiles,expectedProfileCount:profiles.length
});

test('legacy Produção gets Projetos, cannot become tenant admin, remains disabled',()=>{
 const result=report([row()]);
 assert.deepEqual(result.candidates,[{sourceUserId:'u1',companyId:'a',role:'operations',projectsRead:true,enabled:false}]);
 assert.equal(result.stats.eligible,1);
 assert.equal(JSON.stringify(result).includes('@'),false);
});
test('tenant admin without the module is not granted Projetos',()=>{
 const result=report([row({papel:'admin'})]);
 assert.equal(result.candidates[0].role,'admin');
 assert.equal(result.candidates[0].projectsRead,false);
});
test('revoked, invited, archived and suspended profiles never become candidates',()=>{
 for(const overrides of [{status:'revogado'},{status:'convidado'},{status:'suspenso'},{arquivado:true}]){
  const r=report([row(overrides)]);assert.equal(r.candidates.length,0);assert.equal(r.stats.excluded,1);
 }
});
test('ambiguous email or identity and moved workspace fail closed',()=>{
 const dup=report([row(),row({id:'p2',user_id:'else',status:'convidado'})]);
 assert.equal(dup.candidates.length,0);assert.equal(dup.stats.reasons.ambiguous_membership,1);
 const idDup=report([row(),row({id:'p2',email_normalizado:'other@example.invalid',status:'suspenso'})]);
 assert.equal(idDup.candidates.length,0);
 for(const overrides of [{user_id:'missing'},{email_normalizado:'other@example.invalid'},{empresa_id:'b'}])
  assert.equal(report([row(overrides)]).candidates.length,0);
});
test('suspended company, unknown plan and malformed module metadata do not bootstrap',()=>{
 const company={id:'a',status:'ativa',plano:'business',arquivado:false};
 assert.equal(report([row()],[{...company,status:'suspensa'}]).candidates.length,0);
 assert.equal(report([row()],[{...company,plano:'desconhecido'}]).candidates.length,0);
 assert.equal(report([row({modulos_habilitados:'invalid'})],[company]).candidates.length,0);
 assert.equal(report([row({arquivado:''})],[company]).candidates.length,0);
});

test('CRM preview derives the grant only from the existing active module and plan',()=>{
 const profile=row({papel:'comercial',modulos_habilitados:['clientes']});
 const opts={companies:[{id:'a',status:'ativa',plano:'start',arquivado:false}],users:[{id:'u1',email:'team@example.invalid'}],accessProfiles:[profile],expectedProfileCount:1,includeClients:true};
 const allowed=previewStaffMembership(opts);
 assert.equal(allowed.candidates[0].clientsRead,true);
 assert.equal(allowed.candidates[0].enabled,false);
 assert.equal(allowed.stats.clients,1);
 const denied=previewStaffMembership({...opts,accessProfiles:[{...profile,papel:'admin',modulos_habilitados:['projetos']}]});
 assert.equal(denied.candidates[0].clientsRead,false);
});
