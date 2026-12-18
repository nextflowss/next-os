// Isolated operational adapter. Deliberately not imported by the native HTTP
// service, worker or any browser. No provider, ledger, scheduling or auth writes.
import {createHmac} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {canPerform} from '../../base44/shared/nextos-access.ts';
import {planNativeCycleReconciliation,reconciliationError} from './native-cycle-reconciliation-plan.mjs';

const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
const rev=v=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const exactKeys=['empresaId','cycleId','expectedRevision','commandId'];
const validBody=b=>b&&typeof b==='object'&&!Array.isArray(b)&&Object.keys(b).length===exactKeys.length&&exactKeys.every(k=>Object.hasOwn(b,k))&&
 id(b.empresaId)&&id(b.cycleId)&&rev(b.expectedRevision)&&typeof b.commandId==='string'&&/^[A-Za-z0-9:_-]{8,128}$/.test(b.commandId);
const fail=(code,status)=>{throw reconciliationError(code,status);};
const exactRow=(result,code)=>{if(result.rows.length!==1)fail(code);return result.rows[0];};
const safeNumber=v=>Number.isInteger(v)&&v>=0&&v<=100;

export function createNativeManualCycleReconciliation({withTransaction,loadLockedScope,key,clock=()=>new Date()}){
 // loadLockedScope must read and lock the existing canonical session,
 // provider identity, membership and access profile for the transaction;
 // no caller-supplied role, browser JWT claims or staged-actor grant.
 if(typeof withTransaction!=='function'||typeof loadLockedScope!=='function'||!Buffer.isBuffer(key)||key.length!==32)
  throw TypeError('Transactional runtime capability is required');
 return async({token,body}={})=>{
  if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))fail('UNAUTHENTICATED',401);
  if(!validBody(body))fail('INVALID_CYCLE_RECONCILIATION',400);
  try{
   return await withTransaction(async db=>{
    // READ COMMITTED is intentional. Each read after the NOWAIT fences sees
    // all records committed before the protected references/rows were locked.
    await db.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await db.query("SET LOCAL lock_timeout='250ms'");
    await db.query("SET LOCAL statement_timeout='10s'");
    const scope=await loadLockedScope({db,token,companyId:body.empresaId});
    const actor=scope?.user?.id;
    const profile={...scope?.profile,empresa_plano:scope?.company?.plano,empresa_is_plataforma:scope?.company?.is_plataforma===true};
    // Conservatively keep this one-graph action for authenticated internal
    // administrators only. Production ownership is not inferred.
    if(!id(actor)||scope?.company?.id!==body.empresaId||profile.empresa_id!==body.empresaId||profile.user_id!==actor||
      profile.status!=='ativo'||profile.arquivado!==false||profile.papel!=='admin'||
      !['CicloMensal','PecaConteudo','Tarefa'].every(resource=>canPerform(profile,'update',resource)))fail('FORBIDDEN',403);
    const {empresaId:company,cycleId,expectedRevision,commandId}=body;
    const companyLock=await db.query('SELECT company_id FROM nextos_native.operational_company WHERE company_id=$1 AND read_ready FOR UPDATE NOWAIT',[company]);
    if(companyLock.rows.length!==1)fail('CYCLE_RECONCILIATION_NOT_READY');
    const gate=await db.query('SELECT enabled FROM nextos_native.cycle_reconciliation_gate WHERE company_id=$1 AND cycle_id=$2 FOR SHARE NOWAIT',[company,cycleId]);
    if(gate.rows.length!==1||gate.rows[0].enabled!==true)fail('CYCLE_RECONCILIATION_NOT_READY');
    // The anchor's nondeferrable FK fences inserts and moves into this company.
    // Existing records in the nominal tenant are locked regardless of their
    // pre-operation resource/link, fencing moves into this cycle too.
    const fence=await db.query(`SELECT record_id FROM nextos_native.operational_record
      WHERE company_id=$1 ORDER BY resource,record_id LIMIT 2001 FOR SHARE NOWAIT`,[company]);
    if(fence.rows.length>2000)fail('COMPANY_FENCE_LIMIT');
    const fingerprint=createHmac('sha256',key).update(JSON.stringify(['manual_cycle_reconciliation',company,cycleId,actor,expectedRevision])).digest('hex');
    const prev=await db.query(`SELECT actor_id,cycle_id,fingerprint,report FROM nextos_native.cycle_reconciliation_receipt
      WHERE company_id=$1 AND command_id=$2`,[company,commandId]);
    if(prev.rows.length){
      const saved=exactRow(prev,'CYCLE_RECEIPT_UNCONFIRMED');
      if(saved.actor_id!==actor||saved.cycle_id!==cycleId||saved.fingerprint!==fingerprint)fail('COMMAND_REPLAY_CONFLICT');
      return {...saved.report,idempotentReplay:true};
    }
    const canonical=await db.query(`SELECT payload,revision::text FROM nextos_native.operational_record
     WHERE company_id=$1 AND resource='CicloMensal' AND record_id=$2`,[company,cycleId]);
    if(canonical.rows.length!==1)fail('CYCLE_NOT_FOUND',404);
    const {payload:cycle,revision}=canonical.rows[0];
    if(revision!==expectedRevision)fail('CYCLE_REVISION_CHANGED');
    const client=id(cycle?.cliente_id)?(await db.query(`SELECT payload FROM nextos_native.client
      WHERE company_id=$1 AND client_id=$2 FOR SHARE NOWAIT`,[company,cycle.cliente_id])).rows[0]?.payload:null;
    const contract=id(cycle?.contrato_id)?(await db.query(`SELECT payload FROM nextos_native.operational_record
      WHERE company_id=$1 AND resource='Contrato' AND record_id=$2`,[company,cycle.contrato_id])).rows[0]?.payload:null;
    const read=async(resource,order)=>db.query(`SELECT revision::text, payload FROM nextos_native.operational_record
      WHERE company_id=$1 AND resource=$2 AND payload->>'ciclo_mensal_id'=$3
      ORDER BY payload->>$4,record_id LIMIT 500`,[company,resource,cycleId,order]);
    const tasks=(await read('Tarefa','ordem')).rows.map(x=>x.payload);
    const pieces=(await read('PecaConteudo','ordem_da_peca')).rows;
    const agenda=(await read('Agenda','data')).rows.map(x=>x.payload);
    const now=clock(),plan=planNativeCycleReconciliation({company,cycle,tasks,pieces:pieces.map(x=>x.payload),agenda,client,contract,now});
    if(!safeNumber(plan.report.fromPercent)||!safeNumber(plan.report.toPercent))fail('CYCLE_PROGRESS_UNCONFIRMED');
    // No absolute field from browser input. All patches are internal original
    // outputs; audit, affected row and old/new revision stay in one transaction.
    const effects=[];
    async function write(resource,payload,oldRevision,patch){
      if(!rev(oldRevision))fail('CYCLE_REVISION_UNCONFIRMED');
      const updatedDate=now.toISOString();
      const expected={...payload,...patch,updated_date:updatedDate};
      const next=(BigInt(oldRevision)+1n).toString();
      const out=await db.query(`UPDATE nextos_native.operational_record SET payload=payload||$5::jsonb,revision=revision+1
       WHERE company_id=$1 AND resource=$2 AND record_id=$3 AND revision=$4::bigint
       RETURNING payload,revision::text`,[company,resource,payload.id,oldRevision,JSON.stringify({...patch,updated_date:updatedDate})]);
      if(out.rowCount!==1||out.rows[0]?.revision!==next||!isDeepStrictEqual(out.rows[0].payload,expected))fail('CYCLE_WRITE_UNCONFIRMED');
      effects.push({resource,record:payload.id,priorRevision:oldRevision,newRevision:next,
        originalCommand:resource==='CicloMensal'?'cycle_status_recalculated':'piece_status_recalculated',
        reason:'manual_cycle_reconciliation',fields:Object.keys(patch).sort()});
      return next;
    }
    const rowsById=new Map(pieces.map(piece=>[piece.payload.id,piece]));
    for(const {id:pieceId,edit} of plan.pieceEdits){
      const piece=rowsById.get(pieceId);
      if(!piece)fail('CYCLE_GRAPH_RELATION_UNCONFIRMED');
      await write('PecaConteudo',piece.payload,piece.revision,edit);
    }
    const nextRevision=plan.report.changedCycle?await write('CicloMensal',cycle,revision,plan.cycleEdit):revision;
    const report={...plan.report,revision:nextRevision,auditRecorded:true};
    const receipt=await db.query(`INSERT INTO nextos_native.cycle_reconciliation_receipt
      (company_id,command_id,cycle_id,actor_id,fingerprint,report,effects) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb)
      RETURNING command_id`,[company,commandId,cycleId,actor,fingerprint,JSON.stringify(report),JSON.stringify(effects)]);
    if(receipt.rowCount!==1||receipt.rows[0]?.command_id!==commandId)fail('CYCLE_AUDIT_UNCONFIRMED');
    return {...report,idempotentReplay:false};
   });
  }catch(error){
   if(['55P03','40P01','40001','23505'].includes(error?.code))fail('CYCLE_GRAPH_BUSY_RETRY');
   throw error;
  }
 };
}
