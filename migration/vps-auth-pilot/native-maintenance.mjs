// Private server-side callback for the daily scheduler. No HTTP route and no
// network calls. The original maintenance core supplies all business decisions.
import {randomUUID} from 'node:crypto';
import {handleRequest} from '../../base44/shared/function-handlers/maintainOperationalDeadlinesCore.ts';
import {contractPeriodForDate} from '../../base44/shared/contract-period.ts';
const id=/^[A-Za-z0-9_-]{1,120}$/;
const validId=v=>typeof v==='string'&&id.test(v);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const fail=code=>{throw Error(code);};
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
const localDay=d=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
const resources=['Contrato','Cliente','Catalogo','CicloMensal','Projeto','Tarefa','PecaConteudo','Agenda','RoteiroGeracao','RoteiroControle'];
const filterFields=new Set(['empresa_id','status_contrato','contrato_id','mes_referencia','arquivado','ciclo_mensal_id','projeto_id']);
const sortFields=new Set(['updated_date','created_date','ordem','ordem_da_peca','data','gerado_em','indice_video']);
const patchFields={
 CicloMensal:new Set(['saude_do_ciclo','total_tarefas','tarefas_concluidas','percentual_do_ciclo','status_do_ciclo','status_source']),
 Projeto:new Set(['status']),
 Tarefa:new Set(['status','concluida','data_conclusao','prazo']),
 PecaConteudo:new Set(['semana_entrega','prazo_gravacao','prazo_edicao','prazo']),
};
const originalCommands={
 create_monthly_cycle_from_active_contract:['CicloMensal','create','automacao:ciclos'],
 cycle_status_recalculated:['CicloMensal','update','automacao:prazos'],
 deadline_health_recalculated:['CicloMensal','update','automacao:prazos'],
 project_status_advanced_by_evidence:['Projeto','update','automacao:prazos']
};
export async function executeNativeDailyMaintenance({db,companyId,businessDate,runAt,commandId}){
 const clock=new Date(runAt);
 if(!validId(companyId)||!validDate(businessDate)||!Number.isFinite(clock.getTime())||
  localDay(clock)!==businessDate||commandId!=='daily:'+companyId+':'+businessDate)fail('MAINTENANCE_WINDOW_INVALID');
 const gate=await db.query(`SELECT c.payload,g.evidence_ready FROM nextos_native.operational_company c
 JOIN nextos_native.daily_maintenance_gate g USING(company_id)
 WHERE c.company_id=$1 AND c.read_ready AND g.enabled`,[companyId]);
 const company=gate.rows[0]?.payload;
 if(gate.rows.length!==1||gate.rows[0].evidence_ready!==true||!plain(company)||company.id!==companyId||company.status!=='ativa'||company.arquivado!==false)fail('MAINTENANCE_EVIDENCE_NOT_READY');
 let sticky=false,queued=0;
 const writes=[],created=new Map(),captured=new Set(),queuedCycles=new Set();
 const guard=fn=>async(...args)=>{try{return await fn(...args);}catch(e){sticky=true;throw e;}};
 function checked(row,rid){
  if(!plain(row)||!validId(row.id)||row.empresa_id!==companyId||(rid!==undefined&&row.id!==rid))fail('MAINTENANCE_SCOPE_MISMATCH');
  return row;
 }
 async function get(resource,rid,lock=false){
  if(!validId(rid))fail('MAINTENANCE_ID_INVALID');
  const crm=resource==='Cliente';
  const sql=crm?'SELECT payload FROM nextos_native.client WHERE company_id=$1 AND client_id=$2':
   'SELECT payload FROM nextos_native.operational_record WHERE company_id=$1 AND record_id=$2 AND resource=$3';
  const r=await db.query(sql+(lock?' FOR UPDATE':''),crm?[companyId,rid]:[companyId,rid,resource]);
  if(r.rows.length!==1)fail('MAINTENANCE_REFERENCE_MISSING');
  return checked(r.rows[0].payload,rid);
 }
 async function filter(resource,query,sort='-updated_date',limit=500){
  if(!plain(query)||limit!==500||Object.entries(query).some(([k,v])=>!filterFields.has(k)||!['string','boolean'].includes(typeof v))||
     Object.hasOwn(query,'empresa_id')&&query.empresa_id!==companyId)fail('MAINTENANCE_FILTER_INVALID');
  const field=sort.replace(/^-/,'');
  if(!sortFields.has(field))fail('MAINTENANCE_SORT_INVALID');
  const crm=resource==='Cliente',table=crm?'nextos_native.client':'nextos_native.operational_record',key=crm?'client_id':'record_id';
  const args=[companyId,JSON.stringify(query),field];
  if(!crm)args.push(resource);
  const r=await db.query(`SELECT payload FROM ${table} WHERE company_id=$1 AND payload @> $2::jsonb${crm?'':' AND resource=$4'}
   ORDER BY payload->$3 ${sort.startsWith('-')?'DESC':'ASC'} NULLS LAST,${key} LIMIT 501`,args);
  // Legacy routine never paginates. Reject a possibly truncated view.
  if(r.rows.length>=500)fail('MAINTENANCE_SCOPE_INCOMPLETE');
  const rows=r.rows.map(x=>checked(x.payload));
  if(resource==='Contrato')for(const row of rows){
   if(row.arquivado===true||row.status_contrato!=='ativo')continue;
   if(!validDate(row.data_inicio)||row.data_fim&&(!validDate(row.data_fim)||row.data_fim<row.data_inicio))fail('MAINTENANCE_CONTRACT_WINDOW_INVALID');
   await get('Cliente',row.cliente_id);
   if(row.produto_catalogo_id)await get('Catalogo',row.produto_catalogo_id);
  }
  if(resource==='CicloMensal'){
   const keys=new Set();
   for(const row of rows)if(row.contrato_id&&row.mes_referencia){
    const k=row.contrato_id+':'+row.mes_referencia;
    if(keys.has(k))fail('MAINTENANCE_DUPLICATE_CYCLE');
    keys.add(k);
   }
  }
  // Archived manual script confirmations must not act as evidence.
  if(resource==='RoteiroControle')return rows.filter(x=>x.arquivado!==true);
  return rows;
 }
 async function event({resource,rid,kind,action,fields=[],originalCommand='',correlation=''}){
  const r=await db.query(`INSERT INTO nextos_native.daily_maintenance_event(company_id,business_date,resource,record_id,event_kind,action,fields,original_command,original_correlation)
   VALUES($1,$2::date,$3,$4,$5,$6,$7::jsonb,$8,$9) RETURNING id`,[companyId,businessDate,resource,rid,kind,action,JSON.stringify(fields),originalCommand,correlation]);
  if(r.rowCount!==1||!r.rows[0]?.id)fail('MAINTENANCE_AUDIT_UNCONFIRMED');
  return {id:String(r.rows[0].id)};
 }
 const entities={};
 for(const resource of resources)entities[resource]={
  get:guard(rid=>get(resource,rid)),
  filter:guard((query,sort,limit)=>filter(resource,query,sort,limit))
 };
 entities.Empresa={get:guard(async rid=>{if(rid!==companyId)fail('MAINTENANCE_SCOPE_MISMATCH');return company;})};
 for(const [resource,allowed] of Object.entries(patchFields))entities[resource].update=guard(async(rid,patch)=>{
  if(!plain(patch)||!Object.keys(patch).length||Object.keys(patch).some(k=>!allowed.has(k)))fail('MAINTENANCE_WRITE_SCOPE');
  const before=await get(resource,rid,true);
  if(before.arquivado===true)fail('MAINTENANCE_ARCHIVED_WRITE');
  if(resource==='Tarefa'&&before.status_manual_ativo===true&&Object.hasOwn(patch,'status')&&patch.status!==before.status)
   fail('MAINTENANCE_MANUAL_OVERRIDE_CONFLICT');
  if(resource==='CicloMensal'&&before.status_override_ativo===true&&Object.hasOwn(patch,'status_do_ciclo'))fail('MAINTENANCE_MANUAL_OVERRIDE_CONFLICT');
  if(resource==='Projeto'){
   const p=await db.query('SELECT status,archived FROM nextos_read_model.project WHERE company_id=$1 AND project_id=$2 FOR UPDATE',[companyId,rid]);
   if(p.rows.length!==1||p.rows[0].status!==before.status||p.rows[0].archived!==false)fail('MAINTENANCE_PROJECT_PROJECTION_MISMATCH');
   const changed=await db.query('UPDATE nextos_read_model.project SET status=$3 WHERE company_id=$1 AND project_id=$2',[companyId,rid,patch.status]);
   if(changed.rowCount!==1)fail('MAINTENANCE_PROJECT_PROJECTION_MISMATCH');
  }
  // A cycle-only piece has no project projection. If both parents appear, do
  // not leave the independent delivery listing inconsistent.
  if(resource==='PecaConteudo'&&before.projeto_id)fail('MAINTENANCE_AMBIGUOUS_PIECE_PARENT');
  const after={...before,...patch,updated_date:clock.toISOString()};
  const updated=await db.query(`UPDATE nextos_native.operational_record SET payload=$4::jsonb,revision=revision+1
   WHERE company_id=$1 AND resource=$2 AND record_id=$3 RETURNING payload`,[companyId,resource,rid,JSON.stringify(after)]);
  if(updated.rowCount!==1)fail('MAINTENANCE_WRITE_UNCONFIRMED');
  await event({resource,rid,kind:'write',action:'update',fields:Object.keys(patch).sort()});
  writes.push({resource,rid,action:'update',fields:Object.keys(patch)});
  return checked(updated.rows[0].payload,rid);
 });
 entities.CicloMensal.create=guard(async payload=>{
  if(!plain(payload)||payload.empresa_id!==companyId||payload.arquivado!==false||payload.status_do_ciclo!=='planejamento'||
     !validId(payload.contrato_id)||!validId(payload.cliente_id)||!Array.isArray(payload.responsaveis_ids))fail('MAINTENANCE_CYCLE_INVALID');
  const contract=await get('Contrato',payload.contrato_id,true),client=await get('Cliente',payload.cliente_id);
  const period=contractPeriodForDate(contract,businessDate);
  if(contract.arquivado===true||contract.status_contrato!=='ativo'||contract.cliente_id!==client.id||client.arquivado===true||client.status!=='ativo'||
     !period||payload.mes_referencia!==period.monthRef||payload.periodo_inicio!==period.startDate||payload.periodo_fim!==period.endDate||
     payload.prazo_do_mes!==period.endDate||String(payload.produto_id||'')!==String(contract.produto_catalogo_id||''))fail('MAINTENANCE_CYCLE_INVALID');
  for(const responsible of payload.responsaveis_ids){
   if(!validId(responsible))fail('MAINTENANCE_RESPONSIBLE_INVALID');
   const p=await db.query(`SELECT p.profile_id FROM nextos_native.operational_profile p
    JOIN nextos_auth.membership m ON m.company_id=p.company_id AND m.identity_id=p.identity_id AND m.enabled
    JOIN nextos_auth.identity i ON i.id=p.identity_id AND i.enabled
    WHERE p.company_id=$1 AND p.profile_id=$2 AND p.payload->>'status'='ativo' AND p.payload->'arquivado'='false'::jsonb`,[companyId,responsible]);
   if(p.rows.length!==1)fail('MAINTENANCE_RESPONSIBLE_INVALID');
  }
  if((await filter('CicloMensal',{contrato_id:contract.id,mes_referencia:period.monthRef},'-created_date')).length)fail('MAINTENANCE_DUPLICATE_CYCLE');
  const rid=randomUUID(),row={...payload,id:rid,created_date:clock.toISOString(),updated_date:clock.toISOString()};
  const r=await db.query("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,'CicloMensal',$2,$3::jsonb) RETURNING payload",[companyId,rid,JSON.stringify(row)]);
  if(r.rowCount!==1)fail('MAINTENANCE_WRITE_UNCONFIRMED');
  await event({resource:'CicloMensal',rid,kind:'write',action:'create',fields:[]});
  writes.push({resource:'CicloMensal',rid,action:'create',fields:[]});created.set(rid,row);return checked(r.rows[0].payload,rid);
 });
 entities.EventoSistema={create:guard(async e=>{
  const spec=originalCommands[e?.comando];
  if(!spec||e.empresa_id!==companyId||e.entidade!==spec[0]||e.acao!==spec[1]||e.usuario_id!==spec[2]||e.origem!=='automacao'||
     e.causation_id!=='scheduled_deadline_maintenance'||!validId(e.registro_id)||
     !writes.some(w=>w.resource===e.entidade&&w.rid===e.registro_id&&w.action===e.acao)||
     typeof e.correlation_id!=='string'||e.correlation_id.length>300)fail('MAINTENANCE_EVENT_INVALID');
  const k=e.comando+':'+e.registro_id;
  if(captured.has(k))fail('MAINTENANCE_EVENT_DUPLICATE');
  const result=await event({resource:e.entidade,rid:e.registro_id,kind:'original_event',action:e.acao,originalCommand:e.comando,correlation:e.correlation_id});
  captured.add(k);return result;
 })};
 const functions={invoke:guard(async(name,payload)=>{
  const row=created.get(payload?.cicloId);
  if(name!=='createClientDriveFolder'||!row||payload.empresaId!==companyId||payload.clienteId!==row.cliente_id||
     payload.mesReferencia!==row.mes_referencia||queuedCycles.has(row.id))fail('MAINTENANCE_OUTBOX_INVALID');
  const result=await db.query(`INSERT INTO nextos_native.cycle_drive_outbox(company_id,cycle_id,client_id,month_ref,business_date)
   VALUES($1,$2,$3,$4,$5::date)`,[companyId,row.id,row.cliente_id,row.mes_referencia,businessDate]);
  if(result.rowCount!==1)fail('MAINTENANCE_OUTBOX_UNCONFIRMED');
  queuedCycles.add(row.id);queued++;return {queued:true};
 })};
 const response=await handleRequest(new Request('https://nextflowss.com/internal-maintenance',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:'scheduled_deadline_maintenance'})}),{
  now:()=>clock,createClient:()=>({auth:{me:async()=>({id:'internal-daily-maintenance',role:'admin'})},asServiceRole:{entities},functions})
 });
 const result=await response.json(),cycles=result.automaticCycles;
 const countWrites=(resource,action='update')=>writes.filter(w=>w.resource===resource&&w.action===action).length;
 if(sticky||!response.ok||result.ok!==true||cycles?.failed!==0||cycles.driveWarnings!==0||cycles.created!==created.size||
    cycles.drivePrepared!==queued||queued!==created.size||result.cycleUpdates!==countWrites('CicloMensal')||
    result.projectUpdates!==countWrites('Projeto')||result.pieceDeadlineUpdates!==countWrites('PecaConteudo')||
    result.taskDeadlineUpdates+result.taskStateUpdates!==countWrites('Tarefa'))fail('MAINTENANCE_UNCONFIRMED');
 for(const rid of created.keys())if(!captured.has('create_monthly_cycle_from_active_contract:'+rid)||!queuedCycles.has(rid))fail('MAINTENANCE_UNCONFIRMED');
 for(const w of writes)if(w.resource==='Projeto'&&!captured.has('project_status_advanced_by_evidence:'+w.rid)||
   w.resource==='CicloMensal'&&w.action==='update'&&w.fields.includes('status_do_ciclo')&&!captured.has('cycle_status_recalculated:'+w.rid)||
   w.resource==='CicloMensal'&&w.action==='update'&&!w.fields.includes('status_do_ciclo')&&w.fields.includes('saude_do_ciclo')&&!captured.has('deadline_health_recalculated:'+w.rid))fail('MAINTENANCE_UNCONFIRMED');
 return {ok:true,auditRecorded:true,outboxRecorded:true,counts:{
  cycleUpdates:result.cycleUpdates,projectUpdates:result.projectUpdates,taskDeadlineUpdates:result.taskDeadlineUpdates,
  pieceDeadlineUpdates:result.pieceDeadlineUpdates,taskStateUpdates:result.taskStateUpdates,checkedCycles:result.checkedCycles,
  checkedProjects:result.checkedProjects,cyclesCreated:created.size,driveJobsQueued:queued
 }};
}
