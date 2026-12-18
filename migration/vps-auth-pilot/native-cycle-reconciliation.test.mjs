import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {calculatePiece} from '../../base44/shared/production-piece-calculation.ts';
import {planNativeCycleReconciliation} from './native-cycle-reconciliation-plan.mjs';
import {createNativeManualCycleReconciliation} from './native-cycle-reconciliation.mjs';

const now=new Date('2026-12-18T12:00:00Z');
const token='a'.repeat(43);
const shared={empresa_id:'compA',arquivado:false};
const edge={...shared,cliente_id:'clientA',ciclo_mensal_id:'cycleA'};
const fixture=()=>({
 company:'compA',now,
 cycle:{...shared,id:'cycleA',cliente_id:'clientA',contrato_id:'contractA',status_do_ciclo:'planejamento',
  status_override_ativo:true,percentual_do_ciclo:21,saude_do_ciclo:'bom'},
 client:{...shared,id:'clientA',nome:'Cliente QA',tipo_pessoa:'pj',status:'ativo'},contract:{...shared,id:'contractA',cliente_id:'clientA',custo_interno:500},
 pieces:[{...edge,id:'pieceA',status_da_peca:'roteiro',publicado:false,tipo_de_peca:'video'}],
 tasks:[{...edge,id:'taskOne',peca_conteudo_id:'pieceA',status:'em_andamento',tipo:'gravacao'},
  {...edge,id:'taskTwo',status:'concluida',tipo:'planejamento'},
  {...edge,id:'taskRevoked',status:'cancelada',tipo:'gravacao'}],
 agenda:[{...edge,id:'agendaA',status:'agendado',data:'2026-12-25'}]
});
const case2=(mutate,code)=>{const row=fixture();mutate(row);assert.throws(()=>planNativeCycleReconciliation(row),{code});};

test('original graph calculation moves normal operational status only, excludes cancellations, preserves manual cycle override',()=>{
 const f=fixture(),before=structuredClone(f);
 const plan=planNativeCycleReconciliation(f);
 assert.equal(plan.report.fromPercent,21);assert.equal(plan.report.toPercent,50);
 assert.equal(plan.report.automaticStatus,'em_andamento');
 assert.equal(plan.report.overridePreserved,true);
 assert.equal(plan.cycleEdit.status_do_ciclo,undefined);
 assert.equal(plan.pieceEdits[0].edit.status_da_peca,'producao');
 assert.match(plan.cycleEdit.status_recalculo_hash,/^production-state-v1:/);
 assert.deepEqual(f,before);
});

test('refuses pending new approval, reopened approval, consumption-changing terminal cycle, manual terminal override and cost-bearing project',()=>{
 case2(f=>{f.pieces[0].link_do_arquivo='https://example.invalid/final';},'PIECE_HUMAN_GATE_REQUIRED');
 case2(f=>{f.pieces[0].status_da_peca='aguardando_aprovacao';},'PIECE_HUMAN_GATE_REQUIRED');
 case2(f=>{f.pieces[0].projeto_id='paid-project';},'CYCLE_GRAPH_RELATION_UNCONFIRMED');
 case2(f=>{f.cycle.status_do_ciclo='concluido';},'CYCLE_TERMINAL_OR_COST_REQUIRED');
 case2(f=>{f.cycle.status_do_ciclo='aprovacao';f.cycle.status_override_ativo=false;},'CYCLE_HUMAN_GATE_REQUIRED');
 case2(f=>{
  f.pieces=[];
  f.tasks=[{...edge,id:'done',status:'concluida'}];
  f.agenda=[];
 },'CYCLE_TERMINAL_OR_COST_REQUIRED');
 case2(f=>{f.pieces[0].status_da_peca='publicado';f.pieces[0].publicado=false;},'PIECE_HUMAN_GATE_REQUIRED');
});

test('preserves existing approval/publication on a genuine legacy no-op; refuses provenance change',()=>{
 const f=fixture(),piece=f.pieces[0];
 Object.assign(piece,{status_da_peca:'publicado',publicado:true,status_source:'manual'});
 const calculation=calculatePiece(piece,[f.tasks[0]]);
 Object.assign(piece,{status_recalculo_hash:calculation.hash,status_automatico_calculado:calculation.status});
 assert.equal(planNativeCycleReconciliation(f).pieceEdits.length,0);
 piece.status_recalculo_hash='stale';
 assert.throws(()=>planNativeCycleReconciliation(f),{code:'PIECE_HUMAN_GATE_REQUIRED'});
});

