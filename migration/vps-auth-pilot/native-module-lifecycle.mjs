// Deliberately bounded lifecycle: no unported billing, delivery or cascade side effects.
import {createHmac,randomUUID} from 'node:crypto';
import {canPerform} from '../../base44/shared/nextos-access.ts';
import {createProjectCostAdapter} from './native-project-cost.mjs';
import {prepareNominatedProjectTask} from './native-project-task-release.mjs';
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
const fields={
 Contrato:'codigo_contrato nome_contrato cliente_id produto_catalogo_id status_contrato data_inicio data_fim valor_mensal custo_interno tipo_valor forma_pagamento condicoes_pagamento dia_vencimento numero_parcelas verba_anuncio renovacao regra_renovacao duracao_minima_meses sla_aprovacao observacoes contrato_texto_personalizado escopo_personalizado autorizacao_uso_portfolio texto_personalizado_uso_portfolio regra_propriedade_intelectual texto_personalizado_propriedade_intelectual'.split(' '),
 Projeto:'nome_projeto cliente_id produto_catalogo_id contrato_id tipo_projeto status data_inicio prazo data_gravacao responsavel_id briefing observacoes valor_venda custo_interno'.split(' '),
 Tarefa:'titulo ciclo_mensal_id projeto_id cliente_id peca_conteudo_id template_tarefa_id concluida link_arquivo ordem prazo prioridade produto responsavel responsavel_id responsaveis_ids status tipo checklist dependencias estimativa_horas descricao orcamento'.split(' ')
};
const refs={cliente_id:'Cliente',produto_catalogo_id:'Catalogo',contrato_id:'Contrato',ciclo_mensal_id:'CicloMensal',projeto_id:'Projeto',peca_conteudo_id:'PecaConteudo'};
const enums={
 status_contrato:['proposta','ativo','pausado','encerrado'],tipo_valor:['mensal','total'],forma_pagamento:['pix','boleto','cartao','dinheiro','transferencia','outro'],
 regra_renovacao:['sem_renovacao','mediante_novo_acordo','automatica'],autorizacao_uso_portfolio:['autorizado','nao_autorizado','personalizado'],
 regra_propriedade_intelectual:['licenca_uso','cessao_apos_pagamento','personalizado'],tipo_projeto:['servico_avulso','projeto'],
 prioridade:['baixa','normal','alta','urgente'],tipo:['onboarding','briefing','planejamento','roteiro','gravacao','edicao','producao','revisao','aprovacao','publicacao','material_fotografico','design','trafego_pago','programacao','estrategia_marketing','automacao_ia','outro']
};
const projectStates=['planejamento','agendado','em_andamento','aprovacao','concluido','cancelado'];
const taskStates=['pendente','em_andamento','concluida','cancelada'];
const numbers=new Set('valor_mensal custo_interno dia_vencimento numero_parcelas verba_anuncio duracao_minima_meses valor_venda ordem estimativa_horas orcamento'.split(' '));
const dates=new Set(['data_inicio','data_fim','prazo','data_gravacao']);
const archiveFields=new Set(['arquivado','arquivado_em','arquivado_por','motivo_arquivamento']);
const strictDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
export function normalizeModuleLifecycle(body){
 if(!plain(body)||body.operation!=='command'||!Object.hasOwn(fields,body.resource)||!validId(body.empresaId)||
  !['create','update','archive','restore'].includes(body.action)||
  typeof body.commandId!=='string'||!/^[A-Za-z0-9:_-]{8,128}$/.test(body.commandId)||body.commandId.startsWith('native_contract_note:')||
  (body.action==='create'?body.id!==undefined:!validId(body.id))||
  Object.keys(body).some(k=>!['resource','operation','action','empresaId','commandId','id','data','reason','origin','expectedRevision'].includes(k)))fail(400,'INVALID_MODULE_COMMAND');
 const raw=body.data??{},resource=body.resource,action=body.action;let data={},reason='';
 if(!plain(raw))fail(400,'INVALID_MODULE_PATCH');
 if(Object.hasOwn(body,'expectedRevision')&&(resource!=='Projeto'||action!=='update'||typeof body.expectedRevision!=='string'||!/^[1-9][0-9]{0,18}$/.test(body.expectedRevision)))fail(400,'INVALID_PROJECT_REVISION');
 if(action==='archive'||action==='restore'){
  if(Object.keys(raw).some(k=>!archiveFields.has(k))||Object.hasOwn(raw,'arquivado')&&raw.arquivado!==(action==='archive'))fail(400,'INVALID_MODULE_PATCH');
  if(action==='archive')reason=body.reason??raw.motivo_arquivamento??'';
  else if(body.reason)fail(400,'INVALID_MODULE_PATCH');
  if(typeof reason!=='string'||reason.length>500||reason.includes('\0'))fail(400,'INVALID_MODULE_PATCH');
  reason=reason.trim();
 }else{
  if(body.reason||!Object.keys(raw).length||Object.keys(raw).some(k=>!fields[resource].includes(k)))fail(400,'INVALID_MODULE_PATCH');
  for(const k of Object.keys(raw).sort()){
   const v=raw[k];
   if(['responsaveis_ids','dependencias'].includes(k)){
    if(!Array.isArray(v)||v.length>50||v.some(x=>!validId(x)))fail(400,'INVALID_MODULE_PATCH');
    data[k]=[...new Set(v)];continue;
   }
   if(numbers.has(k)){
    if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>1e9)fail(400,'INVALID_MODULE_PATCH');
    if(['dia_vencimento','numero_parcelas','duracao_minima_meses','ordem'].includes(k)&&!Number.isSafeInteger(v))fail(400,'INVALID_MODULE_PATCH');
    if(k==='dia_vencimento'&&(v<1||v>31))fail(400,'INVALID_MODULE_PATCH');
    data[k]=v;continue;
   }
   if(['renovacao','concluida'].includes(k)){if(typeof v!=='boolean')fail(400,'INVALID_MODULE_PATCH');data[k]=v;continue;}
   if(typeof v!=='string'||v.includes('\0')||v.length>16000)fail(400,'INVALID_MODULE_PATCH');
   const val=v.trim(),allowed=k==='status'?(resource==='Projeto'?projectStates:taskStates):enums[k];
   if(allowed&&val&&!allowed.includes(val)||dates.has(k)&&val&&!strictDate(val)|| (Object.hasOwn(refs,k)||['responsavel_id','template_tarefa_id'].includes(k))&&val&&!validId(val))fail(400,'INVALID_MODULE_PATCH');
   data[k]=val;
  }
 }
 return {...body,data,reason};
}
const same=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
export async function prepareModuleLifecycle({db,scope,body,key,entities,readRecord,lookupProfile,projectTaskLifecycleAuthorization}){
 const company=body.empresaId,actor=scope.user.id,resource=body.resource,action=body.action;
 const profile={...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true};
 if(!canPerform(profile,action,resource))fail(403,'FORBIDDEN');
 if(resource!=='Tarefa'){
  const gate=await db.query('SELECT write_ready FROM nextos_native.module_lifecycle_gate WHERE company_id=$1 AND resource=$2',[company,resource]);
  if(gate.rows.length!==1||gate.rows[0].write_ready!==true)fail(503,'MODULE_NOT_READY');
 }
 const task=resource==='Tarefa'?await prepareNominatedProjectTask({
  db,scope,body,authorization:projectTaskLifecycleAuthorization,readRecord,
 }):null;
 const current=task?task.current:body.id?await readRecord(resource,body.id,true):null;
 const receiptId=task?.receiptId??body.commandId;
 const fingerprint=createHmac('sha256',key).update('module-lifecycle\0'+JSON.stringify([company,actor,resource,action,body.id??'',body.data,body.reason,...(body.expectedRevision===undefined?[]:[body.expectedRevision])])).digest('hex');
 const prior=(await db.query('SELECT resource,record_id,actor_id,action,fingerprint FROM nextos_native.module_lifecycle_command WHERE company_id=$1 AND command_id=$2',[company,receiptId])).rows[0];
 if(prior&&(prior.resource!==resource||prior.actor_id!==actor||prior.action!==action||prior.fingerprint!==fingerprint||action!=='create'&&prior.record_id!==body.id))fail(409,'COMMAND_REPLAY_CONFLICT');
 if(!prior&&current&&resource==='Projeto'&&action==='update'&&
   (body.expectedRevision!==undefined||body.data.status==='concluido'&&current.status!=='concluido')){
  if(body.expectedRevision===undefined)fail(409,'PROJECT_REVISION_REQUIRED');
  // readRecord already holds the scoped project row lock until commit.
  const {rows}=await db.query("SELECT revision::text AS revision FROM nextos_native.operational_record WHERE company_id=$1 AND resource='Projeto' AND record_id=$2",[company,body.id]);
  if(rows.length!==1)fail(503,'PROJECT_REVISION_UNCONFIRMED');
  if(rows[0].revision!==body.expectedRevision)fail(409,'PROJECT_REVISION_CHANGED');
 }
 const allowedProfiles=new Set([current?.responsavel_id,body.data.responsavel_id,...(Array.isArray(current?.responsaveis_ids)?current.responsaveis_ids:[]),...(body.data.responsaveis_ids??[])].filter(validId));
 const own=entities.UsuarioAcesso.get;
 entities.UsuarioAcesso.get=async id=>allowedProfiles.has(id)?lookupProfile(id):own(id);
 const projectCost=resource==='Projeto'?createProjectCostAdapter({db,company,actor,action,entities}):null;
 let written=null,primary=false,responsibility=false,rejection=null,previousOwner='',nextOwner='';
 const save=async(id,patch,creating)=>{
  if(prior||written||!validId(id)||!plain(patch)||creating!==(action==='create')||!creating&&id!==body.id)fail(409,'MODULE_COMMAND_CONFLICT');
  const old=creating?null:current;
  if(!creating&&!old)fail(404,'RECORD_NOT_FOUND');
  if(old?.arquivado!==undefined&&typeof old.arquivado!=='boolean')fail(409,'LEGACY_ARCHIVE_REVIEW_REQUIRED');
  const archived=old?.arquivado===true;
  if(action==='update'&&archived||action==='archive'&&archived||action==='restore'&&!archived)fail(409,'MODULE_STATE_CHANGED');
  const now=new Date().toISOString();
  const defaults=resource==='Contrato'?{status_contrato:'proposta',renovacao:false}:resource==='Projeto'?{status:'planejamento',tipo_projeto:'servico_avulso'}:{status:'pendente',prioridade:'normal',concluida:false,dependencias:[],responsaveis_ids:[]};
  const row={...(creating?{...defaults,arquivado:false,created_date:now,created_by:actor}:old),...patch,id,empresa_id:company,updated_date:now};
  if(resource==='Contrato'){
   // Changes to signed/active terms, proposal links and financial status remain blocked.
   if(creating&&row.status_contrato!=='proposta'||action==='update'&&(row.status_contrato!==old.status_contrato||row.cliente_id!==old.cliente_id||old.status_contrato!=='proposta'&&Object.keys(body.data).some(k=>k!=='observacoes'&&!same(body.data[k],old[k]))))fail(409,'CONTRACT_WORKFLOW_REVIEW_REQUIRED');
   if(['archive','restore'].includes(action)&&!['proposta','encerrado'].includes(row.status_contrato))fail(409,'CONTRACT_WORKFLOW_REVIEW_REQUIRED');
   if(action!=='archive'&&(!row.nome_contrato?.trim()||!validId(row.cliente_id)||!enums.status_contrato.includes(row.status_contrato)))fail(422,'CONTRACT_DATA_INCOMPLETE');
  }
  if(resource==='Projeto'){
   if(creating&&row.status!=='planejamento'||action==='update'&&row.status!==old.status&&row.status==='cancelado')fail(409,'PROJECT_FINANCIAL_WORKFLOW_REQUIRED');
   if(!row.nome_projeto?.trim()||row.nome_projeto.length>200||!projectStates.includes(row.status)||!validId(row.cliente_id))fail(422,'PROJECT_DATA_INCOMPLETE');
  }
  if(resource==='Tarefa'){
   task.assertPersisted(row);
   if(creating&&row.status!=='pendente'||action==='update'&&row.status!==old.status||action==='update'&&row.concluida!==old.concluida||row.concluida===true&&row.status!=='concluida')fail(409,'TASK_WORKFLOW_REQUIRED');
   if(creating&&row.dependencias?.length||action==='update'&&!same(row.dependencias,old.dependencias))fail(409,'TASK_DEPENDENCY_WORKFLOW_REQUIRED');
   if(action==='update'&&['ciclo_mensal_id','projeto_id','cliente_id','peca_conteudo_id','template_tarefa_id','responsavel_id','responsaveis_ids'].some(k=>!same(row[k],old[k])))fail(409,'TASK_LINK_WORKFLOW_REQUIRED');
   if(action==='restore'&&row.cascade_batch_id)fail(409,'TASK_CASCADE_REVIEW_REQUIRED');
   if((creating||action==='update')&&(!row.titulo?.trim()||!enums.tipo.includes(row.tipo)||!taskStates.includes(row.status)||!enums.prioridade.includes(row.prioridade)||!strictDate(row.prazo??'')||!validId(row.responsavel_id)||Boolean(row.ciclo_mensal_id)===Boolean(row.projeto_id)))fail(422,'TASK_DATA_INCOMPLETE');
  }
  if(action!=='archive'&&(creating||action==='restore'||action==='update')){
   for(const [k,kind] of Object.entries(refs))if(row[k]&&(creating||action==='restore'||!same(row[k],old?.[k]))){
    const linked=await readRecord(kind,row[k]);if(!linked||linked.arquivado===true)fail(409,'MODULE_REFERENCE_INVALID');
   }
  }
  // Prepare the bounded original financial side effect before writing the project.
  if(projectCost)await projectCost.prepare(row,old);
  const result=creating?await db.query('INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,$2,$3,$4::jsonb) RETURNING payload,revision::text',[company,resource,id,JSON.stringify(row)]):
   await db.query('UPDATE nextos_native.operational_record SET payload=$4::jsonb,revision=revision+1 WHERE company_id=$1 AND resource=$2 AND record_id=$3 RETURNING payload,revision::text',[company,resource,id,JSON.stringify(row)]);
  if(result.rowCount!==1)fail(503,'MODULE_WRITE_UNCONFIRMED');
  if(resource==='Projeto'){
   const args=[company,id,row.nome_projeto.trim(),row.status,row.arquivado===true];
   const projection=creating?await db.query('INSERT INTO nextos_read_model.project(company_id,project_id,title,status,archived) VALUES($1,$2,$3,$4,$5)',args):
    await db.query('UPDATE nextos_read_model.project SET title=$3,status=$4,archived=$5 WHERE company_id=$1 AND project_id=$2 AND title=$6 AND status=$7 AND archived=$8',[...args,old.nome_projeto.trim(),old.status,archived]);
   if(projection.rowCount!==1)fail(503,'PROJECT_PROJECTION_MISMATCH');
  }
  written=result.rows[0];previousOwner=old?.responsavel_id??'';nextOwner=written.payload.responsavel_id??'';
  return written.payload;
 };
 const guarded=async(...args)=>{try{return await save(...args);}catch(e){rejection=e;throw e;}};
 entities[resource].create=patch=>guarded(randomUUID(),patch,true);
 entities[resource].update=(id,patch)=>guarded(id,patch,false);
 entities.EventoSistema.filter=async q=>{
  if(q.empresa_id!==company||q.correlation_id!==body.commandId)fail(403,'MODULE_EVENT_SCOPE');
  return prior?[{id:body.commandId,empresa_id:company,correlation_id:body.commandId,entidade:resource,comando:'nextos_'+action+'_'+resource,usuario_id:actor,registro_id:prior.record_id}]:[];
 };
 entities.EventoSistema.create=async e=>{
  if(!written||e.empresa_id!==company||e.entidade!==resource||e.registro_id!==written.payload.id||e.usuario_id!==actor)fail(403,'MODULE_EVENT_SCOPE');
  if(e.comando==='nextos_'+action+'_'+resource&&e.correlation_id===body.commandId&&!primary){primary=true;return {id:body.commandId};}
  if(!responsibility&&nextOwner&&nextOwner!==previousOwner&&e.comando===(previousOwner?'responsible_changed':'responsible_assigned')){
   const snapshot=JSON.parse(e.dados_posteriores);
   if(snapshot.responsible_id!==nextOwner||snapshot.previous_responsible_id!==previousOwner)fail(403,'MODULE_EVENT_SCOPE');
   responsibility=true;return {id:e.correlation_id};
  }
  fail(403,'MODULE_EVENT_SCOPE');
 };
 return {rejection:()=>rejection,async confirm(payload){
  if(!payload?.record?.id||payload.auditRecorded!==true||(payload.idempotentReplay===true)!==Boolean(prior))fail(503,'MODULE_WRITE_UNCONFIRMED');
  if(prior){if(payload.record.id!==prior.record_id)fail(503,'MODULE_WRITE_UNCONFIRMED');return payload;}
  if(!written||!primary||payload.record.id!==written.payload.id||Boolean(nextOwner&&nextOwner!==previousOwner)!==responsibility)fail(503,'MODULE_WRITE_UNCONFIRMED');
  const receipt=await db.query('INSERT INTO nextos_native.module_lifecycle_command(company_id,resource,record_id,command_id,actor_id,action,fingerprint,revision,responsible_before,responsible_after) VALUES($1,$2,$3,$4,$5,$6,$7,$8::bigint,$9,$10)',[company,resource,written.payload.id,receiptId,actor,action,fingerprint,written.revision,responsibility?previousOwner:null,responsibility?nextOwner:null]);
  if(receipt.rowCount!==1)fail(503,'MODULE_WRITE_UNCONFIRMED');
  if(projectCost)await projectCost.confirm(body.commandId);
  return payload;
 }};
}
