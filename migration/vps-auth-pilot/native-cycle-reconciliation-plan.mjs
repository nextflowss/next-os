import {calculatePiece} from '../../base44/shared/production-piece-calculation.ts';
import {calculateCycle,cycleStatus,pieceStatus,legacyCycleHealth} from '../../base44/shared/production-cycle-calculation.ts';

const cycleStates=new Set(['planejamento','em_andamento','revisao','aprovacao','concluido','atrasado','cancelado']);
const pieceStates=new Set(['briefing','roteiro','producao','revisao_interna','aguardando_aprovacao','aprovado','publicado','cancelado']);
const protectedPiece=new Set(['aguardando_aprovacao','aprovado','publicado','cancelado']);
const terminalCycle=new Set(['concluido','cancelado']);
const noLink=v=>v==null||v==='';
const optionalBool=v=>v==null||typeof v==='boolean';
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
const reason='manual_cycle_reconciliation';
const statusBits=new Set(['status_da_peca','publicado','status_source','status_override_ativo','status_override_por','status_override_em','data_publicacao_real']);
const patchFor=(record,patch)=>Object.fromEntries(Object.entries(patch).filter(([k,v])=>record[k]!==v));
export const reconciliationError=(code,status=409)=>Object.assign(Error(code),{status,code});
const reject=code=>{throw reconciliationError(code);};

function autoFields(result,time){
 return {status_automatico_calculado:result.status,status_recalculo_hash:result.hash,status_recalculado_em:time,status_recalculo_motivo:reason};
}

function planPiece(piece,tasks,time){
 if(piece.arquivado===true)return {piece};
 if(!pieceStates.has(piece.status_da_peca)||!optionalBool(piece.status_override_ativo)||typeof piece.publicado!=='boolean')reject('PIECE_STATE_UNCONFIRMED');
 const next=calculatePiece(piece,tasks);
 const current=pieceStatus(piece),override=piece.status_override_ativo===true,status=override?current:next.status;
 const published=status==='publicado';
 // Exact ordinary (no resumeOverride) shortcut, except the all-fields-equal
 // fallback below. There is no project-cost call: all project bindings were
 // rejected in the graph validation.
 if(piece.status_recalculo_hash===next.hash&&piece.status_automatico_calculado===next.status&&
     status===current&&piece.publicado===(current==='publicado'))return {piece};
 const fields=autoFields(next,time);
 if(!override)Object.assign(fields,{status_da_peca:status,publicado:published,status_source:'automatico',
  status_override_ativo:false,status_override_por:'',status_override_em:''});
 else if(piece.publicado!==published)fields.publicado=published;
 // An ordinary call cannot provide the original verified human correlation.
 // Refuse all protected changes, even reopening an approval due to lost media,
 // or changing published boolean/provenance on an already published piece.
 const edit=patchFor(piece,fields);
 if((protectedPiece.has(current)||protectedPiece.has(status))&&
    (status!==current||Object.keys(edit).some(k=>statusBits.has(k))))reject('PIECE_HUMAN_GATE_REQUIRED');
 if(Object.keys(edit).length===0)return {piece};
 return {piece:{...piece,...edit},edit};
}

