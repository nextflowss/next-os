// Operator-only evidence helper. Not loaded by the native server or browser.
import { calculatePiece } from '../../base44/shared/production-piece-calculation.ts';
import { calculateCycle, cycleStatus, pieceStatus, legacyCycleHealth } from '../../base44/shared/production-cycle-calculation.ts';
import { isCurrentCycleReconciliationWindow } from './native-cycle-current-window.mjs';
import { planNativeCycleReconciliation } from './native-cycle-reconciliation-plan.mjs';


const recordId = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(v);
const archived = v => typeof v?.arquivado === 'boolean';
const empty = v => v === null || v === undefined || v === '';
const textPresent = v => typeof v === 'string' && v.trim().length > 0;
const wellTypedText = v => v == null || typeof v === 'string';
const terminal = new Set(['concluido', 'cancelado']);
const cycleStates = new Set(['planejamento','em_andamento','revisao','aprovacao','concluido','atrasado','cancelado']);
const optionalBoolean = v => v == null || typeof v === 'boolean';
const editable = new Set(['briefing', 'roteiro', 'producao', 'revisao_interna']);
const identifiersAgree = (a, b) => empty(a) || empty(b) || a === b;
const same = (row, company) => row && recordId(row.id) && row.empresa_id === company && archived(row);
const noSourceDrift = (row, next) => row.status_automatico_calculado === next.status && row.status_recalculo_hash === next.hash;

// One consistent read, nominal cycle, current read-ready company only.
// Two task streams intentionally mirror loadCycleGraph and loadPieceTasks, which
// do not use the same predicate. Cap like the original, never prove from partial rows.
// The output of this SQL must remain in process, not logs or external tools.
export const cyclePieceEvidenceSql = `
WITH cycle AS MATERIALIZED (
 SELECT r.payload
 FROM nextos_native.operational_record r
 JOIN nextos_native.operational_company c ON c.company_id=r.company_id AND c.read_ready
 WHERE r.company_id=$1 AND r.resource='CicloMensal' AND r.record_id=$2
), graph AS MATERIALIZED (
 SELECT x.resource,item.record_id,item.payload
 FROM (VALUES ('Tarefa'),('PecaConteudo'),('Agenda')) AS x(resource)
 CROSS JOIN LATERAL (
   SELECT r.record_id,r.payload FROM nextos_native.operational_record r
   WHERE EXISTS (SELECT 1 FROM cycle) AND r.company_id=$1 AND r.resource=x.resource
    AND r.payload->>'ciclo_mensal_id'=$2 ORDER BY r.record_id LIMIT 500
 ) item
), piece_tasks AS MATERIALIZED (
 SELECT p.record_id AS piece_id,t.payload
 FROM graph p
 CROSS JOIN LATERAL (
  SELECT r.payload FROM nextos_native.operational_record r
  WHERE r.company_id=$1 AND r.resource='Tarefa' AND r.payload->>'peca_conteudo_id'=p.record_id
  ORDER BY r.record_id LIMIT 500
 ) t
 WHERE p.resource='PecaConteudo'
)
SELECT (SELECT payload FROM cycle) AS cycle,
 COALESCE((SELECT jsonb_agg(payload) FROM graph WHERE resource='Tarefa'),'[]'::jsonb) AS tasks,
 COALESCE((SELECT jsonb_agg(payload) FROM graph WHERE resource='PecaConteudo'),'[]'::jsonb) AS pieces,
 COALESCE((SELECT jsonb_agg(payload) FROM graph WHERE resource='Agenda'),'[]'::jsonb) AS agenda,
 COALESCE((SELECT jsonb_object_agg(piece_id,tasks) FROM (
   SELECT piece_id,jsonb_agg(payload) AS tasks FROM piece_tasks GROUP BY piece_id
 ) grouped),'{}'::jsonb) AS piece_tasks
`;

function cycleBlock({ cycle, tasks, pieces, agenda }, company, cycleId, now) {
 if (!same(cycle, company) || cycle.id !== cycleId || !recordId(cycle.cliente_id) ||
     cycle.arquivado !== false || !empty(cycle.projeto_id) || !cycleStates.has(cycle.status_do_ciclo) ||
     !optionalBoolean(cycle.status_override_ativo)) return 'cycle_context';
 if (![tasks, pieces, agenda].every(group => Array.isArray(group) && group.length < 500)) return 'scope_limit';
 const scoped = row => same(row, company) && row.ciclo_mensal_id === cycleId && empty(row.projeto_id)
  && identifiersAgree(row.cliente_id, cycle.cliente_id);
 if (![tasks,pieces,agenda].every(group => new Set(group.map(row=>row?.id)).size === group.length && group.every(scoped))) return 'graph_relation';
 const byPiece = new Map(pieces.map(piece=>[piece.id,piece]));
 if ([...tasks,...agenda].some(row => !empty(row.peca_conteudo_id) &&
    (!byPiece.has(row.peca_conteudo_id) || !identifiersAgree(row.cliente_id, byPiece.get(row.peca_conteudo_id).cliente_id)))) return 'graph_relation';
 const status = cycleStatus(cycle);
 const next = calculateCycle(cycle,tasks,pieces,agenda,now);
 if (terminal.has(status) || terminal.has(next.status)) return 'terminal_cycle';
 const effective = cycle.status_override_ativo === true ? status : next.status;
 // Exact original shortcut for distinct timestamps and ordinary recalculate_piece,
 // intentionally not the original all-fields-equal fallback.
 if (!noSourceDrift(cycle,next) || effective !== status ||
    Number(cycle.total_tarefas || 0) !== next.totalTasks ||
    Number(cycle.tarefas_concluidas || 0) !== next.completedTasks ||
    Number(cycle.percentual_do_ciclo || 0) !== next.percentual ||
    cycle.saude_do_ciclo !== legacyCycleHealth(next.health)) return 'cycle_recalculation_required';
 return null;
}

