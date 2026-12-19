// Synthetic canonical import fixture; never real data.
import assert from 'node:assert/strict';
import {bootstrapEntities,planOperationalBootstrap,bootstrapNativeOperational,compareNativeOperationalSnapshot} from './native-operational-bootstrap.mjs';
export function snapshot(){
 const s=Object.fromEntries(bootstrapEntities.map(x=>[x,[]]));
 for(const id of ['IMPORT-A','IMPORT-B']){
  s.Empresa.push({id,nome:'Company fixture',plano:'business',status:'ativa',arquivado:false});
  s.Cliente.push({id:'client-'+id,empresa_id:id,nome:'Cliente fictício',tipo_pessoa:'pf',status:'ativo',arquivado:false,cpf:'fixture-not-real'});
 }
 delete s.Cliente[0].arquivado;
 const a='IMPORT-A';
 const scoped=(id,p)=>({id,empresa_id:a,arquivado:false,...p});
 s.Catalogo.push({id:'catalog',empresa_id:a,nome_produto:'Serviço'},scoped('catalog-archived',{nome_produto:'Serviço antigo',arquivado:true}));
 s.Contrato.push(scoped('contract',{cliente_id:'client-'+a,produto_catalogo_id:'catalog',valor_mensal:499.99,status_contrato:'ativo'}));
 s.Projeto.push(scoped('project',{nome_projeto:'Projeto teste',cliente_id:'client-'+a,contrato_id:'contract',status:'planejamento'}));
 s.CicloMensal.push(scoped('cycle',{cliente_id:'client-'+a,contrato_id:'contract',mes_referencia:'2026-12'}));
 s.Tarefa.push(scoped('task',{ciclo_mensal_id:'cycle',titulo:'Pauta',status:'pendente'}));
 s.PecaConteudo.push(scoped('piece-project',{nome_peca:'Entregável projeto',projeto_id:'project',status_da_peca:'producao',publicado:false,prazo:'2026-12-16'}),scoped('piece-cycle',{nome_peca:'Entregável ciclo',ciclo_mensal_id:'cycle',status_da_peca:'briefing',publicado:false}));
 s.Agenda.push(scoped('agenda',{ciclo_mensal_id:'cycle',tarefa_id:'task'}));
 s.Financeiro.push(scoped('invoice',{natureza:'conta_receber',contrato_id:'contract',total_previsto:499.99,saldo_aberto:299.99,total_baixado:200}),scoped('payment',{financeiro_origem_id:'invoice',baixa_tipo:'parcial',total_previsto:200}));
 s.ApontamentoHora.push(scoped('time',{tarefa_id:'task',ciclo_mensal_id:'cycle',duracao_minutos:15}));
 s.Patrimonio.push(scoped('asset',{nome:'Equipamento',valor_aquisicao:123}));
 s.SimulacaoDivisao.push(scoped('split',{cliente_id:'client-'+a,contrato_id:'contract',valor_bruto:499.99}));
 s.RoteiroGeracao.push({id:'generation',empresa_id:a,ciclo_mensal_id:'cycle',cliente_id:'client-'+a,titulos:['Roteiro 1']});
 s.RoteiroControle.push(scoped('manual',{cliente_id:'client-'+a,ciclo_mensal_id:'cycle',indice_video:1,status:'liberado'}));
 return s;
}
export const counts=s=>Object.fromEntries(bootstrapEntities.map(x=>[x,s[x]?.length]));
export async function exerciseOperationalBootstrap(db){
 const source=snapshot(),expectedCounts=counts(source);
 const report=planOperationalBootstrap({source,expectedCounts}).report;
 assert.equal(report.outcome,'ready_for_isolated_import',JSON.stringify(report));
 assert.equal(report.projections.projectDeliveries,1);assert.equal(report.projections.cycleDeliveries,1);
 assert.ok(!JSON.stringify(report).includes('fixture-not-real'));
 // The source remains unchanged; a missing collection, cross-tenant link or
 // malformed amount blocks the whole operation before writing.
 const bad=structuredClone(source);bad.Tarefa[0].cliente_id='client-IMPORT-B';
 assert.equal((await bootstrapNativeOperational({db,source:bad,expectedCounts})).outcome,'blocked');
 assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_native.operational_company')).rows[0].n,0);
 const imported=await bootstrapNativeOperational({db,source,expectedCounts});
 assert.equal(imported.outcome,'matched_isolated_canonical_snapshot',JSON.stringify(imported));
 assert.equal(imported.inserted['nextos_native.operational_company'],2);
 const clients=await db.query('SELECT c.payload,s.archived FROM nextos_native.client c JOIN nextos_read_model.client_summary s USING(company_id,client_id) ORDER BY c.client_id');
 assert.deepEqual(clients.rows.map(r=>r.payload),source.Cliente);
 assert.deepEqual(clients.rows.map(r=>r.archived),[false,false]);
 const catalog=await db.query("SELECT payload FROM nextos_native.operational_record WHERE resource='Catalogo' ORDER BY record_id");
 assert.deepEqual(catalog.rows.map(r=>r.payload),source.Catalogo);
 const observed=await db.query("SELECT payload FROM nextos_native.operational_record WHERE resource='Financeiro' ORDER BY record_id");
 assert.deepEqual(observed.rows.map(r=>r.payload),source.Financeiro);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_native.operational_company WHERE read_ready OR manual_task_ready')).rows[0].n,0);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_native.daily_maintenance_gate WHERE enabled OR evidence_ready')).rows[0].n,0);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_read_model.staff_delivery_item')).rows[0].n,1);
 const replay=await bootstrapNativeOperational({db,source,expectedCounts});
 assert.equal(replay.outcome,'matched_isolated_canonical_snapshot');assert.ok(Object.values(replay.inserted).every(x=>x===0));
 const compare=(verifiedSource,companyId='IMPORT-A')=>compareNativeOperationalSnapshot({db,source:verifiedSource,expectedCounts,companyId});
 const exact=await compare(source);
 assert.equal(exact.outcome,'canonical_snapshot_matches');
 assert.equal(exact.readReady,false);
 assert.equal(exact.checks['nextos_native.client'].observed,1);
 const scopedDiff=structuredClone(source);scopedDiff.Cliente[1].nome='Other-company fixture revised';
 assert.equal((await compare(scopedDiff)).outcome,'canonical_snapshot_matches');
 assert.equal((await compare(scopedDiff,'IMPORT-B')).issue,'canonical_snapshot_mismatch');
 assert.equal((await compare(source,'MISSING')).issue,'company_not_in_source_snapshot');
 assert.equal((await compare(bad)).issue,'source_snapshot_invalid');
 const drift=structuredClone(source);drift.Financeiro[0].total_previsto=500;
 const diff=await compare(drift);
 assert.equal(diff.issue,'canonical_snapshot_mismatch');
 assert.deepEqual(diff.checks['nextos_native.operational_record'],{expected:16,observed:16,missing:1,extra:1});
 assert.ok(!JSON.stringify(diff).includes('fixture-not-real'));
 const delta=structuredClone(source);delta.Financeiro[0].total_previsto=500;
 const refused=await bootstrapNativeOperational({db,source:delta,expectedCounts});
 assert.equal(refused.outcome,'blocked');assert.equal(refused.targetIssue,'target_snapshot_conflict');
 assert.deepEqual((await db.query("SELECT payload FROM nextos_native.operational_record WHERE resource='Financeiro' ORDER BY record_id")).rows,observed.rows);
 await db.query("UPDATE nextos_native.daily_maintenance_gate SET enabled=true WHERE company_id='IMPORT-A'");
 assert.equal((await bootstrapNativeOperational({db,source,expectedCounts})).targetIssue,'target_already_active');
 await db.query("UPDATE nextos_native.daily_maintenance_gate SET enabled=false WHERE company_id='IMPORT-A'");
 await db.query("UPDATE nextos_native.operational_record SET revision=2 WHERE record_id='invoice'");
 assert.equal((await bootstrapNativeOperational({db,source,expectedCounts})).targetIssue,'target_already_used');
 return imported;
}
