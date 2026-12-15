import {createHmac,randomUUID} from 'node:crypto';
const id=/^[A-Za-z0-9_-]{1,120}$/;
const command=/^[A-Za-z0-9:_-]{8,110}$/;
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const fail=(status,code)=>Object.assign(Error(code),{status,code});
const bad=()=>{throw fail(400,'INVALID_FINANCIAL_COMMAND');};
const validId=x=>typeof x==='string'&&id.test(x);
// Normalize the original service's aliases into one explicit, stable intent.
// A payment date must be explicit so retry after midnight cannot change intent.
export function normalizeNativeSettlement(body){
 if(body.operation!=='settle_financial'||!validId(body.id)||!command.test(body.commandId??'')||!plain(body.data))bad();
 const d=body.data,allowed=['valor','amount','data_pagamento','payment_date','metodo_pagamento','payment_method','comprovante_url','proof_url','observacao','observacoes'];
 if(Object.keys(d).some(k=>!allowed.includes(k)))bad();
 const alias=(a,b)=>{if(Object.hasOwn(d,a)&&Object.hasOwn(d,b)&&d[a]!==d[b])bad();return d[a]??d[b];};
 const raw=alias('valor','amount');
 if(typeof raw!=='number'&&!(typeof raw==='string'&&/^\d{1,12}(?:\.\d{1,2})?$/.test(raw)))bad();
 const valor=Number(raw),centavos=Math.round(valor*100);
 if(!Number.isSafeInteger(centavos)||centavos<=0||Math.abs(valor*100-centavos)>0.000001)bad();
 const date=alias('data_pagamento','payment_date');
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))bad();
 const parsed=new Date(date+'T12:00:00Z');if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)bad();
 const str=(v,max)=>{if(v===undefined||v===null)return '';if(typeof v!=='string'||v.includes('\0')||v.length>max)bad();return v.trim();};
 return {operation:'settle_financial',empresaId:body.empresaId,id:body.id,commandId:body.commandId,origin:'funcao_backend',
  data:{valor:centavos/100,data_pagamento:date,metodo_pagamento:str(alias('metodo_pagamento','payment_method'),80),comprovante_url:str(alias('comprovante_url','proof_url'),5000),observacao:str(alias('observacao','observacoes'),500)}};
}
export function normalizeNativeReversal(body){
 if(body.operation!=='reverse_financial'||!validId(body.id)||typeof body.commandId!=='string'||!command.test(body.commandId)||!plain(body.data)||
  Object.keys(body.data).length!==2||!validId(body.data.movementId)||typeof body.data.data_estorno!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(body.data.data_estorno))bad();
 const date=body.data.data_estorno,parsed=new Date(date+'T12:00:00Z');
 if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)bad();
 return {operation:'reverse_financial',empresaId:body.empresaId,id:body.id,commandId:body.commandId,origin:'funcao_backend',data:{movementId:body.data.movementId,data_estorno:date}};
}
export async function createFinanceSettlementAdapter({db,scope,body,key,readRecord,finance}){
 const companyId=body.empresaId,actor=scope.user.id,reversal=body.operation==='reverse_financial';
 const gate=await db.query('SELECT settlement_ready FROM nextos_native.operational_finance_gate WHERE company_id=$1',[companyId]);
 if(gate.rows.length!==1||gate.rows[0].settlement_ready!==true)throw fail(503,'NATIVE_FINANCIAL_NOT_READY');
 const fingerprint=createHmac('sha256',key).update((reversal?'finance-reversal\0':'finance-settlement\0')+JSON.stringify([companyId,actor,body.id,body.data])).digest('hex');
 const prior=(await db.query('SELECT actor_id,source_id,movement_id,fingerprint FROM nextos_native.operational_finance_command WHERE company_id=$1 AND command_id=$2',[companyId,body.commandId])).rows[0]??null;
 if(prior&&(prior.actor_id!==actor||prior.source_id!==body.id||prior.fingerprint!==fingerprint))throw fail(409,'COMMAND_REPLAY_CONFLICT');
 if(!prior&&(await db.query('SELECT 1 FROM nextos_native.operational_task_command WHERE company_id=$1 AND command_id=$2',[companyId,body.commandId])).rows.length)throw fail(409,'COMMAND_REPLAY_CONFLICT');
 let movementId=null,sourceUpdated=false,cashEvent=false,sourceEvent=false,failedRead=false;
 const check=async fn=>{try{return await fn();}catch(e){failedRead=true;throw e;}};
 const originalGet=finance.get,originalFilter=finance.filter;
 finance.get=id=>check(()=>id===body.id?readRecord('Financeiro',id,true):originalGet(id));
 finance.filter=(...args)=>check(()=>originalFilter(...args));
 finance.create=async data=>{
  if(prior||movementId||failedRead||data.empresa_id!==companyId||data.financeiro_origem_id!==body.id||
   data.baixa_id!==body.commandId||data.chave_idempotencia!=='financeiro:baixa:'+body.id+':'+body.commandId+(reversal?':estorno':':movimento')||
   !['entrada_avulsa','saida_avulsa'].includes(data.natureza)||data.status_pagamento!=='pago')
    throw fail(409,'FINANCIAL_MOVEMENT_MISMATCH');
  if(reversal){
   const target=await readRecord('Financeiro',body.data.movementId,true);
   const source=await readRecord('Financeiro',body.id,true);
   if(!target||!source||target.arquivado===true||target.financeiro_origem_id!==body.id||!['parcial','total'].includes(target.baixa_tipo)||
      data.baixa_tipo!=='estorno'||data.baixa_estorno_de_id!==body.data.movementId||
      data.data_pagamento!==body.data.data_estorno||data.total_previsto!==Number(target.total_previsto)||
      data.metodo_pagamento!==String(target.metodo_pagamento||'')||data.comprovante_url!==''||
      data.tipo_movimento!==(source.tipo_movimento==='saida'?'entrada':'saida')||
      data.natureza!==(data.tipo_movimento==='entrada'?'entrada_avulsa':'saida_avulsa'))
    throw fail(409,'FINANCIAL_MOVEMENT_MISMATCH');
  }else if(!['parcial','total'].includes(data.baixa_tipo)||data.total_previsto!==body.data.valor||data.metodo_pagamento!==body.data.metodo_pagamento||
   data.data_pagamento!==body.data.data_pagamento||data.comprovante_url!==body.data.comprovante_url)
    throw fail(409,'FINANCIAL_MOVEMENT_MISMATCH');
  const timestamp=new Date().toISOString(),id=randomUUID(),payload={...data,id,arquivado:false,created_date:timestamp,updated_date:timestamp};
  const r=await db.query(`INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload)
    VALUES($1,'Financeiro',$2,$3::jsonb) RETURNING payload`,[companyId,id,JSON.stringify(payload)]);
  if(r.rowCount!==1||r.rows[0].payload.id!==id)throw fail(503,'NATIVE_WRITE_UNCONFIRMED');
  movementId=id;return r.rows[0].payload;
 };
 finance.update=async(id,patch)=>{
  const fields=new Set(['status_pagamento','saude_financeira','total_baixado','saldo_aberto','data_pagamento','dias_para_vencer','observacoes',...(reversal?[]:['ultima_baixa_em'])]);
  if(id!==body.id||failedRead||!plain(patch)||Object.keys(patch).length!==fields.size||Object.keys(patch).some(k=>!fields.has(k))||sourceUpdated||(!prior&&!movementId))throw fail(409,'FINANCIAL_SOURCE_MISMATCH');
  const current=await readRecord('Financeiro',id,true);
  if(!current||current.arquivado===true||!['conta_receber','conta_pagar'].includes(current.natureza))throw fail(409,'FINANCIAL_SOURCE_MISMATCH');
  if(prior){
   // Core has independently matched historical movement and active balance.
   // A retry never changes timestamps or creates a second cash/source event.
   if(current.total_baixado!==patch.total_baixado||current.saldo_aberto!==patch.saldo_aberto)throw fail(409,'FINANCIAL_HISTORY_INCOMPLETE');
   sourceUpdated=true;return current;
  }
  const next={...current,...patch,updated_date:new Date().toISOString()};
  const r=await db.query(`UPDATE nextos_native.operational_record SET payload=$3::jsonb,revision=revision+1
    WHERE company_id=$1 AND resource='Financeiro' AND record_id=$2 RETURNING payload`,[companyId,id,JSON.stringify(next)]);
  if(r.rowCount!==1)throw fail(503,'NATIVE_WRITE_UNCONFIRMED');
  sourceUpdated=true;return r.rows[0].payload;
 };
 async function capture(event){
  if(event.empresa_id!==companyId||event.usuario_id!==actor||event.entidade!=='Financeiro')throw fail(403,'NATIVE_EVENT_NOT_AVAILABLE');
  if(!prior&&movementId&&event.comando==='nextos_create_Financeiro'&&event.registro_id===movementId&&event.correlation_id===body.commandId+':cash'&&!cashEvent){
   cashEvent=true;return {id:movementId};
  }
  if(sourceUpdated&&event.comando==='nextos_update_Financeiro'&&event.registro_id===body.id&&event.correlation_id===body.commandId&&!sourceEvent){
   sourceEvent=true;return {id:body.id};
  }
  throw fail(403,'NATIVE_EVENT_NOT_AVAILABLE');
 }
 async function confirm(payload){
  if(failedRead||!sourceUpdated||!sourceEvent||payload.auditRecorded!==true||payload.commandId!==body.commandId||
   payload.record?.id!==body.id||payload.settlement?.baixa_id!==body.commandId||payload.settlement?.financeiro_origem_id!==body.id||
   (reversal&&(payload.settlement.baixa_tipo!=='estorno'||payload.settlement.baixa_estorno_de_id!==body.data.movementId)))
    throw fail(503,'NATIVE_FINANCIAL_UNCONFIRMED');
  if(prior){
   if(payload.idempotentReplay!==true||payload.settlement.id!==prior.movement_id||movementId!==null||cashEvent)
    throw fail(409,'COMMAND_REPLAY_CONFLICT');
   return;
  }
  if(payload.idempotentReplay!==false||!cashEvent||payload.settlement.id!==movementId)throw fail(503,'NATIVE_FINANCIAL_UNCONFIRMED');
  const result=await db.query(`INSERT INTO nextos_native.operational_finance_command(company_id,command_id,actor_id,source_id,movement_id,fingerprint)
   VALUES($1,$2,$3,$4,$5,$6)`,[companyId,body.commandId,actor,body.id,movementId,fingerprint]);
  if(result.rowCount!==1)throw fail(503,'NATIVE_AUDIT_UNAVAILABLE');
 }
 return {capture,confirm};
}
