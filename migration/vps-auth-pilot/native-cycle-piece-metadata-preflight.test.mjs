import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateCycle, legacyCycleHealth } from '../../base44/shared/production-cycle-calculation.ts';
import { calculatePiece } from '../../base44/shared/production-piece-calculation.ts';
import { evaluateCyclePieceEvidence, projectCyclePieceReconciliation } from './native-cycle-piece-metadata-preflight.mjs';

const now=new Date('2026-12-18T13:00:00Z');
const shared={empresa_id:'compA',arquivado:false,cliente_id:'clientA'};
const fixture=()=>{
 const cycle={...shared,id:'cycleA',status_do_ciclo:'em_andamento'};
 const piece={...shared,id:'pieceA',ciclo_mensal_id:'cycleA',status_da_peca:'producao',publicado:false,
  responsavel_id:'staffA',nome_peca:'Entrega',tipo_de_peca:'video',prazo:'2026-12-28'};
 const task={...shared,id:'taskA',ciclo_mensal_id:'cycleA',peca_conteudo_id:'pieceA',
  status:'pendente',tipo:'gravacao',prazo:'2026-12-25'};
 const row={cycle,tasks:[task],agenda:[],pieces:[piece],piece_tasks:{pieceA:[task]}};
 sync(row,piece);
 return row;
};
function sync(row,piece) {
 const p=calculatePiece(piece,row.piece_tasks[piece.id]);
 Object.assign(piece,{status_automatico_calculado:p.status,status_recalculo_hash:p.hash});
 const c=calculateCycle(row.cycle,row.tasks,row.pieces,row.agenda,now);
 Object.assign(row.cycle,{status_automatico_calculado:c.status,status_recalculo_hash:c.hash,
 total_tarefas:c.totalTasks,tarefas_concluidas:c.completedTasks,percentual_do_ciclo:c.percentual,saude_do_ciclo:legacyCycleHealth(c.health)});
}
function check(row,time=now){return evaluateCyclePieceEvidence({company:'compA',cycleId:'cycleA',row,now:time});}

test('ordinary eligible piece: aggregate contains no data, title/caption do not affect either original hash',()=>{
 const row=fixture(); const original=structuredClone(row);
 assert.deepEqual(check(row),{eligible:1,total:1,scope:'confirmed',blockers:{}});
 assert.deepEqual(row,original);
 Object.assign(row.pieces[0],{tema_titulo:'Marcador',legenda_pronta:'Legenda isolada'});
 assert.equal(check(row).eligible,1);
});

test('cycle override preserved, but must recalculate on next UTC day even with same visible percentage',()=>{
 const row=fixture(); row.cycle.status_override_ativo=true;
 row.cycle.status_do_ciclo='planejamento';
 sync(row,row.pieces[0]);
 assert.equal(check(row).eligible,1);
 assert.deepEqual(check(row,new Date('2026-12-19T13:00:00Z')).blockers,{cycle_recalculation_required:1});
 assert.equal(row.cycle.status_do_ciclo,'planejamento');
});

test('every stale counter and stale suggestion/hash individually blocks cycle text write',()=>{
 for(const [field,value] of Object.entries({total_tarefas:9,tarefas_concluidas:2,percentual_do_ciclo:10,
   saude_do_ciclo:'critico',status_automatico_calculado:'planejamento',status_recalculo_hash:'not-current'})){
  const row=fixture(); row.cycle[field]=value;
  assert.deepEqual(check(row).blockers,{cycle_recalculation_required:1},field);
 }
});

test('terminal cycle must never become eligible even with consistent hash and an active manual terminal override',()=>{
 for(const terminal of ['concluido','cancelado']){
  const row=fixture();
  Object.assign(row.cycle,{status_do_ciclo:terminal,status_override_ativo:true});
  sync(row,row.pieces[0]);
  assert.deepEqual(check(row).blockers,{terminal_cycle:1});
 }
});

test('non-cycle-ID task attached to piece affects piece calculation even when cycle digest does not change',()=>{
 const row=fixture();
 row.piece_tasks.pieceA.push({...shared,id:'taskInline',peca_conteudo_id:'pieceA',tipo:'edicao',status:'concluida'});
 assert.deepEqual(check(row).blockers,{piece_recalculation_required:1});
 sync(row,row.pieces[0]);
 assert.equal(check(row).eligible,1);
});

test('exact piece automation persists approved/published guards and incomplete-photo rule',()=>{
 const row=fixture(),piece=row.pieces[0];
 Object.assign(piece,{tipo_de_peca:'foto',quantidade_total:15,quantidade_concluida:7,link_do_arquivo:'https://example.invalid/final'});
 sync(row,piece);
 assert.equal(check(row).eligible,1);
 piece.quantidade_concluida=15;
 assert.deepEqual(check(row).blockers,{piece_recalculation_required:1});
 piece.status_da_peca='aprovado';
 sync(row,piece);
 assert.deepEqual(check(row).blockers,{piece_not_editable:1});
});

