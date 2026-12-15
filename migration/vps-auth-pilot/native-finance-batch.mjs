import {createHmac} from 'node:crypto';
import {canPerform} from '../../base44/shared/nextos-access.ts';
import {makeBatchPlan,moneyCents,BATCH_METHODS} from '../../src/features/os/financeiro/batchSettlement.js';

const id=/^[A-Za-z0-9_-]{1,120}$/;
const validId=v=>typeof v==='string'&&id.test(v);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
const invalid=()=>fail(400,'INVALID_BATCH_PLAN');
const dates=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
const positive=v=>{if(typeof v!=='number'&&!/^\d{1,12}(?:[.,]\d{1,2})?$/.test(typeof v==='string'?v:''))invalid();let n;try{n=moneyCents(v);}catch{invalid();}if(n<=0||!Number.isSafeInteger(n))invalid();return n;};

export function normalizeFinanceBatch(body){
 if(!plain(body)||!validId(body.empresaId)||typeof body.batchId!=='string'||!/^[A-Za-z0-9_-]{8,80}$/.test(body.batchId)||
 !Array.isArray(body.accounts)||body.accounts.length<1||body.accounts.length>50||!Array.isArray(body.methods)||body.methods.length<1||
 body.methods.length>BATCH_METHODS.length||!dates(body.date)||Object.keys(body).some(k=>!['operation','empresaId','batchId','accounts','methods','date'].includes(k)))invalid();
 const accounts=body.accounts.map(a=>{
  if(!plain(a)||!validId(a.id)||!['conta_receber','conta_pagar'].includes(a.natureza)||
   (a.data_vencimento!==''&&!dates(a.data_vencimento))||Object.keys(a).some(k=>!['id','natureza','saldo_aberto','data_vencimento'].includes(k)))invalid();
  return {id:a.id,natureza:a.natureza,saldo_aberto:positive(a.saldo_aberto)/100,data_vencimento:a.data_vencimento};
 });
 const methods=body.methods.map(m=>{
  if(!plain(m)||!BATCH_METHODS.some(x=>x.value===m.method)||Object.keys(m).some(k=>!['method','amount'].includes(k)))invalid();
  return {method:m.method,amount:positive(m.amount)/100};
 });
 let plan;try{plan=makeBatchPlan(accounts,methods,body.date,body.batchId);}catch{invalid();}
 // Preserve the original deterministic oldest-due-first allocation. No names,
 // client-supplied identity, server fields or arbitrary command IDs.
 return {empresaId:body.empresaId,batchId:body.batchId,accounts:[...accounts].sort((a,b)=>a.id.localeCompare(b.id)),methods,date:body.date,plan};
}
export async function executeNativeFinanceBatch({db,scope,intent,key,executeLine}){
 const {empresaId,batchId,accounts,methods,date,plan}=intent;
 if(!canPerform({...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true},'update','Financeiro'))fail(403,'FORBIDDEN');
 const gate=await db.query('SELECT settlement_ready FROM nextos_native.operational_finance_gate WHERE company_id=$1',[empresaId]);
 if(gate.rows.length!==1||gate.rows[0].settlement_ready!==true)fail(503,'NATIVE_FINANCIAL_NOT_READY');
 const fingerprint=createHmac('sha256',key).update('finance-batch\0'+JSON.stringify([empresaId,scope.user.id,batchId,accounts,methods,date])).digest('hex');
 const prev=await db.query('SELECT actor_id,fingerprint,line_count FROM nextos_native.operational_finance_batch WHERE company_id=$1 AND batch_id=$2',[empresaId,batchId]);
 if(prev.rows.length>1)fail(503,'NATIVE_BATCH_UNCONFIRMED');
 const prior=prev.rows[0];
 if(prior&&(prior.actor_id!==scope.user.id||prior.fingerprint!==fingerprint||prior.line_count!==plan.lines.length))fail(409,'BATCH_REPLAY_CONFLICT');
 if(!prior){
  for(const a of accounts){
   const result=await db.query("SELECT payload FROM nextos_native.operational_record WHERE company_id=$1 AND resource='Financeiro' AND record_id=$2 FOR UPDATE",[empresaId,a.id]);
   const row=result.rows.length===1?result.rows[0].payload:null;
   if(!row||row.empresa_id!==empresaId||row.id!==a.id)fail(404,'RECORD_NOT_FOUND');
   if(row.arquivado===true||['pago','cancelado'].includes(row.status_pagamento)||row.natureza!==a.natureza||
    row.saldo_aberto!==a.saldo_aberto||String(row.data_vencimento||'')!==a.data_vencimento)fail(409,'BATCH_BALANCE_CHANGED');
  }
 }
 // Do not adopt standalone receipts or half-completed imports as an atomic batch.
 const existing=await db.query('SELECT command_id FROM nextos_native.operational_finance_command WHERE company_id=$1 AND command_id=ANY($2::text[])',[empresaId,plan.lines.map(l=>l.commandId)]);
 if(existing.rows.length!==(prior?plan.lines.length:0))fail(409,'BATCH_HISTORY_CONFLICT');
 const results=[];
 for(const line of plan.lines){
  const result=await executeLine({operation:'settle_financial',empresaId,id:line.account.id,commandId:line.commandId,
   data:{valor:line.cents/100,data_pagamento:line.date,metodo_pagamento:line.method,observacao:'Baixa em lote '+batchId}});
  if(!result?.record?.id||result.record.id!==line.account.id||!result.settlement?.id||
   result.settlement.baixa_id!==line.commandId||result.settlement.financeiro_origem_id!==line.account.id||
   result.settlement.total_previsto!==line.cents/100||result.settlement.metodo_pagamento!==line.method||
   result.settlement.data_pagamento!==line.date||result.idempotentReplay!==Boolean(prior))fail(503,'NATIVE_BATCH_UNCONFIRMED');
  results.push(result);
 }
 if(!prior){
  const r=await db.query('INSERT INTO nextos_native.operational_finance_batch(company_id,batch_id,actor_id,fingerprint,line_count) VALUES($1,$2,$3,$4,$5)',[empresaId,batchId,scope.user.id,fingerprint,results.length]);
  if(r.rowCount!==1)fail(503,'NATIVE_BATCH_UNCONFIRMED');
 }
 return {batchId,results,summary:{accounts:accounts.length,lines:results.length,totalCents:plan.total,receivedCents:plan.received,remainingCents:plan.remaining},auditRecorded:true,idempotentReplay:Boolean(prior)};
}
