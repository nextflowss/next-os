import {createHmac,randomUUID} from 'node:crypto';
import {canPerform} from '../../base44/shared/nextos-access.ts';
import {validProjectTaskNomination as validManualAgendaAuthorization} from './native-project-task-release.mjs';
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
const fields=new Set(['titulo','tipo','cliente_id','ciclo_mensal_id','projeto_id','tarefa_id','peca_conteudo_id','responsavel_id','data','hora_inicio','hora_fim','local','observacoes','status']);
const refs={cliente_id:'Cliente',ciclo_mensal_id:'CicloMensal',projeto_id:'Projeto',tarefa_id:'Tarefa',peca_conteudo_id:'PecaConteudo'};
const actions=new Set(['create','update','archive','restore']);
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
const time=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
export function normalizeAgendaCommand(body){
 if(!plain(body)||body.resource!=='Agenda'||body.operation!=='command'||!actions.has(body.action)||!validId(body.empresaId)||
  typeof body.commandId!=='string'||!/^[A-Za-z0-9:_-]{8,128}$/.test(body.commandId)||body.commandId.startsWith('native_manual_agenda:')||
  (body.action==='create'?body.id!==undefined:!validId(body.id))||
  Object.keys(body).some(k=>!['resource','operation','action','empresaId','commandId','id','data','reason','origin'].includes(k)))fail(400,'INVALID_AGENDA_COMMAND');
 const action=body.action,data=body.data??{};
 if(!plain(data)||Object.keys(data).some(k=>!fields.has(k)))fail(400,'INVALID_AGENDA_PATCH');
 if(['archive','restore'].includes(action)&&Object.keys(data).length)fail(400,'INVALID_AGENDA_PATCH');
 if(action==='update'&&!Object.keys(data).length)fail(400,'INVALID_AGENDA_PATCH');
 const normalized={};
 for(const k of Object.keys(data).sort()){
  const v=data[k];if(typeof v!=='string'||v.includes('\0')||v.length>(k==='observacoes'?1500:k==='titulo'?300:500))fail(400,'INVALID_AGENDA_PATCH');
  normalized[k]=v.trim();
 }
 if(body.reason!==undefined&&(action!=='archive'||typeof body.reason!=='string'||body.reason.length>500))fail(400,'INVALID_AGENDA_PATCH');
 return {...body,data:normalized,...(body.reason!==undefined?{reason:body.reason.trim()}:{})};
}
export function validateAgenda(row){
 if(!plain(row)||typeof row.titulo!=='string'||!row.titulo.trim()||row.titulo.length>300||
  !['gravacao','reuniao','visita','publicacao','outro'].includes(row.tipo)||
  !['agendado','realizado','cancelado'].includes(row.status)||!date(row.data)||!time(row.hora_inicio)||
  (row.hora_fim&&!time(row.hora_fim))||
  Boolean(row.ciclo_mensal_id)===Boolean(row.projeto_id)||
  row.tipo==='publicacao'&&!row.peca_conteudo_id)fail(422,'AGENDA_DATA_INCOMPLETE');
 // Original form is same-day. An absent end uses one hour, but a midnight
 // rollover cannot be represented by that form and requires explicit review.
 if(row.hora_fim?row.hora_fim<=row.hora_inicio:Number(row.hora_inicio.slice(0,2))>=23)fail(422,'AGENDA_TIME_INVALID');
 for(const k of [...Object.keys(refs),'responsavel_id'])if(row[k]&&!validId(row[k]))fail(422,'AGENDA_REFERENCE_INVALID');
 for(const k of ['local','observacoes'])if(row[k]!==undefined&&(typeof row[k]!=='string'||row[k].length>(k==='local'?500:1500)))fail(422,'AGENDA_DATA_INCOMPLETE');
 return row;
}
export async function reviewedManualAgendaProject({db,scope,company,authorization:a,readRecord,lock=false,signed=false}){
 const actor=scope.user.id;
 const profile={...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true};
 if(!validManualAgendaAuthorization(a)||a.companyId!==company||scope.company.id!==company||
    a.identityId!==actor||a.profileId!==profile.id||!canPerform(profile,'create','Agenda'))fail(403,'FORBIDDEN');
 const {rows}=await db.query(`SELECT g.write_ready,encode(sha256(convert_to(p.payload::text,'UTF8')),'hex') AS digest
  FROM nextos_native.agenda_gate g JOIN nextos_native.operational_profile p USING(company_id)
  WHERE g.company_id=$1 AND p.identity_id=$2 AND p.profile_id=$3`,[company,actor,profile.id]);
 if(rows.length!==1||rows[0].write_ready!==false||rows[0].digest!==a.profileDigest)fail(503,'NATIVE_AGENDA_NOT_READY');
 const localProject=await readRecord('Projeto',a.projectId,lock);
 if(!localProject||localProject.arquivado!==false||!['planejamento','agendado','em_andamento','aprovacao'].includes(localProject.status)||
    !validId(localProject.cliente_id))fail(409,'MANUAL_AGENDA_OUT_OF_SCOPE');
  if(signed&&(!canPerform(profile,'read','Projeto')||profile.papel!=='admin'&&localProject.responsavel_id!==profile.id))
   fail(409,'MANUAL_AGENDA_OUT_OF_SCOPE');
  const client=await readRecord('Cliente',localProject.cliente_id);
  if(!client||client.empresa_id!==company)fail(409,'AGENDA_REFERENCE_INVALID');
  if(client.arquivado!==false){
   if(Object.hasOwn(client,'arquivado'))fail(409,'AGENDA_REFERENCE_INVALID');
   const {rows:projections}=await db.query(`SELECT display_name,person_type,status,archived FROM nextos_read_model.client_summary
    WHERE company_id=$1 AND client_id=$2`,[company,client.id]);
   const summary=projections.length===1?projections[0]:null;
   if(!summary||summary.archived!==false||summary.display_name!==client.nome||summary.person_type!==client.tipo_pessoa||summary.status!==client.status)
    fail(409,'AGENDA_REFERENCE_INVALID');
  }
 return localProject;
}
export async function prepareAgendaCommand({db,scope,body,key,entities,readRecord,manualAgendaAuthorization,signed=false}){
 const company=body.empresaId,actor=scope.user.id,action=body.action;
 const profile={...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true};
 if(!canPerform(profile,action,'Agenda'))fail(403,'FORBIDDEN');
 const gate=await db.query('SELECT write_ready FROM nextos_native.agenda_gate WHERE company_id=$1',[company]);
 const manual=body.commandId.startsWith('agenda-local:');
 if(!manual&&manualAgendaAuthorization?.companyId===company)fail(403,'MANUAL_AGENDA_OUT_OF_SCOPE');
 let localProject;
 const localData=row=>['outro','reuniao'].includes(row.tipo)&&row.status==='agendado'&&
  row.projeto_id===localProject.id&&row.cliente_id===localProject.cliente_id&&row.responsavel_id===scope.profile.id&&
  !row.ciclo_mensal_id&&!row.tarefa_id&&!row.peca_conteudo_id;
 if(manual){
  if(manualAgendaAuthorization?.companyId!==company)fail(503,'NATIVE_AGENDA_NOT_READY');
  localProject=await reviewedManualAgendaProject({db,scope,company,authorization:manualAgendaAuthorization,readRecord,lock:true,signed});
  if(action!=='create'||!/^agenda-local:[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(body.commandId))
   fail(403,'MANUAL_AGENDA_OUT_OF_SCOPE');
  if(!localData(body.data))fail(409,'MANUAL_AGENDA_OUT_OF_SCOPE');
 }else if(gate.rows[0]?.write_ready!==true)fail(503,'NATIVE_AGENDA_NOT_READY');
 const receiptId=manual?'native_manual_agenda:'+body.commandId:body.commandId;
 const localSync={attempted:false,synced:false,queued:false,status:'local_only'};
 const fingerprint=createHmac('sha256',key).update('agenda\0'+JSON.stringify([company,actor,action,body.id??'',body.data,body.reason??''])).digest('hex');
 const prior=(await db.query('SELECT actor_id,action,agenda_id,fingerprint,revision::text FROM nextos_native.agenda_command WHERE company_id=$1 AND command_id=$2',[company,receiptId])).rows[0];
 if(prior&&(prior.actor_id!==actor||prior.action!==action||prior.fingerprint!==fingerprint||action!=='create'&&prior.agenda_id!==body.id))fail(409,'COMMAND_REPLAY_CONFLICT');
 let written=null,event=false,rejection=null;
 const save=async(id,patch,creating)=>{
  if(prior||written||!plain(patch)||!validId(id))fail(409,'AGENDA_COMMAND_CONFLICT');
  let current=null;
  if(!creating){
   const rows=(await db.query("SELECT payload,revision::text FROM nextos_native.operational_record WHERE company_id=$1 AND resource='Agenda' AND record_id=$2 FOR UPDATE",[company,id])).rows;
   if(rows.length!==1||id!==body.id)fail(404,'RECORD_NOT_FOUND');current=rows[0];
   if(action==='update'&&current.payload.arquivado===true)fail(409,'AGENDA_ARCHIVED');
   if(action==='archive'&&current.payload.arquivado===true||action==='restore'&&current.payload.arquivado!==true)fail(409,'AGENDA_STATE_CHANGED');
  }
  const now=new Date().toISOString(),row={...(creating?{arquivado:false,tipo:'outro',status:'agendado',created_date:now}:current.payload),...patch,id,empresa_id:company,updated_date:now};
  // Archiving even an incomplete historic record is allowed; creating and
  // restoring must be valid. Never infer an active record from a missing link.
  if(action!=='archive'){
   validateAgenda(row);
   if(manual&&(!creating||!localData(row)))fail(403,'MANUAL_AGENDA_OUT_OF_SCOPE');
   for(const [field,resource] of Object.entries(refs))if(row[field]){
    const ref=await readRecord(resource,row[field]);
    if(!ref||ref.arquivado===true)fail(409,'AGENDA_REFERENCE_INVALID');
    if(row.cliente_id&&ref.cliente_id&&row.cliente_id!==ref.cliente_id)fail(409,'AGENDA_REFERENCE_INVALID');
   }
   if(row.responsavel_id){
    const r=await db.query("SELECT p.profile_id FROM nextos_native.operational_profile p JOIN nextos_auth.membership m ON m.company_id=p.company_id AND m.identity_id=p.identity_id AND m.enabled JOIN nextos_auth.identity i ON i.id=p.identity_id AND i.enabled WHERE p.company_id=$1 AND p.profile_id=$2 AND p.payload->>'status'='ativo' AND p.payload->'arquivado'='false'::jsonb",[company,row.responsavel_id]);
    if(r.rows.length!==1)fail(409,'AGENDA_RESPONSIBLE_INVALID');
   }
  }
  const result=creating?await db.query("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,'Agenda',$2,$3::jsonb) RETURNING payload,revision::text",[company,id,JSON.stringify(row)]):
   await db.query("UPDATE nextos_native.operational_record SET payload=$3::jsonb,revision=revision+1 WHERE company_id=$1 AND resource='Agenda' AND record_id=$2 AND revision=$4::bigint RETURNING payload,revision::text",[company,id,JSON.stringify(row),current.revision]);
  if(result.rowCount!==1)fail(503,'AGENDA_UNCONFIRMED');
  written=result.rows[0];return written.payload;
 };
 const guarded=async(...args)=>{try{return await save(...args);}catch(e){rejection=e;throw e;}};
 entities.Agenda.create=patch=>guarded(randomUUID(),patch,true);
 entities.Agenda.update=(id,patch)=>guarded(id,patch,false);
 entities.EventoSistema.filter=async query=>{
  if(query.empresa_id!==company||query.correlation_id!==body.commandId)fail(403,'AGENDA_EVENT_SCOPE');
  return prior?[{id:body.commandId,empresa_id:company,correlation_id:body.commandId,entidade:'Agenda',comando:'nextos_'+action+'_Agenda',usuario_id:actor,registro_id:prior.agenda_id}]:[];
 };
 entities.EventoSistema.create=async e=>{
  if(!written||event||e.empresa_id!==company||e.entidade!=='Agenda'||e.registro_id!==written.payload.id||e.usuario_id!==actor||
     e.comando!=='nextos_'+action+'_Agenda'||e.correlation_id!==body.commandId)fail(403,'AGENDA_EVENT_SCOPE');
  const r=await db.query('INSERT INTO nextos_native.agenda_command(company_id,command_id,actor_id,action,agenda_id,fingerprint,revision) VALUES($1,$2,$3,$4,$5,$6,$7::bigint)',[company,receiptId,actor,action,written.payload.id,fingerprint,written.revision]);
  if(r.rowCount!==1)fail(503,'AGENDA_UNCONFIRMED');event=true;return {id:body.commandId};
 };
 // Core invokes syncGoogleAgenda after write. Queue atomically in confirm,
 // never pretend that the provider already synchronized the commitment.
 const functions={invoke:async()=>{throw manual?Object.assign(Error('Compromisso salvo apenas no Next OS.'),{code:'GOOGLE_SERVICE_DISABLED'}):
  Object.assign(Error('Sincronização será processada pela fila.'),{code:'CALENDAR_QUEUED'});}};
 async function confirm(payload){
  if(!payload?.record?.id||payload.auditRecorded!==true||(payload.idempotentReplay===true)!==Boolean(prior))fail(503,'AGENDA_UNCONFIRMED');
  const id=payload.record.id;
  if(prior){
   if(id!==prior.agenda_id)fail(503,'AGENDA_UNCONFIRMED');
   if(manual){if(!localData(payload.record))fail(503,'AGENDA_UNCONFIRMED');return {...payload,googleSync:localSync};}
   const queued=await db.query('SELECT revision::text,status,last_confirmed_revision::text FROM nextos_native.calendar_sync_job WHERE company_id=$1 AND agenda_id=$2',[company,id]);
   if(queued.rows.length!==1||BigInt(queued.rows[0].revision)<BigInt(prior.revision))fail(503,'AGENDA_QUEUE_UNCONFIRMED');
   return {...payload,googleSync:{attempted:false,synced:queued.rows[0].status==='delivered',queued:queued.rows[0].status==='pending',status:queued.rows[0].status}};
  }
  if(!written||!event||id!==written.payload.id)fail(503,'AGENDA_UNCONFIRMED');
  if(manual)return {...payload,googleSync:localSync};
  const q=await db.query(`INSERT INTO nextos_native.calendar_sync_job(company_id,agenda_id,revision) VALUES($1,$2,$3::bigint)
   ON CONFLICT(company_id,agenda_id) DO UPDATE SET revision=excluded.revision,status='pending',attempts=0,next_attempt_at=now(),failure_code=NULL
   WHERE nextos_native.calendar_sync_job.revision<excluded.revision`,[company,id,written.revision]);
  if(q.rowCount!==1)fail(503,'AGENDA_QUEUE_UNCONFIRMED');
  return {...payload,googleSync:{attempted:false,synced:false,queued:true,status:'pending'}};
 }
 return {functions,confirm,rejection:()=>rejection};
}
