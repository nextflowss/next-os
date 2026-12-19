import test from 'node:test';
import assert from 'node:assert/strict';
import {initializeNativeThreeStageCycle} from './native-three-stage-cycle.mjs';
const scope={company:{id:'company1',plano:'Business',is_plataforma:false,three_stage_cycle_enabled:true},profile:{papel:'admin'}};
const body={operation:'initialize_three_stage_cycle',empresaId:'company1',cycleId:'cycle1'};
function fakeDb({existing=[],cycle={id:'cycle1',empresa_id:'company1',tipo_producao:'audiovisual',modelo_tarefas:'tres_etapas_v1',cliente_id:'client1',responsavel_id:'staff1'}}={}){
 const writes=[];
 return {writes,async query(sql,args){
  if(sql.includes('pg_advisory_xact_lock'))return {rows:[{}],rowCount:1};
  if(sql.includes("resource='CicloMensal'"))return {rows:[{payload:cycle}],rowCount:1};
  if(sql.includes("resource='Tarefa'")&&sql.includes('SELECT'))return {rows:existing.map(payload=>({payload})),rowCount:existing.length};
  if(sql.includes('INSERT INTO')){const payload=JSON.parse(args[2]);writes.push(payload);return {rows:[{payload}],rowCount:1};}
  throw Error('unexpected SQL '+sql);
 }};
}
test('flag defaults off',async()=>{await assert.rejects(initializeNativeThreeStageCycle({db:fakeDb(),scope,body}),/THREE_STAGE_DISABLED/)});
test('cross tenant denied',async()=>{await assert.rejects(initializeNativeThreeStageCycle({db:fakeDb(),scope,body:{...body,empresaId:'company2'},enabled:true}),/FORBIDDEN/)});
test('exactly three persisted records with dependency IDs',async()=>{
 const db=fakeDb();const result=await initializeNativeThreeStageCycle({db,scope,body,enabled:true});
 assert.equal(result.created,3);assert.equal(db.writes.length,3);
 assert.equal(db.writes[1].dependencias[0],db.writes[0].id);
 assert.equal(JSON.parse(db.writes[0].checklist).items.length,3);
});
test('legacy records never rewritten',async()=>{
 const old={id:'old',titulo:'legacy'};const db=fakeDb({existing:[old]});
 const result=await initializeNativeThreeStageCycle({db,scope,body,enabled:true});
 assert.equal(result.created,0);assert.equal(db.writes.length,0);assert.deepEqual(result.tasks,[old]);
});
test('non audiovisual cycle refused',async()=>{
 const db=fakeDb({cycle:{id:'cycle1',empresa_id:'company1',tipo_producao:'outro',modelo_tarefas:'tres_etapas_v1'}});
 await assert.rejects(initializeNativeThreeStageCycle({db,scope,body,enabled:true}),/CYCLE_NOT_OPTED_IN/);
});
test('production role denied until reviewed',async()=>{
 await assert.rejects(initializeNativeThreeStageCycle({db:fakeDb(),scope:{...scope,profile:{papel:'producao'}},body,enabled:true}),/FORBIDDEN/);
});

test('idempotent three-stage repeat is not classified legacy',async()=>{
 const existing=['planejamento','producao','entrega'].map((key,index)=>({id:'task'+index,template_key:'nextos-three-stage-v1:'+key}));
 const result=await initializeNativeThreeStageCycle({db:fakeDb({existing}),scope,body,enabled:true});
 assert.equal(result.created,0);assert.equal(result.repeated,true);assert.equal(result.legacy,false);
});
test('company opt-in required even with server flag',async()=>{
 await assert.rejects(initializeNativeThreeStageCycle({db:fakeDb(),scope:{...scope,company:{...scope.company,three_stage_cycle_enabled:false}},body,enabled:true}),/COMPANY_THREE_STAGE_DISABLED/);
});
