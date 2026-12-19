// The production cycle scope owns the graph fence; no synthetic sessions or releases.
import { isDeepStrictEqual } from 'node:util';
import { canPerform } from '../../base44/shared/nextos-access.ts';
import { loadNativeCycleLockedScope } from './native-cycle-locked-scope.mjs';
import { cyclePieceEvidenceSql, evaluateCyclePieceEvidence } from './native-cycle-piece-metadata-preflight.mjs';
import { isCurrentCycleReconciliationWindow } from './native-cycle-current-window.mjs';

const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};

export async function lockCyclePieceProof({db,token,scope,company,cycleId,piece,now}){
 if(scope.profile.papel!=='admin'||piece?.ciclo_mensal_id!==cycleId) fail(403,'FORBIDDEN');
 const locked=await loadNativeCycleLockedScope({db,token,companyId:company,cycleId,release:true});
 if(!locked||locked.user.id!==scope.user.id||locked.profile.id!==scope.profile.id||
    locked.lockedCompanyId!==company||locked.lockedCycleId!==cycleId)
  fail(403,'FORBIDDEN');
 const profile={...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true};
 if(!['CicloMensal','PecaConteudo','Tarefa'].every(resource=>canPerform(profile,'update',resource)))
  fail(403,'FORBIDDEN');
 // Same fence as the existing reconciliation: the company row denies inserts
 // and moves into this scope while all current graph rows are locked in order.
 const tenantRows=await db.query(`SELECT record_id FROM nextos_native.operational_record
  WHERE company_id=$1 ORDER BY resource,record_id LIMIT 2001 FOR SHARE NOWAIT`,[company]);
 if(tenantRows.rows.length>2000)fail(409,'COMPANY_FENCE_LIMIT');
 const evidence=await db.query(cyclePieceEvidenceSql,[company,cycleId]);
 const graph=evidence.rows.length===1?evidence.rows[0]:null;
 if(!graph?.cycle||!Array.isArray(graph.pieces)||!locked.client||locked.client.id!==graph.cycle.cliente_id||
    locked.client.empresa_id!==company||piece.cliente_id!==locked.client.id)
  fail(409,'PIECE_CONTEXT_REVIEW_REQUIRED');
 const contracts=await db.query(`SELECT payload FROM nextos_native.operational_record
  WHERE company_id=$1 AND resource='Contrato' AND record_id=$2`,[company,graph.cycle.contrato_id??null]);
 const contract=contracts.rows.length===1?contracts.rows[0].payload:null;
 if(!isCurrentCycleReconciliationWindow({cycle:graph.cycle,contract,now})||
    (locked.client.arquivado!==false &&
      !(locked.client.arquivado==null&&locked.client.legacyActiveWithoutArchive===true)))
  fail(409,'CYCLE_CURRENT_WINDOW_REQUIRED');
 const target=graph.pieces.filter(row=>row.id===piece.id);
 if(target.length!==1||!isDeepStrictEqual(target[0],piece))fail(409,'PIECE_REVISION_CHANGED');
 // Check the whole graph first, never let dropping siblings make a cycle look
 // current. A second target-only check is safe only with the same cycle result.
 const whole=evaluateCyclePieceEvidence({company,cycleId,row:graph,now});
 if(whole.scope!=='confirmed')fail(409,'CYCLE_PIECE_RECALCULATION_REQUIRED');
 // Use the exact per-piece proof against both task streams, without truncating
 // the cycle graph or scoring its siblings as though the target were alone.
 if(!evaluateCyclePieceEvidence({company,cycleId,row:graph,now,onlyPieceId:piece.id}).eligible)
  fail(409,'CYCLE_PIECE_RECALCULATION_REQUIRED');
}
