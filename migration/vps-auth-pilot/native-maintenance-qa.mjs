// Synthetic fixture shared by local unit and native PG16 tests. No real data.
import assert from 'node:assert/strict';
import {createDailyMaintenanceScheduler} from './native-daily-scheduler.mjs';
import {executeNativeDailyMaintenance} from './native-maintenance.mjs';
export async function exerciseNativeMaintenance({query:q,withTransaction}){
 const company='MAINT-QA',foreign='MAINT-FOREIGN';
 let clock=new Date('2026-11-03T13:05:00Z');
 const now=()=>clock;
 const scheduler=createDailyMaintenanceScheduler({withTransaction,maintenance:executeNativeDailyMaintenance,now});
 for(const cid of [company,foreign]){
  await q('INSERT INTO nextos_native.operational_company(company_id,payload,read_ready) VALUES($1,$2::jsonb,true)',[cid,JSON.stringify({id:cid,nome:'Fixture',plano:'business',status:'ativa',arquivado:false})]);
  await q('INSERT INTO nextos_native.daily_maintenance_gate(company_id,enabled,evidence_ready) VALUES($1,$2,$3)',[cid,cid===company,false]);
  const client={id:'client-maint',empresa_id:cid,nome:'Cliente teste',tipo_pessoa:'pf',status:'ativo',arquivado:false};
  await q('INSERT INTO nextos_native.client(company_id,client_id,payload) VALUES($1,$2,$3::jsonb)',[cid,client.id,JSON.stringify(client)]);
 }
 async function insert(resource,rid,payload,cid=company){
  await q('INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,$2,$3,$4::jsonb)',[cid,resource,rid,JSON.stringify({id:rid,empresa_id:cid,arquivado:false,...payload})]);
 }
 const record=async(resource,rid,cid=company)=>(await q('SELECT payload,revision::int FROM nextos_native.operational_record WHERE company_id=$1 AND resource=$2 AND record_id=$3',[cid,resource,rid])).rows[0];
 await insert('Contrato','contract-auto',{nome_contrato:'Mensalidade QA',cliente_id:'client-maint',status_contrato:'ativo',tipo_valor:'mensal',data_inicio:'2026-11-01',data_fim:'2027-02-28'});
 await insert('CicloMensal','cycle-weekly',{nome_ciclo:'Ciclo QA',cliente_id:'client-maint',periodo_inicio:'2026-11-01',periodo_fim:'2026-11-30',prazo_do_mes:'2026-11-30',status_do_ciclo:'em_andamento',saude_do_ciclo:'bom',status_override_ativo:false});
 // This partial generation must reopen the script task, not complete the month.
 await insert('Tarefa','script',{titulo:'Roteiros',tipo:'roteiro',ordem:3,ciclo_mensal_id:'cycle-weekly',status:'concluida',concluida:true,data_conclusao:'2026-11-02',prazo:'2026-11-30'});
 await insert('RoteiroControle','manual-1',{ciclo_mensal_id:'cycle-weekly',cliente_id:'client-maint',indice_video:1,status:'liberado'});
 for(const [rid,ordem,tipo,status] of [['record',5,'gravacao','em_andamento'],['edit',6,'edicao','em_andamento'],['publish',7,'publicacao','pendente']]){
  await insert('Tarefa',rid,{titulo:tipo,ciclo_mensal_id:'cycle-weekly',ordem,tipo,status,prazo:'2026-11-30'});
 }
 for(let i=1;i<=4;i++){
  await insert('PecaConteudo','piece-'+i,{nome_peca:'Reel '+i,ciclo_mensal_id:'cycle-weekly',ordem_da_peca:i,tipo_de_peca:'reels',status_da_peca:'producao',prazo:'2026-11-30'});
 }
 await insert('Projeto','project-maint',{nome_projeto:'Projeto QA',cliente_id:'client-maint',status:'planejamento'});
 await insert('Tarefa','project-task',{titulo:'Tarefa concluida',projeto_id:'project-maint',status:'concluida',concluida:true});
 await q("INSERT INTO nextos_read_model.project(company_id,project_id,title,status,archived) VALUES($1,'project-maint','Projeto QA','agendado',false)",[company]);
 // Same record IDs in a different tenant must remain untouched.
 await insert('CicloMensal','cycle-weekly',{nome_ciclo:'Outro tenant',cliente_id:'client-maint',status_do_ciclo:'planejamento',prazo_do_mes:'2026-11-30'},foreign);
 const untouched=await record('CicloMensal','cycle-weekly',foreign);
 assert.equal((await scheduler.enqueueDue()).queued,1);
 assert.equal((await scheduler.enqueueDue()).queued,0);
 // No evidence gate -> no effects.
 assert.equal((await scheduler.runOne()).status,'retry_scheduled');
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_native.daily_maintenance_event WHERE company_id=$1',[company])).rows[0].n,0);
 await q('UPDATE nextos_native.daily_maintenance_gate SET evidence_ready=true WHERE company_id=$1',[company]);
 clock=new Date('2026-11-03T13:10:00Z');
 // Project projection mismatch occurs after cycle creation and task changes;
 // the entire job, including queued Drive work, must roll back.
 assert.equal((await scheduler.runOne()).status,'retry_scheduled');
 assert.equal((await record('Tarefa','script')).payload.status,'concluida');
 assert.equal((await record('PecaConteudo','piece-1')).payload.prazo,'2026-11-30');
 assert.equal((await q("SELECT count(*)::int AS n FROM nextos_native.operational_record WHERE company_id=$1 AND resource='CicloMensal' AND payload->>'contrato_id'='contract-auto'",[company])).rows[0].n,0);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_native.cycle_drive_outbox WHERE company_id=$1',[company])).rows[0].n,0);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_native.daily_maintenance_event WHERE company_id=$1',[company])).rows[0].n,0);
 await q("UPDATE nextos_read_model.project SET status='planejamento' WHERE company_id=$1 AND project_id='project-maint'",[company]);
 clock=new Date('2026-11-03T13:20:00Z');
 const done=await scheduler.runOne();
 assert.equal(done.status,'succeeded',JSON.stringify(done));
 assert.equal(done.counts.cyclesCreated,1);assert.equal(done.counts.driveJobsQueued,1);
 assert.equal(done.counts.pieceDeadlineUpdates,4);assert.equal(done.counts.projectUpdates,1);
 assert.equal((await record('Tarefa','script')).payload.status,'em_andamento');
 assert.equal((await record('Tarefa','script')).payload.concluida,false);
 assert.deepEqual((await Promise.all([1,2,3,4].map(i=>record('PecaConteudo','piece-'+i)))).map(r=>[r.payload.semana_entrega,r.payload.prazo_gravacao,r.payload.prazo_edicao,r.payload.prazo]),[
  [1,'2026-11-03','2026-11-05','2026-11-07'],[2,'2026-11-10','2026-11-12','2026-11-14'],[3,'2026-11-17','2026-11-19','2026-11-21'],[4,'2026-11-24','2026-11-26','2026-11-28']
 ]);
 const p=await record('Projeto','project-maint');assert.equal(p.payload.status,'concluido');
 assert.equal((await q("SELECT status FROM nextos_read_model.project WHERE company_id=$1 AND project_id='project-maint'",[company])).rows[0].status,'concluido');
 const cycle=(await q("SELECT payload FROM nextos_native.operational_record WHERE company_id=$1 AND resource='CicloMensal' AND payload->>'contrato_id'='contract-auto'",[company])).rows;
 assert.equal(cycle.length,1);assert.equal(cycle[0].payload.mes_referencia,'2026-11');assert.equal(cycle[0].payload.prazo_do_mes,'2026-11-30');
 assert.match(cycle[0].payload.observacoes_pendencias,/Defina os responsáveis/);
 const queued=(await q('SELECT cycle_id,client_id,month_ref,status FROM nextos_native.cycle_drive_outbox WHERE company_id=$1',[company])).rows;
 assert.deepEqual(queued,[{cycle_id:cycle[0].payload.id,client_id:'client-maint',month_ref:'2026-11',status:'pending'}]);
 const events=(await q("SELECT event_kind,original_command FROM nextos_native.daily_maintenance_event WHERE company_id=$1",[company])).rows;
 assert.ok(events.some(e=>e.original_command==='create_monthly_cycle_from_active_contract'));
 assert.ok(events.some(e=>e.original_command==='project_status_advanced_by_evidence'));
 assert.equal(events.filter(e=>e.event_kind==='write').length,done.counts.cycleUpdates+done.counts.projectUpdates+done.counts.taskDeadlineUpdates+done.counts.taskStateUpdates+done.counts.pieceDeadlineUpdates+done.counts.cyclesCreated);
 assert.deepEqual(await record('CicloMensal','cycle-weekly',foreign),untouched);
 assert.equal((await scheduler.runOne()).status,'idle');
 clock=new Date('2026-11-04T13:05:00Z');assert.equal((await scheduler.enqueueDue()).queued,1);
 const next=await scheduler.runOne();assert.equal(next.status,'succeeded',JSON.stringify(next));assert.equal(next.counts.cyclesCreated,0);assert.equal(next.counts.driveJobsQueued,0);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_native.cycle_drive_outbox WHERE company_id=$1',[company])).rows[0].n,1);
 return done.counts;
}
