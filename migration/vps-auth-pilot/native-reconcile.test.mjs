import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requiredMigrationEntities,reconcileNativeSnapshots} from './native-reconcile.mjs';
const sample=()=>Object.assign(Object.fromEntries(requiredMigrationEntities.map(n=>[n,[]])),{
 Empresa:[{id:'A'},{id:'B'}],Cliente:[{id:'private-client',empresa_id:'A',nome:'private-name',cpf:'private-document'},{id:'other-client',empresa_id:'B'}],
 Contrato:[{id:'contract',empresa_id:'A',cliente_id:'private-client',valor_mensal:50}],
 Projeto:[{id:'project',empresa_id:'A',cliente_id:'private-client',contrato_id:'contract'}],
 CicloMensal:[{id:'cycle',empresa_id:'A',cliente_id:'private-client',contrato_id:'contract'}],
 Tarefa:[{id:'task',empresa_id:'A',ciclo_mensal_id:'cycle',status:'concluida'}],
 Financeiro:[{id:'payment',empresa_id:'A',contrato_id:'contract',total_baixado:20,saldo_aberto:30}],
 ContratoDocumento:[{id:'document',empresa_id:'A',cliente_id:'private-client',contrato_id:'contract',document_hash:'private-hash'}],
 ContratoAceiteEletronico:[{id:'receipt',empresa_id:'A',cliente_id:'private-client',contrato_id:'contract',contrato_documento_id:'document'}]
});
const counts=x=>Object.fromEntries(requiredMigrationEntities.map(n=>[n,x[n].length]));
test('complete exact snapshot comparison ignores only object-key ordering',()=>{
 const source=sample(),target=structuredClone(source);
 target.Cliente[0]=Object.fromEntries(Object.entries(target.Cliente[0]).reverse());
 const r=reconcileNativeSnapshots({source,target,expectedCounts:counts(source)});
 assert.equal(r.outcome,'matched');assert.equal(r.issueCount,0);assert.equal(r.entities.Financeiro.identical,1);
 for(const raw of ['private-name','private-document','private-client','private-hash'])assert.ok(!JSON.stringify(r).includes(raw));
});
test('different money, missing acceptance, changed task and duplicate IDs block',()=>{
 const source=sample(),target=structuredClone(source);
 target.Financeiro[0].total_baixado='20';target.Tarefa[0].status='pendente';target.ContratoAceiteEletronico=[];
 target.Cliente.push({...target.Cliente[0]});
 const r=reconcileNativeSnapshots({source,target,expectedCounts:counts(source)});
 assert.equal(r.outcome,'blocked');assert.equal(r.entities.Financeiro.issues.content_mismatch,1);
 assert.equal(r.entities.Tarefa.issues.content_mismatch,1);assert.equal(r.entities.ContratoAceiteEletronico.issues.missing_in_restore,1);
 assert.equal(r.entities.Cliente.issues.target_duplicate_id,1);
});
test('cross-company links are rejected even when source and restore are identical',()=>{
 const source=sample();source.Contrato[0].cliente_id='other-client';
 const r=reconcileNativeSnapshots({source,target:structuredClone(source),expectedCounts:counts(source)});
 assert.equal(r.outcome,'blocked');assert.equal(r.entities.Contrato.issues.source_cross_company_reference,1);
});
test('unavailable source, omitted empty collection and unresolved historical references never pass',()=>{
 const source=sample(),target=structuredClone(source),expectedCounts=counts(source);
 delete target.Agenda;source.Projeto[0].cliente_id='missing';target.Projeto[0].cliente_id='missing';
 const r=reconcileNativeSnapshots({source,target,expectedCounts});
 assert.equal(r.outcome,'blocked');assert.equal(r.entities.Agenda.issues.target_missing_collection,1);
 assert.equal(r.entities.Projeto.issues.source_missing_reference,1);
 assert.equal(reconcileNativeSnapshots({source:undefined,target:undefined,expectedCounts:{}}).outcome,'blocked');
});