function pieceBlock(piece, pieceTasks, cycleTasks, company, cycle) {
 if (piece.arquivado !== false || piece.publicado !== false || !editable.has(piece.status_da_peca) || !optionalBoolean(piece.status_override_ativo)) return 'piece_not_editable';
 if (piece.cliente_id !== cycle.cliente_id || !recordId(piece.responsavel_id) ||
    ![piece.nome_peca,piece.tipo_de_peca,piece.prazo].every(textPresent) ||
    ![piece.tema_titulo,piece.legenda_pronta].every(wellTypedText)) return 'piece_context';
 if (!Array.isArray(pieceTasks) || pieceTasks.length >= 500) return 'scope_limit';
 const indexed = new Map(pieceTasks.map(task=>[task?.id,task]));
 if (indexed.size !== pieceTasks.length || pieceTasks.some(task =>
    !same(task,company) || task.peca_conteudo_id !== piece.id || !empty(task.projeto_id) ||
    !identifiersAgree(task.ciclo_mensal_id,cycle.id) || !identifiersAgree(task.cliente_id,piece.cliente_id)) ||
    cycleTasks.some(task=>task.peca_conteudo_id === piece.id && !indexed.has(task.id))) return 'graph_relation';
 const next = calculatePiece(piece,pieceTasks);
 const status = pieceStatus(piece);
 const effective = piece.status_override_ativo === true ? status : next.status;
 return !noSourceDrift(piece,next) || effective !== status || piece.publicado !== (status === 'publicado')
  ? 'piece_recalculation_required' : null;
}

// Aggregates only. Not permission proof, not an operation, never a write grant.
// A future write must re-evaluate this proof within its own transaction.
export function evaluateCyclePieceEvidence({ company, cycleId, row, now, onlyPieceId }) {
 if (!recordId(company) || !recordId(cycleId) || !row ||
   !(now instanceof Date) || !Number.isFinite(now.getTime())) throw Error('INVALID_CYCLE_PREFLIGHT');
 if (!row.cycle) return { eligible:0,total:0,scope:'unconfirmed',blockers:{} };
 const blocker = cycleBlock(row,company,cycleId,now);
 const pieces = Array.isArray(row.pieces) ? row.pieces : [];
 const counts = { eligible:0,total:pieces.length,scope:blocker || 'confirmed',blockers:{} };
 if (blocker) {
  if (pieces.length > 0) counts.blockers[blocker] = pieces.length;
  return counts;
 }
 if (!row.piece_tasks || typeof row.piece_tasks !== 'object' || Array.isArray(row.piece_tasks)) throw Error('INVALID_CYCLE_PREFLIGHT');
 for (const piece of pieces) {
  if(onlyPieceId!==undefined&&piece.id!==onlyPieceId)continue;
  const failure = pieceBlock(piece,Object.hasOwn(row.piece_tasks,piece.id)?row.piece_tasks[piece.id]:[],row.tasks,company,row.cycle);
  if (failure) counts.blockers[failure] = (counts.blockers[failure] || 0) + 1;
  else counts.eligible++;
 }
 return counts;
}

// Read-only projection. Never returns a patch, authorization, client data,
// record IDs, or a promise that the later locked transaction will succeed.
export function projectCyclePieceReconciliation({ company, cycleId, row, now }) {
 const blocked = code => ({ eligibleAfter:0, safePlan:false, gateOpen:row?.gate===true, block:code });
 if (!recordId(company) || !recordId(cycleId) || !row || !(now instanceof Date) ||
     !Number.isFinite(now.getTime())) throw Error('INVALID_CYCLE_PREFLIGHT');
 if (!row.cycle || row.cycle.empresa_id!==company || row.cycle.id!==cycleId)
  return blocked('CYCLE_CONTEXT_UNCONFIRMED');
 if (!isCurrentCycleReconciliationWindow({cycle:row.cycle,contract:row.contract,now}))
  return blocked('CYCLE_CURRENT_WINDOW_REQUIRED');
 // Mirror lock_scope's projection; an explicit null or unrelated client is
 // not the verified legacy case.
 const canonical=row.client;
 const client=canonical?{...canonical,legacyActiveWithoutArchive:
   !Object.hasOwn(canonical,'arquivado') && canonical.status==='ativo' &&
   !['arquivado_em','arquivado_por','motivo_arquivamento'].some(key=>Object.hasOwn(canonical,key))}:null;
 let plan;
 try {
  plan=planNativeCycleReconciliation({...row,company,client,now});
 } catch (error) {
  if (error?.status!==409 || !/^[A-Z_]+$/.test(error.code??'')) throw error;
  return blocked(error.code);
 }
 const changes=new Map(plan.pieceEdits.map(({id,edit})=>[id,edit]));
 const projected={
  ...row,cycle:{...row.cycle,...plan.cycleEdit},
  pieces:row.pieces.map(piece=>({...piece,...changes.get(piece.id)})),
 };
 const evidence=evaluateCyclePieceEvidence({company,cycleId,row:projected,now});
 return {eligibleAfter:evidence.eligible,safePlan:true,gateOpen:row.gate===true,block:null};
}