test('fails closed for duplicate, cross-tenant, unknown clients, archived contract and isolated scope limit',()=>{
 case2(f=>{f.pieces.push(structuredClone(f.pieces[0]));},'CYCLE_GRAPH_RELATION_UNCONFIRMED');
 case2(f=>{f.agenda[0].empresa_id='compB';},'CYCLE_GRAPH_RELATION_UNCONFIRMED');
 case2(f=>{f.tasks[0].peca_conteudo_id='unbound';},'CYCLE_GRAPH_RELATION_UNCONFIRMED');
 case2(f=>{f.contract.arquivado=true;},'CYCLE_CLIENT_CONTRACT_UNCONFIRMED');
 case2(f=>{f.tasks=Array.from({length:500},(_,i)=>({...edge,id:'t'+i,status:'pendente'}));},'CYCLE_GRAPH_LIMIT');
});

async function harness(t){
 const db=new PGlite();t.after(()=>db.close());
 for(const schema of ['schema','staff-projects-schema','staff-clients-schema','native-crm-schema','native-operational-schema','native-cycle-reconciliation-schema'])
  await db.exec(await readFile(new URL('./'+schema+'.sql',import.meta.url),'utf8'));
 const query=async(sql,args)=>{const result=await db.query(sql,args);return {...result,rowCount:result.affectedRows||result.rows.length};};
 for(const company of ['compA','compB'])await query('INSERT INTO nextos_native.operational_company VALUES($1,$2::jsonb,true,false)',[company,JSON.stringify({id:company})]);
 const f=fixture();
 await query("INSERT INTO nextos_native.client(company_id,client_id,payload) VALUES ('compA','clientA',$1::jsonb)",[JSON.stringify(f.client)]);
 const put=(resource,payload)=>query('INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,$2,$3,$4::jsonb)',[payload.empresa_id,resource,payload.id,JSON.stringify(payload)]);
 await put('CicloMensal',f.cycle);
 await put('CicloMensal',{...f.cycle,empresa_id:'compB'});
 await put('Contrato',f.contract);
 await put('Financeiro',{...shared,id:'ledgerA',amount:550});
 for(const [resource,items] of [['Tarefa',f.tasks],['PecaConteudo',f.pieces],['Agenda',f.agenda]])
  for(const payload of items)await put(resource,payload);
 await query("INSERT INTO nextos_native.cycle_reconciliation_gate(company_id,cycle_id) VALUES('compA','cycleA')");
 const state=()=>query('SELECT company_id,resource,record_id,revision::text,payload FROM nextos_native.operational_record ORDER BY 1,2,3');
 const activate=()=>query("UPDATE nextos_native.cycle_reconciliation_gate SET enabled=true WHERE company_id='compA' AND cycle_id='cycleA'");
 const request={token,body:{empresaId:'compA',cycleId:'cycleA',expectedRevision:'1',commandId:'command-one'}};
 const permitted=(role='admin',company='compA')=>({company:{id:company,plano:'start'},user:{id:'ownerA'},
  profile:{id:'roster-owner',user_id:'ownerA',empresa_id:company,papel:role,arquivado:false,status:'ativo',
   modulos_habilitados:['ciclos','pecas','tarefas'],categorias_responsabilidade:[]}});
 const service=(options={})=>createNativeManualCycleReconciliation({
  key:Buffer.alloc(32,9),clock:()=>now,
  withTransaction:async fn=>{await query('BEGIN');try{
    const result=await fn({query:async(sql,p)=>{
      if(sql.includes('nextos_cycle_lock_qa.lock_scope')){
        assert.deepEqual(p,[createHash('sha256').update(token).digest('hex'),'compA','cycleA']);
        const gate=await query("SELECT enabled FROM nextos_native.cycle_reconciliation_gate WHERE company_id='compA' AND cycle_id='cycleA'");
        const s=options.scope??permitted();
        return {rows:gate.rows[0]?.enabled===true?[{actor_id:s.user.id,company:s.company,profile:s.profile,client:f.client}]:[]};
      }
      if(options.failAt&&sql.includes(options.failAt))throw Error('fixture-only audit failure');
      if(options.busyAt&&sql.includes(options.busyAt))throw Object.assign(Error('fixture-only busy'),{code:'55P03'});
      return query(sql,p);
    }});await query('COMMIT');return result;
   }catch(e){await query('ROLLBACK');throw e;}}
 });
 return {request,activate,state,service,query,permitted};
}