test('missing and cross-scope data fail closed; graph limit does not pass for partial evidence',()=>{
 const variants=[
  [row=>{ row.piece_tasks.pieceA=[]; },'graph_relation'],
  [row=>{ row.piece_tasks.pieceA.push({...row.tasks[0],id:'hidden',empresa_id:'compB'}); },'graph_relation'],
  [row=>{ row.piece_tasks.pieceA.push({...row.tasks[0],id:'cross-cycle',ciclo_mensal_id:'cycleB'}); },'graph_relation'],
  [row=>{ row.pieces[0].cliente_id='wrongClient'; },'graph_relation'],
  [row=>{ row.pieces[0].projeto_id='another-context'; },'graph_relation'],
  [row=>{ row.piece_tasks.pieceA=Array.from({length:500},(_,i)=>({...row.tasks[0],id:'task'+i})); },'scope_limit'],
  [row=>{ row.cycle.empresa_id='compB'; },'cycle_context'],
 ];
 for(const [change,code] of variants){const row=fixture(); change(row); assert.deepEqual(check(row).blockers,{[code]:1});}
});

test('single SQL scope: includes both task predicates, rejects other tenant and unreadied company without writing',async t=>{
 const {PGlite}=await import('@electric-sql/pglite');
 const {readFile}=await import('node:fs/promises');
 const {cyclePieceEvidenceSql}=await import('./native-cycle-piece-metadata-preflight.mjs');
 const db=new PGlite();t.after(()=>db.close());
 for(const name of ['schema','staff-projects-schema','staff-clients-schema','native-crm-schema','native-operational-schema'])
  await db.exec(await readFile(new URL('./'+name+'.sql',import.meta.url),'utf8'));
 for(const id of ['compA','compB']) await db.query('INSERT INTO nextos_native.operational_company VALUES ($1,$2::jsonb,true,false)',[id,JSON.stringify({id})]);
 const row=fixture();
 const put=(resource,payload)=>db.query(
  'INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES ($1,$2,$3,$4::jsonb)',
  [payload.empresa_id,resource,payload.id,JSON.stringify(payload)]);
 await put('CicloMensal',row.cycle);
 await put('CicloMensal',{...row.cycle,empresa_id:'compB'});
 await put('PecaConteudo',row.pieces[0]);
 await put('PecaConteudo',{...row.pieces[0],empresa_id:'compB'});
 await put('Tarefa',row.tasks[0]);
 await put('Tarefa',{...row.tasks[0],id:'otherTenantTask',empresa_id:'compB'});
 await put('Tarefa',{...row.tasks[0],id:'pieceOnlyTask',ciclo_mensal_id:''});
 const countContents=await db.query('SELECT company_id,resource,record_id,payload,revision::text FROM nextos_native.operational_record ORDER BY 1,2,3');
 const result=(await db.query(cyclePieceEvidenceSql,['compA','cycleA'])).rows[0];
 assert.deepEqual(result.tasks.map(r=>r.id),['taskA']);
 assert.deepEqual(result.piece_tasks.pieceA.map(r=>r.id).sort(),['pieceOnlyTask','taskA']);
 assert.deepEqual(check(result).blockers,{piece_recalculation_required:1});
 assert.deepEqual(await db.query('SELECT company_id,resource,record_id,payload,revision::text FROM nextos_native.operational_record ORDER BY 1,2,3'),countContents);
 await db.query("UPDATE nextos_native.operational_company SET read_ready=false WHERE company_id='compA'");
 const blocked=(await db.query(cyclePieceEvidenceSql,['compA','cycleA'])).rows[0];
 assert.deepEqual(blocked,{cycle:null,tasks:[],agenda:[],pieces:[],piece_tasks:{}});
 assert.equal(check(blocked).scope,'unconfirmed');
});

test('read-only projection confirms the current cycle via the canonical legacy client without exporting changes',()=>{
 const row=fixture();
 Object.assign(row.cycle,{contrato_id:'contractA',periodo_inicio:'2026-12-01',periodo_fim:'2026-12-31'});
 row.contract={...shared,id:'contractA',status_contrato:'ativo',data_inicio:'2026-12-01',data_fim:'2026-12-31'};
 row.client={id:'clientA',empresa_id:'compA',status:'ativo'};
 row.gate=true;
 delete row.cycle.status_recalculo_hash;
 assert.equal(check(row).eligible,0);
 const before=structuredClone(row);
 const run=()=>projectCyclePieceReconciliation({company:'compA',cycleId:'cycleA',row,now});
 assert.deepEqual(run(),{eligibleAfter:1,safePlan:true,gateOpen:true,block:null});
 assert.deepEqual(row,before);
 row.client.arquivado=null;
 assert.deepEqual(run(),{eligibleAfter:0,safePlan:false,gateOpen:true,block:'CYCLE_CLIENT_CONTRACT_UNCONFIRMED'});
 delete row.client.arquivado;
 row.contract.empresa_id='compB';
 assert.equal(run().block,'CYCLE_CURRENT_WINDOW_REQUIRED');
 row.contract.empresa_id='compA';
 row.cycle.status_do_ciclo='concluido';
 assert.equal(run().block,'CYCLE_TERMINAL_OR_COST_REQUIRED');
});