export function planNativeCycleReconciliation({company,cycle,tasks,pieces,agenda,client,contract,now}){
 if(!id(company)||!cycle||!id(cycle.id)||cycle.empresa_id!==company||cycle.arquivado!==false||
   !cycleStates.has(cycle.status_do_ciclo)||!optionalBool(cycle.status_override_ativo)||
   !noLink(cycle.projeto_id)||!id(cycle.cliente_id)||!(now instanceof Date)||!Number.isFinite(now.getTime()))reject('CYCLE_CONTEXT_UNCONFIRMED');
 const timestamp=now.toISOString(),current=cycleStatus(cycle);
 if(terminalCycle.has(current))reject('CYCLE_TERMINAL_OR_COST_REQUIRED');
 const contractBound=id(cycle.contrato_id)&&contract?.id===cycle.contrato_id&&
   contract.empresa_id===company&&contract.cliente_id===client?.id&&contract.arquivado===false;
 const legacyClient=client?.arquivado==null&&client?.legacyActiveWithoutArchive===true&&contractBound;
 if(!client||client.id!==cycle.cliente_id||client.empresa_id!==company||
    (client.arquivado!==false&&!legacyClient)||(!noLink(cycle.contrato_id)&&!contractBound))
  reject('CYCLE_CLIENT_CONTRACT_UNCONFIRMED');
 const byPiece=new Map();
 for(const group of [tasks,pieces,agenda]){
  if(!Array.isArray(group)||group.length>=500)reject('CYCLE_GRAPH_LIMIT');
  const ids=new Set();
  for(const row of group){
   if(!row||!id(row.id)||ids.has(row.id)||row.empresa_id!==company||row.ciclo_mensal_id!==cycle.id||
     (!noLink(row.cliente_id)&&row.cliente_id!==client.id)||!noLink(row.projeto_id)||typeof row.arquivado!=='boolean')
    reject('CYCLE_GRAPH_RELATION_UNCONFIRMED');
   ids.add(row.id);
  }
 }
 for(const piece of pieces)byPiece.set(piece.id,{piece,tasks:[]});
 for(const row of [...tasks,...agenda]){
  if(noLink(row.peca_conteudo_id))continue;
  const scope=byPiece.get(row.peca_conteudo_id);
  if(!scope||(row.cliente_id&&scope.piece.cliente_id&&row.cliente_id!==scope.piece.cliente_id))reject('CYCLE_GRAPH_RELATION_UNCONFIRMED');
 }
 for(const task of tasks)if(task.peca_conteudo_id)byPiece.get(task.peca_conteudo_id).tasks.push(task);
 const planned=[...byPiece.values()].map(({piece,tasks:linked})=>planPiece(piece,linked,timestamp));
 const result=calculateCycle(cycle,tasks,planned.map(p=>p.piece),agenda,now);
 const override=cycle.status_override_ativo===true,status=override?current:result.status;
 // Original applyCycle calls ensureCycleInternalCostExpense even on replay.
 // Reject any terminal saved/effective/suggested state before the first write.
 if(terminalCycle.has(status)||terminalCycle.has(result.status))reject('CYCLE_TERMINAL_OR_COST_REQUIRED');
 const fields={...autoFields(result,timestamp),total_tarefas:result.totalTasks,
  tarefas_concluidas:result.completedTasks,percentual_do_ciclo:result.percentual,saude_do_ciclo:legacyCycleHealth(result.health)};
 if(!override)Object.assign(fields,{status_do_ciclo:status,status_source:'automatico',
  status_override_ativo:false,status_override_por:'',status_override_em:''});
 const already=cycle.status_recalculo_hash===result.hash&&cycle.status_automatico_calculado===result.status&&status===current&&
   Number(cycle.total_tarefas||0)===result.totalTasks&&Number(cycle.tarefas_concluidas||0)===result.completedTasks&&
   Number(cycle.percentual_do_ciclo||0)===result.percentual&&cycle.saude_do_ciclo===fields.saude_do_ciclo;
 const cycleEdit=already?{}:patchFor(cycle,fields);
 if(cycle.status_do_ciclo==='aprovacao'&&Object.hasOwn(cycleEdit,'status_do_ciclo'))reject('CYCLE_HUMAN_GATE_REQUIRED');
 return {
  pieceEdits:planned.flatMap(({piece,edit})=>edit?[{id:piece.id,edit}]:[]),
  cycleEdit,
  report:{cycleId:cycle.id,changedCycle:Object.keys(cycleEdit).length>0,piecesChecked:pieces.length,
    piecesChanged:planned.filter(row=>row.edit).length,fromPercent:Number(cycle.percentual_do_ciclo||0),toPercent:result.percentual,
    automaticStatus:result.status,overridePreserved:override,protectedSideEffects:'none'}
 };
}