test('exact nominal gate defaults off; no auth bypass or writes from wrong role or tenant',async t=>{
 const h=await harness(t),before=await h.state();
 await assert.rejects(h.service()(h.request),{code:'FORBIDDEN'});
 await h.activate();
 await assert.rejects(h.service({scope:h.permitted('producao')})(h.request),{code:'FORBIDDEN'});
 await assert.rejects(h.service({scope:h.permitted('admin','compB')})(h.request),{code:'FORBIDDEN'});
 await assert.rejects(h.service()({...h.request,body:{...h.request.body,status:'concluido'}}),{code:'INVALID_CYCLE_RECONCILIATION'});
 assert.deepEqual(await h.state(),before);
});

test('commits scoped graph updates and private receipt atomically; retry, no-op and stale revision do not mutate again',async t=>{
 const h=await harness(t); await h.activate();
 const before=(await h.state()).rows;
 const result=await h.service()(h.request);
 assert.equal(result.piecesChanged,1);assert.equal(result.changedCycle,true);assert.equal(result.toPercent,50);
 assert.equal(result.revision,'2');assert.equal(result.auditRecorded,true);
 const after=(await h.state()).rows;
 const changed=after.filter((row,i)=>JSON.stringify(row)!==JSON.stringify(before[i])).map(row=>row.resource).sort();
 assert.deepEqual(changed,['CicloMensal','PecaConteudo']);
 assert.equal(after.find(r=>r.resource==='CicloMensal'&&r.company_id==='compA').payload.status_do_ciclo,'planejamento');
 const receipt=(await h.query('SELECT report,effects FROM nextos_native.cycle_reconciliation_receipt')).rows[0];
 assert.deepEqual(receipt.effects.map(x=>x.originalCommand),['piece_status_recalculated','cycle_status_recalculated']);
 assert.equal((await h.service()(h.request)).idempotentReplay,true);
 await assert.rejects(h.service()({...h.request,body:{...h.request.body,expectedRevision:'2'}}),{code:'COMMAND_REPLAY_CONFLICT'});
 await assert.rejects(h.service()({...h.request,body:{...h.request.body,commandId:'different-command'}}),{code:'CYCLE_REVISION_CHANGED'});
 const noop=await h.service()({...h.request,body:{...h.request.body,commandId:'valid-no-op',expectedRevision:'2'}});
 assert.equal(noop.changedCycle,false);assert.equal(noop.piecesChanged,0);assert.equal(noop.revision,'2');
 assert.deepEqual((await h.state()).rows,after);
});

test('the whole transaction rolls back on mandatory human effect, unavailable audit, and busy fence',async t=>{
 const h=await harness(t);await h.activate();
 const baseline=await h.state();
 await assert.rejects(h.service({failAt:'INSERT INTO nextos_native.cycle_reconciliation_receipt'})(h.request),/fixture-only audit failure/);
 assert.deepEqual(await h.state(),baseline);
 await assert.rejects(h.service({busyAt:'LIMIT 2001 FOR SHARE NOWAIT'})(h.request),{code:'CYCLE_GRAPH_BUSY_RETRY'});
 assert.deepEqual(await h.state(),baseline);
 await h.query(`UPDATE nextos_native.operational_record SET payload=payload||'{"link_do_arquivo":"https://example.invalid/final"}'::jsonb
 WHERE company_id='compA' AND resource='PecaConteudo'`);
 const pending=await h.state();
 await assert.rejects(h.service()(h.request),{code:'PIECE_HUMAN_GATE_REQUIRED'});
 assert.deepEqual(await h.state(),pending);
 assert.equal((await h.query('SELECT command_id FROM nextos_native.cycle_reconciliation_receipt')).rows.length,0);
});
