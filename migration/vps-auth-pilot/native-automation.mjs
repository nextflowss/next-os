import {createHmac,randomUUID} from 'node:crypto';
import {canPerform} from '../../base44/shared/nextos-access.ts';
import {buildContractFinancialSchedule} from '../../src/services/contratos/contract-financial-schedule.js';

const id=/^[A-Za-z0-9_-]{1,120}$/;
const validId=v=>typeof v==='string'&&id.test(v);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
const invalid=()=>fail(400,'INVALID_AUTOMATION_COMMAND');
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
export function normalizeNativeAutomation(body){
 if(!plain(body)||!validId(body.empresaId)||typeof body.commandId!=='string'||!/^[A-Za-z0-9_-]{8,60}$/.test(body.commandId))invalid();
 if(body.operation==='generate_contract_financial'){
  if(!validId(body.contractId)||Object.keys(body).some(k=>!['operation','empresaId','contractId','commandId'].includes(k)))invalid();
  return {kind:'contract_schedule',companyId:body.empresaId,sourceId:body.contractId,commandId:body.commandId};
 }
 if(body.operation!=='create_recurring_tasks'||!validId(body.sourceTaskId)||!plain(body.data)||Object.keys(body).some(k=>!['operation','empresaId','sourceTaskId','commandId','data'].includes(k)))invalid();
 const d=body.data;
 if(Object.keys(d).some(k=>!['frequency','interval','start_date','end_date','weekdays','day_of_month'].includes(k))||
  !['daily','weekly','monthly'].includes(d.frequency)||!Number.isInteger(d.interval)||d.interval<1||d.interval>12||!date(d.start_date)||!date(d.end_date)||d.end_date<d.start_date)invalid();
 const data={frequency:d.frequency,interval:d.interval,start_date:d.start_date,end_date:d.end_date};
 if(d.weekdays!==undefined){
  if(d.frequency!=='weekly'||!Array.isArray(d.weekdays)||!d.weekdays.length||d.weekdays.length>7||d.weekdays.some(n=>!Number.isInteger(n)||n<0||n>6))invalid();
  data.weekdays=[...new Set(d.weekdays)].sort((a,b)=>a-b);
 }
 if(d.day_of_month!==undefined){
  if(d.frequency!=='monthly'||!Number.isInteger(d.day_of_month)||d.day_of_month<1||d.day_of_month>31)invalid();
  data.day_of_month=d.day_of_month;
 }
 return {kind:'task_recurrence',companyId:body.empresaId,sourceId:body.sourceTaskId,commandId:body.commandId,data};
}
// This adapter intentionally supports only creation of missing contract
// installments or recurring tasks. It cannot delete or rewrite older records.
export async function prepareNativeAutomation({db,scope,intent,key,entities,readRecord}){
 const {kind,companyId,sourceId,commandId}=intent,isContract=kind==='contract_schedule',resource=isContract?'Financeiro':'Tarefa';
 const profile={...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true};
 if(!canPerform(profile,isContract?'update':'create',isContract?'Contrato':'Tarefa'))fail(403,'FORBIDDEN');
 const gate=await db.query('SELECT contract_schedule_ready,recurrence_ready FROM nextos_native.operational_automation_gate WHERE company_id=$1',[companyId]);
 if(gate.rows.length!==1||gate.rows[0][isContract?'contract_schedule_ready':'recurrence_ready']!==true)fail(503,'NATIVE_AUTOMATION_NOT_READY');
 const original=await readRecord(isContract?'Contrato':'Tarefa',sourceId,true);
 if(!original)fail(404,'RECORD_NOT_FOUND');
 if(original.arquivado===true||(isContract?original.status_contrato!=='ativo':original.status==='cancelada'))fail(409,'AUTOMATION_SOURCE_CLOSED');
 const internalId='auto:'+kind+':'+commandId;
 let body,sourceData=original,recurrenceWindow=null;
 if(isContract){
  // Build from the persisted contract, never from client-supplied installment
  // totals. Cap expansion before invoking the shared frontend planner.
  if(!validId(original.cliente_id)||!Number.isFinite(Number(original.valor_mensal))||Number(original.valor_mensal)<=0||
   !Number.isFinite(Number(original.verba_anuncio||0))||Number(original.verba_anuncio||0)<0||
   Number(original.duracao_minima_meses||0)>120||Number(original.numero_parcelas||0)>120)fail(409,'CONTRACT_SCHEDULE_REVIEW_REQUIRED');
  const client=await readRecord('Cliente',original.cliente_id);
  if(!client||client.arquivado===true||client.status!=='ativo')fail(409,'CONTRACT_CLIENT_INACTIVE');
  const schedule=buildContractFinancialSchedule({contract:original,client});
  if(!schedule.automatic||!schedule.installments.length||schedule.installments.length>120)fail(409,'CONTRACT_SCHEDULE_REVIEW_REQUIRED');
  sourceData=[original,schedule.installments];
  body={operation:'reconcile_contract_financial',empresaId:companyId,contractId:sourceId,installments:schedule.installments,manual:false,commandId:internalId,origin:'funcao_backend'};
 }else{
  // Linked contract recurrence must remain active. Standalone task recurrence
  // retains the original core's restrictions on controlled delivery workflows.
  const linked=[];
  for(const [field,type] of [['ciclo_mensal_id','CicloMensal'],['projeto_id','Projeto']]){
   if(!original[field])continue;
   const parent=await readRecord(type,original[field]);
   if(!parent||parent.arquivado===true||['cancelado','encerrado','cancelada'].includes(parent.status??parent.status_do_ciclo))fail(409,'AUTOMATION_PARENT_CLOSED');
   if(original.cliente_id&&parent.cliente_id&&original.cliente_id!==parent.cliente_id)fail(409,'OPERATIONAL_LINK_MISMATCH');
   if(parent.contrato_id)linked.push(parent.contrato_id);
  }
  if(new Set(linked).size>1||original.ciclo_mensal_id&&original.projeto_id)fail(409,'OPERATIONAL_LINK_MISMATCH');
  for(const id of new Set(linked)){
   const contract=await readRecord('Contrato',id,true);
   if(!contract||contract.arquivado===true||contract.status_contrato!=='ativo')fail(409,'AUTOMATION_PARENT_CLOSED');
   if(original.cliente_id&&contract.cliente_id&&original.cliente_id!==contract.cliente_id)fail(409,'OPERATIONAL_LINK_MISMATCH');
   const start=contract.data_inicio||null,end=contract.data_fim||null;
   if(!date(start)||(end!==null&&!date(end))||(end!==null&&end<start))fail(409,'RECURRENCE_CONTRACT_WINDOW_INVALID');
   if(intent.data.start_date<start||(end!==null&&intent.data.end_date>end))fail(409,'RECURRENCE_OUTSIDE_CONTRACT_WINDOW');
   recurrenceWindow={start,end};
   sourceData=[original,{id:contract.id,start,end}];
  }
  body={operation:'create_recurring_tasks',empresaId:companyId,sourceTaskId:sourceId,data:intent.data,commandId:internalId,origin:'funcao_backend'};
 }
 const fingerprint=createHmac('sha256',key).update('native-automation\0'+JSON.stringify([kind,companyId,scope.user.id,sourceId,sourceData,intent.data??null])).digest('hex');
 const priorRows=(await db.query('SELECT actor_id,source_id,fingerprint,created_ids,event_count FROM nextos_native.operational_automation_command WHERE company_id=$1 AND kind=$2 AND command_id=$3',[companyId,kind,commandId])).rows;
 const prior=priorRows[0];
 if(priorRows.length>1||prior&&(prior.actor_id!==scope.user.id||prior.source_id!==sourceId||prior.fingerprint!==fingerprint))fail(409,'AUTOMATION_REPLAY_CONFLICT');
 if(prior){
  if(!Array.isArray(prior.created_ids)||prior.created_ids.length>120||prior.created_ids.some(id=>!validId(id))||new Set(prior.created_ids).size!==prior.created_ids.length)fail(503,'AUTOMATION_HISTORY_INCOMPLETE');
  for(const id of prior.created_ids){
   const row=await readRecord(resource,id);
   if(!row||row.arquivado===true||(isContract?row.contrato_id!==sourceId||row.status_pagamento==='cancelado':row.status==='cancelada'))fail(409,'AUTOMATION_HISTORY_INCOMPLETE');
  }
 }
 const created=new Map(),events=new Set();
 let reconciliationBlocked=false;
 entities[resource].create=async payload=>{
  if(prior){reconciliationBlocked=true;fail(409,'AUTOMATION_REPLAY_CONFLICT');}
  if(created.size>=120||!plain(payload)||payload.empresa_id!==companyId)fail(409,'AUTOMATION_WRITE_SCOPE');
  if(isContract){
   if(payload.contrato_id!==sourceId||payload.cliente_id!==original.cliente_id||payload.natureza!=='conta_receber'||payload.tipo_movimento!=='entrada'||
    payload.origem_lancamento!=='contrato'||payload.financeiro_origem_id||payload.total_baixado!==0||payload.total_previsto!==payload.saldo_aberto||
    !Number.isFinite(payload.total_previsto)||payload.total_previsto<=0||!String(payload.chave_idempotencia).startsWith('contrato:'+sourceId+':'))fail(409,'AUTOMATION_WRITE_SCOPE');
   const duplicates=await entities.Financeiro.filter({empresa_id:companyId,chave_idempotencia:payload.chave_idempotencia},'-created_date',10);
   if(duplicates.some(row=>row.arquivado!==true)){reconciliationBlocked=true;fail(409,'CONTRACT_SCHEDULE_REVIEW_REQUIRED');}
  }else if(payload.status!=='pendente'||payload.concluida!==false||payload.peca_conteudo_id||!date(payload.prazo)||
   recurrenceWindow&&(payload.prazo<recurrenceWindow.start||recurrenceWindow.end!==null&&payload.prazo>recurrenceWindow.end)||
   ['cliente_id','ciclo_mensal_id','projeto_id'].some(f=>String(payload[f]||'')!==String(original[f]||'')))fail(409,'AUTOMATION_WRITE_SCOPE');
  const id=randomUUID(),now=new Date().toISOString(),row={...payload,id,arquivado:false,created_date:now,updated_date:now};
  const r=await db.query('INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,$2,$3,$4::jsonb) RETURNING payload',[companyId,resource,id,JSON.stringify(row)]);
  if(r.rowCount!==1||r.rows[0]?.payload?.id!==id)fail(503,'AUTOMATION_WRITE_UNCONFIRMED');
  created.set(id,r.rows[0].payload);return r.rows[0].payload;
 };
 entities[resource].update=entities[resource].delete=async()=>{reconciliationBlocked=true;fail(409,'AUTOMATION_RECONCILIATION_REQUIRED');};
 entities.EventoSistema.filter=async query=>{
  if(query.empresa_id!==companyId||query.correlation_id!==internalId)fail(403,'AUTOMATION_EVENT_SCOPE');
  return prior?prior.created_ids.map(id=>({empresa_id:companyId,entidade:resource,comando:'nextos_create_'+resource,registro_id:id,correlation_id:internalId})): [];
 };
 entities.EventoSistema.create=async event=>{
  const row=created.get(event.registro_id);
  if(!row||event.empresa_id!==companyId||event.usuario_id!==scope.user.id||event.entidade!==resource)fail(403,'AUTOMATION_EVENT_SCOPE');
  const normal=event.comando==='nextos_create_'+resource&&event.correlation_id===(isContract?(internalId+':create:'+row.id).slice(0,120):internalId);
  const responsible=!isContract&&event.comando==='responsible_assigned'&&Boolean(row.responsavel_id);
  if(!normal&&!responsible)fail(403,'AUTOMATION_EVENT_SCOPE');
  const eventKey=row.id+':'+event.comando;
  if(events.has(eventKey))fail(409,'AUTOMATION_EVENT_CONFLICT');
  events.add(eventKey);return {id:randomUUID()};
 };
 async function confirm(payload){
  const summary=payload.summary;
  if(!plain(summary)||summary.created!==created.size||(isContract?(payload.reconciled!==true||summary.deleted!==0||summary.closedPartial!==0||summary.manualRequired!==false):payload.auditRecorded!==true))fail(503,'AUTOMATION_UNCONFIRMED');
  if(!isContract&&(!Number.isInteger(summary.requested)||summary.requested!==summary.created+summary.skipped||
   !Array.isArray(payload.records)||(summary.created===0?payload.records.length!==summary.requested:payload.records.length!==summary.created)))fail(409,'AUTOMATION_HISTORY_INCOMPLETE');
  for(const row of created.values()){
   if(!events.has(row.id+':nextos_create_'+resource)||(!isContract&&row.responsavel_id&&!events.has(row.id+':responsible_assigned')))fail(503,'NATIVE_AUDIT_UNAVAILABLE');
  }
  if(!prior){
   const r=await db.query('INSERT INTO nextos_native.operational_automation_command(company_id,kind,command_id,actor_id,source_id,fingerprint,created_ids,event_count) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8)',[companyId,kind,commandId,scope.user.id,sourceId,fingerprint,JSON.stringify([...created.keys()]),events.size]);
   if(r.rowCount!==1)fail(503,'NATIVE_AUDIT_UNAVAILABLE');
  }
  return {...payload,commandId,auditRecorded:true,idempotentReplay:Boolean(prior)};
 }
 return {body,confirm,reconciliationBlocked:()=>reconciliationBlocked};
}
