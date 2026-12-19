import {createHash,createHmac} from 'node:crypto';
import {updateNativeStageCheck} from './native-three-stage-checklist.mjs';
import {validateThreeStageIntent,initializeNativeThreeStageCycle} from './native-three-stage-cycle.mjs';
import {handleRequest} from '../../base44/shared/function-handlers/nextosAuthorizedDataCore.ts';
import {NEXTOS_MODULES,PLAN_MAX_MODULES,RESPONSIBILITY_CATEGORIES,resolveAccessProfile,policyMetadata,canPerform,getEffectiveModules,normalizeStringList} from '../../base44/shared/nextos-access.ts';
import {publicResponsibleProfile} from '../../base44/shared/responsible-users.ts';
import {createFinanceSettlementAdapter,normalizeNativeSettlement,normalizeNativeReversal} from './native-finance-settlement.mjs';
import {normalizeFinanceBatch,executeNativeFinanceBatch} from './native-finance-batch.mjs';
import {copyFinanceReleaseQaMode,checkFinanceReleaseQaMode} from './native-finance-release.mjs';
import {normalizeNativeAutomation,prepareNativeAutomation} from './native-automation.mjs';
import {normalizeAgendaCommand,prepareAgendaCommand,reviewedManualAgendaProject} from './native-agenda-command.mjs';
import {crmDuplicateOperations,validateCrmDuplicateIntent,executeCrmDuplicateMarker,canUseCrmDuplicateMarker,validCrmMarkerAuthorization} from './native-crm-duplicate-marker.mjs';
import {normalizeCrmLifecycle,prepareCrmLifecycle} from './native-crm-lifecycle.mjs';
import {contractNoteOperations,normalizeContractNote,runContractNote,validContractNoteNomination} from './native-contract-note.mjs';
import {normalizeModuleLifecycle,prepareModuleLifecycle} from './native-module-lifecycle.mjs';
import {validProjectTaskNomination} from './native-project-task-release.mjs';
import {catalogDraftOperations,normalizeCatalogDraftMetadata,projectCatalogDraftMetadata,runCatalogDraftMetadata,validCatalogDraftNomination} from './native-catalog-draft-metadata.mjs';
import {readNativeCompanyIdentity} from './native-company-identity.mjs';
import {nativeContractVersionResponse} from './native-contract-version-metadata.mjs';
import {normalizePushRequest,createNativePushRegistry} from './native-push-registration.mjs';
import {normalizeStaffDisplayEdit,readStaffDisplayNames,appendStaffDisplayEdit} from './native-staff-display.mjs';
import {normalizeProjectPieceMetadata,runProjectPieceMetadata} from './native-project-piece-metadata.mjs';
import {normalizeCycleProgressPreview,runCycleProgressPreview} from './native-cycle-progress-preview.mjs';
import {nativeCommercialStaffLimit,nativeStaffCapacity} from './native-staff-capacity.mjs';
import {projectPieceMetadataOperation,cyclePieceMetadataOperation} from './native-operational-policy.mjs';

const scopePattern=/^[A-Za-z0-9_-]{1,120}$/;
const tokenPattern=/^[A-Za-z0-9_-]{43}$/;
const commandPattern=/^[A-Za-z0-9:_-]{8,128}$/;
const sortPattern=/^-?[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const fieldsPattern=/^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const resources=new Set(['Cliente','Catalogo','Projeto','CicloMensal','Tarefa','PecaConteudo','Agenda','Contrato','Financeiro','ApontamentoHora','Patrimonio','SimulacaoDivisao','RoteiroGeracao']);
const responsibleResources=new Set(['Tarefa','PecaConteudo','Projeto','CicloMensal','Cliente','Contrato','Financeiro']);
const reads=new Set(['list_resources','list_related_records','get_record','list_financial_settlements','list_time_entries','get_company_branding','get_proposal_company_identity']);
const roles={admin:'admin',commercial:'comercial',finance:'financeiro',operations:'producao'};
const moduleSet=new Set(NEXTOS_MODULES);
const states=new Set(['pendente','em_andamento','concluida','cancelada']);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const validId=v=>typeof v==='string'&&scopePattern.test(v);
const fail=(status,code)=>Object.assign(new Error(code),{status,code});
const hash=value=>createHash('sha256').update(value).digest('hex');
const reply=(status,code)=>Response.json({error:code,code},{status});
function nativePolicyMetadata(plan){
 const legacy=policyMetadata(plan);
 return {...legacy,planUserLimit:nativeCommercialStaffLimit(plan)??legacy.planUserLimit};
}
export const nativeScopeSql=`SELECT i.id,i.email,m.role,c.payload AS company,p.payload AS profile,c.manual_task_ready AS "manualTaskReady"
 FROM nextos_auth.session s
 JOIN nextos_auth.identity i ON i.id=s.identity_id AND i.enabled AND i.credential_version=s.credential_version
 JOIN nextos_auth.membership m ON m.identity_id=i.id AND m.company_id=$2 AND m.enabled
 JOIN nextos_native.operational_company c ON c.company_id=m.company_id AND c.read_ready
 JOIN nextos_native.operational_profile p ON p.company_id=m.company_id AND p.identity_id=i.id
 WHERE s.token_hash=$1 AND s.expires_at>now()`;
function validatedScope(row,companyId){
 if(!row||!validId(row.id)||typeof row.email!=='string'||!Object.hasOwn(roles,row.role))return null;
 const c=row.company,p=row.profile;
 if(!plain(c)||!plain(p)||c.id!==companyId||c.status!=='ativa'||c.arquivado!==false||
  !Object.hasOwn(PLAN_MAX_MODULES,c.plano)||p.empresa_id!==companyId||p.user_id!==row.id||!validId(p.id)||
  p.status!=='ativo'||p.arquivado!==false||p.papel!==roles[row.role]||p.email_normalizado!==row.email||
  !Array.isArray(p.modulos_habilitados)||p.modulos_habilitados.some(m=>!moduleSet.has(m))||
  !Array.isArray(p.categorias_responsabilidade)||typeof row.manualTaskReady!=='boolean')return null;
 return {company:c,profile:p,user:{id:row.id,email:row.email,role:'user'},manualTaskReady:row.manualTaskReady};
}
function checkedBody(body,{companyIdentityRead,staffDisplayNameEdit,crmDuplicateMarkerAuthorization}){
 if(body?.operation==='native_push')return 'push';
 if(!plain(body)||!validId(body.empresaId))throw fail(400,'INVALID_NATIVE_SCOPE');
 if(crmDuplicateOperations.has(body.operation)){
  if(crmDuplicateMarkerAuthorization===undefined||body.empresaId!==crmDuplicateMarkerAuthorization.companyId)throw fail(503,'CRM_MARKER_NOT_READY');
  validateCrmDuplicateIntent(body);
  return 'crm_marker';
 }
 if(body.operation==='update_three_stage_check')return 'stage_check';
 if(body.operation==='three_stage_capability'&&Object.keys(body).every(k=>['operation','empresaId'].includes(k)))return false;
 if(body.operation==='initialize_three_stage_cycle'){validateThreeStageIntent(body);return 'three_stage';}
 if(body.operation==='set_access_display_name'){if(!staffDisplayNameEdit)throw fail(503,'NATIVE_DISPLAY_UNAVAILABLE');return 'staff_display';}
 if(contractNoteOperations.has(body.operation))return 'contract_note';
 if(body.operation==='preview_cycle_progress')return 'cycle_progress_preview';
 if(catalogDraftOperations.has(body.operation))return 'catalog_draft_metadata';
 if(['get_project_piece_metadata','update_project_piece_metadata'].includes(body.operation))return 'project_piece_metadata';
 if(['resolve_current_access','list_access_profiles'].includes(body.operation)&&Object.keys(body).every(k=>['operation','empresaId'].includes(k)))return false;
 if(body.operation==='list_contract_version_metadata'){
  if(!validId(body.contractId)||Object.keys(body).some(k=>!['operation','empresaId','contractId'].includes(k)))throw fail(400,'INVALID_NATIVE_REQUEST');
  return 'contract_version_metadata';
 }
 if(body.operation==='list_responsible_directory'){
  if(!responsibleResources.has(body.resource)||Object.keys(body).some(k=>!['operation','empresaId','resource'].includes(k)))throw fail(400,'INVALID_RESPONSIBLE_RESOURCE');
  return false;
 }
 if(reads.has(body.operation)){
  if(body.operation==='list_resources'&&(!Array.isArray(body.resources)||!body.resources.length||body.resources.length>10||body.resources.some(r=>!resources.has(r))))throw fail(400,'NATIVE_RESOURCE_NOT_AVAILABLE');
  if(['list_related_records','get_record'].includes(body.operation)&&!resources.has(body.resource))throw fail(400,'NATIVE_RESOURCE_NOT_AVAILABLE');
  if(['get_company_branding','get_proposal_company_identity'].includes(body.operation)){
   if(Object.keys(body).some(key=>!['operation','empresaId'].includes(key)))throw fail(400,'INVALID_NATIVE_REQUEST');
   if(!companyIdentityRead)throw fail(503,'NATIVE_INTEGRATION_NOT_READY');
  }
  return false;
 }
 if(body.operation==='command'&&body.resource==='Agenda')return 'agenda';
 if(body.operation==='command'&&body.resource==='Cliente'&&['create','update','archive','restore'].includes(body.action))return 'crm';
 if(body.operation==='command'&&body.resource==='Tarefa'&&body.action==='update'&&validId(body.id)&&
   typeof body.commandId==='string'&&commandPattern.test(body.commandId)&&plain(body.data)&&
   Object.keys(body.data).length===2&&body.data.status_manual_ativo===true&&states.has(body.data.status))return 'task';
 if(body.operation==='command'&&['Contrato','Projeto','Tarefa'].includes(body.resource)&&['create','update','archive','restore'].includes(body.action))return 'module';
 if(['settle_financial','reverse_financial'].includes(body.operation))return 'finance';
 if(body.operation==='settle_financial_batch')return 'batch';
 if(['generate_contract_financial','create_recurring_tasks'].includes(body.operation))return 'automation';
 // Never send unsupported commands to the core: no bypass, synthetic writes,
 // finance settlement or external integration until their adapters are ready.
 throw fail(503,'NATIVE_OPERATION_NOT_READY');
}
function safeSort(sort){
 if(typeof sort!=='string'||!sortPattern.test(sort))throw fail(400,'INVALID_NATIVE_SORT');
 return [sort.replace(/^-/,'') ,sort.startsWith('-')?'DESC':'ASC'];
}
function checkedRecord(row,company,id){
 if(!plain(row)||!validId(row.id)||row.empresa_id!==company||(id!==undefined&&row.id!==id))throw fail(503,'NATIVE_SCOPE_MISMATCH');
 return row;
}
function makeEntities({db,scope,companyId,write,body,key}){
 const tables={Cliente:{table:'nextos_native.client',id:'client_id'},record:{table:'nextos_native.operational_record',id:'record_id'}};
 const entities={};
 const crmVersions=new Map();
 const crmCanUpdate=canPerform({...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true},'update','Cliente');
 const clientRevision=id=>crmVersions.get(id);
 let eventWritten=false,mutationWritten=false;
 const fingerprint=write?createHmac('sha256',key).update(JSON.stringify([companyId,scope.user.id,body.id,body.data.status])).digest('hex'):null;
 async function readRecord(resource,id,lock=false){
  if(!validId(id))throw fail(400,'INVALID_NATIVE_ID');
  const t=resource==='Cliente'?tables.Cliente:tables.record;
  const query=resource==='Cliente'?`SELECT payload${crmCanUpdate?',revision::text AS native_revision':''} FROM ${t.table} WHERE company_id=$1 AND ${t.id}=$2`:
    `SELECT payload,revision::text AS native_revision FROM ${t.table} WHERE company_id=$1 AND ${t.id}=$2 AND resource=$3`;
  const {rows}=await db.query(query+(lock?' FOR UPDATE':''),resource==='Cliente'?[companyId,id]:[companyId,id,resource]);
  if(rows.length>1)throw fail(503,'NATIVE_SCOPE_MISMATCH');
  if(!rows.length)return null;
  const record=checkedRecord(rows[0].payload,companyId,id);
  if(resource==='Cliente'&&crmCanUpdate)crmVersions.set(record.id,rows[0].native_revision);
  return resource==='Tarefa'&&String(record.template_key||'').startsWith('nextos-three-stage-v1:')?{...record,native_revision:rows[0].native_revision}:record;
 }
 for(const resource of resources){
  entities[resource]={
   get:id=>readRecord(resource,id,write&&resource==='Tarefa'&&id===body.id),
   async filter(query,sort='-created_date',limit=500){
    if(!plain(query)||query.empresa_id!==companyId||!Number.isSafeInteger(limit)||limit<1||limit>1000)throw fail(403,'NATIVE_SCOPE_REQUIRED');
    if(Object.entries(query).some(([k,v])=>!fieldsPattern.test(k)||typeof v!=='string'||v.length>512))throw fail(400,'INVALID_NATIVE_FILTER');
    const [field,direction]=safeSort(sort),t=resource==='Cliente'?tables.Cliente:tables.record;
    const args=[companyId,JSON.stringify(query),field,limit+1];
    const extra=resource==='Cliente'?'':' AND resource=$5';
    if(extra)args.push(resource);
    const revision=resource==='Projeto'||resource==='Cliente'&&crmCanUpdate?',revision::text AS native_revision':'';
    const {rows}=await db.query(`SELECT payload${revision} FROM ${t.table} WHERE company_id=$1 AND payload @> $2::jsonb${extra}
      ORDER BY payload->$3 ${direction} NULLS LAST,${t.id} ASC LIMIT $4`,args);
    if(rows.length>limit)throw fail(503,'NATIVE_SCOPE_INCOMPLETE');
    return rows.map(row=>{
     const record=checkedRecord(row.payload,companyId);
     if(resource==='Cliente'&&crmCanUpdate)crmVersions.set(record.id,row.native_revision);
     return resource==='Projeto'?{...record,native_revision:row.native_revision}:record;
    });
   }
  };
 }
 entities.Empresa={async get(id){return id===companyId?scope.company:null;}};
 entities.UsuarioAcesso={
  async filter(query){const p=scope.profile;
   if(!plain(query)||Object.keys(query).length!==1)throw fail(403,'NATIVE_PROFILE_SCOPE');
   const [field]=Object.keys(query);
   if(!['user_id','email_normalizado'].includes(field))throw fail(403,'NATIVE_PROFILE_SCOPE');
   return p[field]===query[field]?[p]:[];
  },
  async get(id){return id===scope.profile.id?scope.profile:null;}
 };
 entities.EventoSistema={
  async filter(query){
   if(!write||query.empresa_id!==companyId||query.correlation_id!==body.commandId)throw fail(403,'NATIVE_EVENT_SCOPE');
   const {rows}=await db.query('SELECT event_id,actor_id,task_id,fingerprint FROM nextos_native.operational_task_command WHERE company_id=$1 AND command_id=$2',[companyId,body.commandId]);
   if(!rows.length)return [];
   const previous=rows[0];
   if(previous.fingerprint!==fingerprint||previous.actor_id!==scope.user.id||previous.task_id!==body.id)throw fail(409,'COMMAND_REPLAY_CONFLICT');
   return [{id:String(previous.event_id),empresa_id:companyId,correlation_id:body.commandId,entidade:'Tarefa',comando:'nextos_update_Tarefa',registro_id:body.id,usuario_id:scope.user.id}];
  },
  async create(event){
   // Only the exact original manual-task event may enter this limited outbox.
   // Denied/access events are captured by the external privacy audit.
   if(!write||event.empresa_id!==companyId||event.comando!=='nextos_update_Tarefa'||event.registro_id!==body.id||event.usuario_id!==scope.user.id||event.correlation_id!==body.commandId||!mutationWritten)
    throw fail(403,'NATIVE_EVENT_NOT_AVAILABLE');
   const {rowCount,rows}=await db.query(`INSERT INTO nextos_native.operational_task_command(company_id,command_id,actor_id,task_id,fingerprint,event_status)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING event_id`,[companyId,body.commandId,scope.user.id,body.id,fingerprint,body.data.status]);
   if(rowCount!==1)throw fail(503,'NATIVE_AUDIT_UNAVAILABLE');
   eventWritten=true;return {id:String(rows[0].event_id)};
  }
 };
 if(write)entities.Tarefa.update=async(id,patch)=>{
  if(id!==body.id||!plain(patch)||Object.keys(patch).some(k=>!['status','status_manual_ativo','concluida','data_conclusao','data_inicio','status_manual_por','status_manual_em'].includes(k)))throw fail(403,'NATIVE_WRITE_SCOPE');
  const current=await readRecord('Tarefa',id,true);
  if(!current||current.arquivado===true||patch.status!==body.data.status||patch.status_manual_ativo!==true||patch.status_manual_por!==scope.user.id)throw fail(409,'NATIVE_TASK_MISMATCH');
  const next={...current,...patch,updated_date:new Date().toISOString()};
  const {rows,rowCount}=await db.query(`UPDATE nextos_native.operational_record SET payload=$3::jsonb,revision=revision+1
    WHERE company_id=$1 AND resource='Tarefa' AND record_id=$2 RETURNING payload`,[companyId,id,JSON.stringify(next)]);
  if(rowCount!==1)throw fail(503,'NATIVE_WRITE_UNCONFIRMED');
  mutationWritten=true;return checkedRecord(rows[0].payload,companyId,id);
 };
 return {entities,readRecord,clientRevision,confirmed:()=>mutationWritten&&eventWritten};
}
// A real PostgreSQL transaction, supplied by the existing native driver adapter.
// The browser only talks to the same-origin service, not a generic entity API.
export function createNativeOperationalService({withTransaction,record,key,push,companyIdentityRead=false,withStaffDisplayTransaction,staffDisplayCapability,crmDuplicateMarkerAuthorization,projectTaskLifecycleAuthorization,manualAgendaAuthorization,contractNoteAuthorization,catalogDraftMetadataAuthorization,financeReleaseQaMode,requireFinanceNomination=false,operationalPolicy,contractVersionMetadata,threeStageEnabled=false}){
 if(typeof threeStageEnabled!=='boolean')throw TypeError('Boolean three-stage feature flag required');
 if(contractVersionMetadata!==undefined&&typeof contractVersionMetadata?.list!=='function')throw TypeError('Dedicated contract metadata capability required');
 if(typeof requireFinanceNomination!=='boolean'||requireFinanceNomination&&financeReleaseQaMode!==undefined)throw TypeError('Exclusive finance runtime mode required');
 if(withStaffDisplayTransaction!==undefined&&(typeof withStaffDisplayTransaction!=='function'||withStaffDisplayTransaction===withTransaction))throw TypeError('Separate display name capability required');
 if(staffDisplayCapability!==undefined&&(withStaffDisplayTransaction!==undefined||
    typeof staffDisplayCapability?.read!=='function'||typeof staffDisplayCapability?.append!=='function'))
  throw TypeError('Separate typed display capability required');
 if(crmDuplicateMarkerAuthorization!==undefined&&!validCrmMarkerAuthorization(crmDuplicateMarkerAuthorization))throw TypeError('Reviewed CRM marker identity required');
 if(projectTaskLifecycleAuthorization!==undefined&&!validProjectTaskNomination(projectTaskLifecycleAuthorization))throw TypeError("Reviewed project task nomination required");
 if(manualAgendaAuthorization!==undefined&&!validProjectTaskNomination(manualAgendaAuthorization))throw TypeError("Reviewed manual agenda nomination required");
 if(operationalPolicy!==undefined&&(typeof operationalPolicy.lookup!=='function'||manualAgendaAuthorization!==undefined||contractNoteAuthorization!==undefined))throw TypeError('Exclusive signed operating policy required');
 const grantFor=(scope,operation,target)=>operationalPolicy?.lookup({companyId:scope.company.id,identityId:scope.user.id,profileId:scope.profile.id,role:scope.profile.papel,operation,...target});
 const scoped=(grant,targetKey,targetId)=>grant===undefined||grant===null?undefined:{companyId:grant.companyId,identityId:grant.identityId,profileId:grant.profileId,profileDigest:grant.profileDigest,[targetKey]:targetId};
 const manualAgendaNomination=manualAgendaAuthorization===undefined?undefined:Object.freeze({...manualAgendaAuthorization});
 if(contractNoteAuthorization!==undefined&&!validContractNoteNomination(contractNoteAuthorization))throw TypeError('Reviewed contract note nomination required');
 const contractNoteNomination=contractNoteAuthorization===undefined?undefined:Object.freeze({...contractNoteAuthorization});
 if(catalogDraftMetadataAuthorization!==undefined&&!validCatalogDraftNomination(catalogDraftMetadataAuthorization))throw TypeError('Reviewed catalog draft nomination required');
 const catalogDraftNomination=catalogDraftMetadataAuthorization===undefined?undefined:Object.freeze({...catalogDraftMetadataAuthorization});
 const projectTaskNomination=projectTaskLifecycleAuthorization===undefined?undefined:Object.freeze({...projectTaskLifecycleAuthorization});
 const financeQa=copyFinanceReleaseQaMode(financeReleaseQaMode);
 const crmMarkerNomination=crmDuplicateMarkerAuthorization===undefined?undefined:Object.freeze({...crmDuplicateMarkerAuthorization});
 if(typeof withTransaction!=='function'||typeof record!=='function'||!Buffer.isBuffer(key)||key.length!==32)throw TypeError('Dedicated storage, privacy audit and key required');
 const secret=Buffer.from(key);
 if(push&&Buffer.isBuffer(push.key)&&push.key.equals(secret))throw TypeError('Independent push key required');
 const pushRegistry=push===undefined?null:createNativePushRegistry(push);
 return async({token,body,transcriptionPermission})=>{
  if(typeof token!=='string'||!tokenPattern.test(token))return reply(401,'UNAUTHENTICATED');
  if(['native_session','native_workspaces'].includes(body?.operation)){
   if(!plain(body)||Object.keys(body).some(k=>k!=='operation'))return reply(400,'INVALID_NATIVE_REQUEST');
   try{
    return await withTransaction(async db=>{
     const {rows}=await db.query(nativeScopeSql.replace(' AND m.company_id=$2','')+' ORDER BY m.company_id LIMIT 501',[hash(token)]);
     if(rows.length>500)throw fail(503,'NATIVE_SCOPE_INCOMPLETE');
     const scopes=rows.map(row=>validatedScope(row,row.company?.id));
     if(scopes.some(s=>!s)||new Set(scopes.map(s=>s.company.id)).size!==scopes.length)throw fail(503,'NATIVE_SCOPE_MISMATCH');
     if(!scopes.length){await record({action:'access',outcome:'denied'});return reply(401,'UNAUTHENTICATED');}
     for(const s of scopes)await record({action:'access',outcome:'allowed',actorId:s.user.id,companyId:s.company.id});
     return Response.json(body.operation==='native_session'?{user:scopes[0].user}:{workspaces:scopes.map(s=>({
      empresaId:s.company.id,nome:s.company.nome_fantasia||s.company.nome||'Empresa',plano:s.company.plano,status:s.company.status,
      billingRecoveryOnly:false,papel:s.profile.papel,profileStatus:s.profile.status
     }))});
    });
   }catch{return reply(503,'NATIVE_SERVICE_UNAVAILABLE');}
  }
  if(transcriptionPermission==='preflight'||transcriptionPermission==='ready'){
   if(!validId(body?.empresaId))return reply(400,'INVALID_NATIVE_SCOPE');
   try {
    return await withTransaction(async db=>{
     const {rows}=await db.query(nativeScopeSql,[hash(token),body.empresaId]);
     const scope=rows.length===1?validatedScope(rows[0],body.empresaId):null;
     const profile=scope?{...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true}:null;
     if(!profile||(!canPerform(profile,'use_ai','CentralIA')&&!canPerform(profile,'use_ai','PecaConteudo'))){
      await record({action:'access',outcome:'denied'});
      return reply(403,'FORBIDDEN');
     }
     if(transcriptionPermission==='ready')await record({action:'access',outcome:'allowed',actorId:scope.user.id,companyId:body.empresaId});
     return Response.json({allowed:true});
    });
   } catch { return reply(503,'NATIVE_SERVICE_UNAVAILABLE'); }
  }
  let write,batch,automation;try{write=checkedBody(body,{companyIdentityRead,crmDuplicateMarkerAuthorization:crmMarkerNomination,staffDisplayNameEdit:withStaffDisplayTransaction!==undefined||staffDisplayCapability!==undefined});if(write==='staff_display')body=normalizeStaffDisplayEdit(body);if(write==='finance')body=body.operation==='reverse_financial'?normalizeNativeReversal(body):normalizeNativeSettlement(body);if(write==='batch')batch=normalizeFinanceBatch(body);if(write==='automation')automation=normalizeNativeAutomation(body);if(write==='agenda')body=normalizeAgendaCommand(body);if(write==='crm')body=normalizeCrmLifecycle(body);if(write==='module')body=normalizeModuleLifecycle(body);if(write==='contract_note')normalizeContractNote(body);if(write==='push')body=normalizePushRequest(body);if(write==='catalog_draft_metadata')body=normalizeCatalogDraftMetadata(body);if(write==='project_piece_metadata')body=normalizeProjectPieceMetadata(body);if(write==='cycle_progress_preview')body=normalizeCycleProgressPreview(body);}catch(e){return reply(e.status??400,e.code??'INVALID_NATIVE_REQUEST');}
  try{
   const executeScoped=(transaction,withDisplayRead=false)=>transaction(async db=>{
    if(write==='crm_marker'||write==='staff_display'&&!staffDisplayCapability)await db.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
    const {rows}=await db.query(nativeScopeSql,[hash(token),body.empresaId]);
    const scope=rows.length===1?validatedScope(rows[0],body.empresaId):null;
    if(!scope){await record({action:'access',outcome:'denied'});return reply(403,'FORBIDDEN');}
    if(body.operation==='three_stage_capability'){
     const profile={...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true};
     return Response.json({enabled:threeStageEnabled===true&&scope.company.three_stage_cycle_enabled===true&&profile.papel==='admin'&&canPerform(profile,'create','Tarefa')&&canPerform(profile,'read','CicloMensal')});
    }
    if(write==='stage_check'){
     const profile={...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true};
     if(!canPerform(profile,'update','Tarefa')||!canPerform(profile,'read','CicloMensal'))throw fail(403,'FORBIDDEN');
     const result=await updateNativeStageCheck({db,scope,body,enabled:threeStageEnabled});
     // Fail closed: mutation and durable event must commit in the SAME db transaction.
     const audit=await db.query(`INSERT INTO nextos_native.operational_task_command
       (company_id,command_id,actor_id,task_id,fingerprint,event_status)
       VALUES($1,$2,$3,$4,$5,$6) RETURNING event_id`,
       [scope.company.id,'issue41:'+result.audit.digest.slice(0,32),scope.user.id,body.taskId,result.audit.digest,'checklist_item_updated']);
     if(audit.rowCount!==1)throw fail(503,'CHECKLIST_AUDIT_UNAVAILABLE');
     await record({action:'access',outcome:'allowed',actorId:scope.user.id,companyId:scope.company.id});
     return Response.json({task:result.task,revision:result.revision});
    }
    if(write==='three_stage'){
     const payload=await initializeNativeThreeStageCycle({db,scope,body,enabled:threeStageEnabled&&canPerform({...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true},'create','Tarefa')&&canPerform({...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true},'read','CicloMensal')});
     await record({action:'access',outcome:'allowed',actorId:scope.user.id,companyId:scope.company.id});
     return Response.json(payload);
    }
    if(write==='contract_version_metadata'){
     const profile={...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true};
     if(scope.profile.papel!=='admin'||!canPerform(profile,'read','ContratoDocumento'))throw fail(403,'FORBIDDEN');
     if(!contractVersionMetadata)throw fail(503,'NATIVE_CONTRACT_VERSIONS_UNAVAILABLE');
     const {rows}=await db.query(`SELECT 1 AS present FROM nextos_native.operational_record
      WHERE company_id=$1 AND resource='Contrato' AND record_id=$2 AND payload->>'empresa_id'=$1 AND payload->>'id'=$2`,[body.empresaId,body.contractId]);
     if(rows.length!==1)throw fail(404,'CONTRACT_NOT_FOUND');
     const versions=nativeContractVersionResponse(await contractVersionMetadata.list({sessionHash:hash(token),companyId:body.empresaId,contractId:body.contractId}));
     await record({action:'access',outcome:'allowed',actorId:scope.user.id,companyId:body.empresaId});
     return Response.json({documents:versions,metadataOnly:true});
    }
    if(write==='contract_note'){
     if(body.operation==='update_contract_internal_note'){
      // Serialize with CRM archiving before reading the linked client. The
      // contract row lock alone cannot serialize a write to the client row.
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[body.empresaId]);
      const check=await db.query(nativeScopeSql,[hash(token),body.empresaId]);
      const renewed=check.rows.length===1?validatedScope(check.rows[0],body.empresaId):null;
      if(!renewed||JSON.stringify(renewed)!==JSON.stringify(scope))throw fail(403,'FORBIDDEN');
     }
     const grant=grantFor(scope,'contract.internal_note');
     const payload=await runContractNote({db,scope,body,key:secret,signed:!!grant,authorization:contractNoteNomination??scoped(grant,'contractId',body.id)});
     await record({action:'access',outcome:'allowed',actorId:scope.user.id,companyId:body.empresaId});
     return Response.json(payload);
    }
    if(write==='catalog_draft_metadata'){
     if(!catalogDraftNomination)throw fail(503,'CATALOG_DRAFT_NOT_READY');
     if(body.operation==='update_catalog_draft_metadata'){
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[body.empresaId]);
      const check=await db.query(nativeScopeSql,[hash(token),body.empresaId]);
      const renewed=check.rows.length===1?validatedScope(check.rows[0],body.empresaId):null;
      if(!renewed||JSON.stringify(renewed)!==JSON.stringify(scope))throw fail(403,'FORBIDDEN');
     }
     const payload=await runCatalogDraftMetadata({db,scope,body,key:secret,authorization:catalogDraftNomination});
     await record({action:'access',outcome:'allowed',actorId:scope.user.id,companyId:body.empresaId});
     return Response.json(payload);
    }
    if(write==='project_piece_metadata'){
     const getAuthorization=()=>grantFor(scope,body.cycleId?cyclePieceMetadataOperation:projectPieceMetadataOperation,{pieceId:body.id,cycleId:body.cycleId});
     if(!operationalPolicy)throw fail(503,'PIECE_METADATA_NOT_READY');
     if(!getAuthorization())throw fail(403,'FORBIDDEN');
     if(body.operation==='update_project_piece_metadata'){
      // Use the same transaction's company fence as CRM and project commands,
      // then renew the actor's scope before reading or locking linked rows.
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[body.empresaId]);
      const check=await db.query(nativeScopeSql,[hash(token),body.empresaId]);
      const renewed=check.rows.length===1?validatedScope(check.rows[0],body.empresaId):null;
      if(!renewed||JSON.stringify(renewed)!==JSON.stringify(scope))throw fail(403,'FORBIDDEN');
     }
     const payload=await runProjectPieceMetadata({db,scope,body,key:secret,getAuthorization,token});
     await record({action:'access',outcome:'allowed',actorId:scope.user.id,companyId:body.empresaId});
     return Response.json(payload);
    }
    if(write==='cycle_progress_preview'||write==='crm_marker'){
     const payload=write==='cycle_progress_preview'
      ?await runCycleProgressPreview({db,scope,body})
      :await executeCrmDuplicateMarker({db,scope,body,key:secret,authorization:crmMarkerNomination});
     await record({action:'access',outcome:'allowed',actorId:scope.user.id,companyId:body.empresaId});
     return Response.json(payload);
    }
    if(['get_company_branding','get_proposal_company_identity'].includes(body.operation)){
     const profile={...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true};
     const proposal=body.operation==='get_proposal_company_identity';
     if(proposal&&!canPerform(profile,'use_ai','PropostaIA'))throw fail(403,'FORBIDDEN');
     const includeLegal=proposal||canPerform(profile,'read','Financeiro')||canPerform(profile,'read','RoteiroGeracao');
     const companyIdentity=await readNativeCompanyIdentity(db,body.empresaId,{includeLegal});
     await record({action:'access',outcome:'allowed',actorId:scope.user.id,companyId:body.empresaId});
     return Response.json(proposal?{companyIdentity}:{companyBranding:companyIdentity});
    }
    if(body.operation==='list_access_profiles'||write==='staff_display'){
     const actor={...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true};
     if(!canPerform(actor,'manage_users','UsuarioAcesso')){
      await record({action:'access',outcome:'denied'});
      return reply(403,'FORBIDDEN');
     }
     if(write==='staff_display'){
      if(staffDisplayCapability){
       await record({action:'access',outcome:'allowed',actorId:scope.user.id,companyId:body.empresaId});
       return {staffDisplayActor:scope.user.id};
      }
      const result=await appendStaffDisplayEdit(db,body,{actorId:scope.user.id,key:secret});
      await record({action:'access',outcome:'allowed',actorId:scope.user.id,companyId:body.empresaId});
      return Response.json(result);
     }
     // This is the selected company's administrative directory, not the
     // responsible-user picker. Do not expose credentials or other companies.
     const {rows:listed}=await db.query(`SELECT p.profile_id AS id,p.identity_id AS identity,i.email,m.role,
       i.enabled AS "identityEnabled",m.enabled AS "memberEnabled",p.payload AS profile
      FROM nextos_native.operational_profile p
      JOIN nextos_auth.membership m ON m.company_id=p.company_id AND m.identity_id=p.identity_id
      JOIN nextos_auth.identity i ON i.id=p.identity_id
      WHERE p.company_id=$1 AND p.payload->'arquivado'='false'::jsonb
      ORDER BY p.profile_id LIMIT 501`,[body.empresaId]);
     if(listed.length>500)throw fail(503,'NATIVE_SCOPE_INCOMPLETE');
     let profiles=listed.map(row=>{
      const p=row.profile;
      if(!plain(p)||!validId(row.id)||!validId(row.identity)||p.id!==row.id||p.user_id!==row.identity||
        p.empresa_id!==body.empresaId||p.arquivado!==false||!Object.hasOwn(roles,row.role)||p.papel!==roles[row.role]||
        typeof row.email!=='string'||row.email!==p.email_normalizado||
        !['ativo','convidado','suspenso','revogado'].includes(p.status)||
        typeof row.memberEnabled!=='boolean'||typeof row.identityEnabled!=='boolean')throw fail(503,'NATIVE_SCOPE_MISMATCH');
      const enabled=p.status==='ativo'&&row.memberEnabled&&row.identityEnabled;
      return {id:row.id,nome:String(p.nome||'').trim().slice(0,160),email_normalizado:row.email,papel:p.papel,
       status:enabled?'ativo':['revogado','suspenso'].includes(p.status)?p.status:'pendente_ativacao',
       // Registered assignment metadata; showing it never implies active access.
       responsibilityCategories:Array.isArray(p.categorias_responsabilidade)
        ?normalizeStringList(p.categorias_responsabilidade.filter(value=>typeof value==='string'),RESPONSIBILITY_CATEGORIES):null,
       effectiveModules:enabled?getEffectiveModules({...p,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true}):[]};
     });
     if(withDisplayRead){
      const eligible=profiles.filter(p=>p.status==='ativo'&&p.papel!=='admin').map(p=>p.id);
      let names=null;
      if(staffDisplayCapability){
       try{
        const rows=eligible.length===0?[]:await staffDisplayCapability.read({
         sessionHash:hash(token),companyId:body.empresaId,actorId:scope.user.id,profileIds:eligible});
        if(!Array.isArray(rows)||rows.length>eligible.length)throw Error('invalid projection');
        names=new Map(rows.map(row=>{
         const normalized=normalizeStaffDisplayEdit({profileId:row.profileId,
          displayName:row.displayName,expectedRevision:0}).displayName;
         if(!eligible.includes(row.profileId)||!Number.isInteger(row.revision)||row.revision<1||
            row.revision>2147483647||row.displayName!==normalized)throw Error('invalid projection');
         return [row.profileId,row];
        }));
        if(names.size!==rows.length)throw Error('repeated projection');
       }catch{names=null;}
      }else names=await readStaffDisplayNames(db,body.empresaId,eligible);
      const eligibleSet=new Set(eligible);
      if(names!==null)profiles=profiles.map(p=>{
       if(!eligibleSet.has(p.id))return p;
       const name=names.get(p.id);
       return {...p,nome:name?.displayName??p.nome,displayNameRevision:name?.revision??0};
      });
     }
     profiles.sort((a,b)=>(a.nome||a.email_normalizado).localeCompare(b.nome||b.email_normalizado,'pt-BR'));
     await record({action:'access',outcome:'allowed',actorId:scope.user.id,companyId:body.empresaId});
     return Response.json({profiles,readOnly:true,staffCapacity:nativeStaffCapacity(scope.company)});
    }
    if(body.operation==='list_responsible_directory'){
     const profile={...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true};
     if(!canPerform(profile,'read',body.resource))throw fail(403,'FORBIDDEN');
     const {rows:linked}=await db.query(`SELECT i.id,i.email,m.role,p.payload AS profile
      FROM nextos_native.operational_profile p
      JOIN nextos_auth.membership m ON m.company_id=p.company_id AND m.identity_id=p.identity_id AND m.enabled
      JOIN nextos_auth.identity i ON i.id=p.identity_id AND i.enabled
      WHERE p.company_id=$1 AND p.payload->>'status'='ativo' AND p.payload->'arquivado'='false'::jsonb
      ORDER BY p.profile_id LIMIT 501`,[body.empresaId]);
     if(linked.length>=500)throw fail(503,'NATIVE_SCOPE_INCOMPLETE');
     const profiles=linked.map(row=>{
      const checked=validatedScope({...row,company:scope.company,manualTaskReady:scope.manualTaskReady},body.empresaId);
      if(!checked)throw fail(503,'NATIVE_SCOPE_MISMATCH');
      return publicResponsibleProfile({...checked.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true});
     }).sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));
     await record({action:'access',outcome:'allowed',actorId:scope.user.id,companyId:body.empresaId});
     return Response.json({profiles,policy:nativePolicyMetadata(scope.company.plano)});
    }
    if(body.operation==='resolve_current_access'){
     const {entities,readRecord}=makeEntities({db,scope,companyId:body.empresaId,write:false,body,key:secret});
     const access=await resolveAccessProfile(scope.user,entities,{empresaId:body.empresaId,allowBootstrap:false,touchLastAccess:false});
     let nativeCatalogDraftProjection={};
     if(access.allowed&&catalogDraftNomination?.companyId===body.empresaId&&catalogDraftNomination.identityId===scope.user.id){
      await db.query('SAVEPOINT nextos_catalog_draft_projection');
      try{
       nativeCatalogDraftProjection=await projectCatalogDraftMetadata({db,scope,key:secret,authorization:catalogDraftNomination,companyId:body.empresaId});
      }catch{await db.query('ROLLBACK TO SAVEPOINT nextos_catalog_draft_projection');}
      await db.query('RELEASE SAVEPOINT nextos_catalog_draft_projection');
     }
     let nativeCrmDuplicateMarker=false;
     if(access.allowed&&crmMarkerNomination?.companyId===body.empresaId){
      await db.query('SAVEPOINT nextos_marker_projection');
      try{
       nativeCrmDuplicateMarker=await canUseCrmDuplicateMarker(db,scope,body.empresaId,crmMarkerNomination);
      }catch{await db.query('ROLLBACK TO SAVEPOINT nextos_marker_projection');}
      await db.query('RELEASE SAVEPOINT nextos_marker_projection');
     }
     let nativeManualAgenda;
     const signedAgenda=grantFor(scope,'agenda.internal.create');
     if(access.allowed&&(signedAgenda||manualAgendaNomination?.companyId===body.empresaId&&manualAgendaNomination.identityId===scope.user.id)){
      await db.query('SAVEPOINT nextos_agenda_projection');
      try{
       if(signedAgenda){
        const {rows}=await db.query(`SELECT record_id FROM nextos_native.operational_record WHERE company_id=$1 AND resource='Projeto'
         AND payload->'arquivado'='false'::jsonb AND payload->>'status' IN ('planejamento','agendado','em_andamento','aprovacao')
         AND ($2::boolean OR payload->>'responsavel_id'=$3) ORDER BY record_id LIMIT 21`,[body.empresaId,scope.profile.papel==='admin',scope.profile.id]);
        if(rows.length>20)throw fail(503,'NATIVE_SCOPE_INCOMPLETE');
        const projectIds=[];
        for(const row of rows){
         try{const project=await reviewedManualAgendaProject({db,scope,company:body.empresaId,authorization:scoped(signedAgenda,'projectId',row.record_id),readRecord,signed:true});projectIds.push(project.id);}
         catch(e){if(e.status!==409)throw e;}
        }
        if(projectIds.length)nativeManualAgenda={projectId:projectIds[0],projectIds,profileId:scope.profile.id};
       }else{const project=await reviewedManualAgendaProject({db,scope,company:body.empresaId,authorization:manualAgendaNomination,readRecord});
        nativeManualAgenda={projectId:project.id,profileId:scope.profile.id};}

      }catch{await db.query('ROLLBACK TO SAVEPOINT nextos_agenda_projection');}
      await db.query('RELEASE SAVEPOINT nextos_agenda_projection');
     }
     await record(access.allowed?{action:'access',outcome:'allowed',actorId:scope.user.id,companyId:body.empresaId}:{action:'access',outcome:'denied'});
     return Response.json({allowed:access.allowed,reason:access.reason,accessProfile:access.profile,policy:nativePolicyMetadata(scope.company.plano),
      nativeAdmin:false,...nativeCatalogDraftProjection,...(nativeManualAgenda?{nativeManualAgenda}:{}),...(nativeCrmDuplicateMarker?{nativeCrmDuplicateMarker:true}:{}),nativeInviteSupported:false,nativeInviteRequiresNativeAdmin:true,nativeResendSupported:false,nativeRemovalSupported:false});
    }
    if(write==='task'&&!scope.manualTaskReady)return reply(503,'NATIVE_OPERATION_NOT_READY');
    // Serialize manual commands per company in PostgreSQL. No process-local
    // lock as the sole protection across replicas. Recheck the session after lock.
    if(write){
     await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[body.empresaId]);
     const check=await db.query(nativeScopeSql,[hash(token),body.empresaId]);
     const renewed=check.rows.length===1?validatedScope(check.rows[0],body.empresaId):null;
     if(!renewed||(write==='task'&&!renewed.manualTaskReady)||JSON.stringify(renewed)!==JSON.stringify(scope))throw fail(403,'FORBIDDEN');
     if(write==='task'){
      const previous=await db.query('SELECT fingerprint FROM nextos_native.operational_task_command WHERE company_id=$1 AND command_id=$2',[body.empresaId,body.commandId]);
      const fingerprint=createHmac('sha256',secret).update(JSON.stringify([body.empresaId,scope.user.id,body.id,body.data.status])).digest('hex');
      if(previous.rows.length&&previous.rows[0].fingerprint!==fingerprint)throw fail(409,'COMMAND_REPLAY_CONFLICT');
      if((await db.query('SELECT 1 FROM nextos_native.operational_finance_command WHERE company_id=$1 AND command_id=$2',[body.empresaId,body.commandId])).rows.length)throw fail(409,'COMMAND_REPLAY_CONFLICT');
     }
    }
    if(requireFinanceNomination&&(write==='finance'||write==='batch'))return reply(503,'NATIVE_FINANCE_RELEASE_UNAVAILABLE');
    // This hook exists solely for the isolated QA constructor; no production
    // runtime setting maps to it. Only the dedicated transactional fixture
    // with an exact nomination may reach the existing adapters.
    if(financeQa&&(write==='finance'||write==='batch')){
     let transactional=false;
     try{transactional=await checkFinanceReleaseQaMode({db,scope,body,mode:financeQa});}
     catch(error){
      if(error?.status===503&&['NATIVE_FINANCE_RELEASE_UNAVAILABLE','NATIVE_FINANCE_QA_WRONG_DATABASE','NATIVE_FINANCE_QA_GATE_OPEN','NATIVE_FINANCIAL_NOT_READY'].includes(error.code))
       return reply(503,error.code);
      throw error;
     }
     if(!transactional)return reply(503,'NATIVE_FINANCE_QA_DRY_RUN');
    }
    const runCore=async(operationBody,kind)=>{
     const {entities,readRecord,clientRevision,confirmed}=makeEntities({db,scope,companyId:operationBody.empresaId,write:kind==='task',body:operationBody,key:secret});
     const finance=kind==='finance'?await createFinanceSettlementAdapter({db,scope,body:operationBody,key:secret,readRecord,finance:entities.Financeiro}):null;
     if(finance)entities.EventoSistema.create=finance.capture;
     const result=await handleRequest(new Request('https://nextflowss.com/api/v1/native/authorized-data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(operationBody)}),
      {createClient:()=>({auth:{me:async()=>scope.user},asServiceRole:{entities}}),nativeFinancialReversal:kind==='finance'&&operationBody.operation==='reverse_financial'});
     const payload=await result.json();
     if(kind&&(!result.ok||payload.auditRecorded!==true||(kind==='task'&&!payload.idempotentReplay&&!confirmed())))
      throw fail(result.ok?503:result.status,result.ok?'NATIVE_WRITE_UNCONFIRMED':(payload.code??'NATIVE_COMMAND_REJECTED'));
     if(finance)await finance.confirm(payload);
     if(!kind&&result.ok){
      const projectClient=record=>{
       // Preserve all of the original role-specific projections. Only editors receive the scoped counter.
       const version=clientRevision(record?.id);
       return typeof version==='string'?{...record,native_revision:version}:record;
      };
      if(Array.isArray(payload.resources?.Cliente))payload.resources.Cliente=payload.resources.Cliente.map(projectClient);
      if(operationBody.resource==='Cliente'){
       if(payload.record)payload.record=projectClient(payload.record);
       if(Array.isArray(payload.records))payload.records=payload.records.map(projectClient);
      }
     }
     return {status:result.status,ok:result.ok,payload};
    };
    let result;
    if(write==='push'){
     const payload=pushRegistry?await pushRegistry.execute({db,scope,body}):body.pushOperation==='config'?{configured:false,publicKey:''}:null;
     if(!payload)throw fail(503,'PUSH_NOT_READY');
     result={status:200,ok:true,payload};
    }else if(write==='crm'||write==='module'){
     const {entities,readRecord,clientRevision}=makeEntities({db,scope,companyId:body.empresaId,write:false,body,key:secret});
     const lookupProfile=async id=>{
      const {rows}=await db.query('SELECT i.id,i.email,m.role,p.payload AS profile FROM nextos_native.operational_profile p JOIN nextos_auth.identity i ON i.id=p.identity_id AND i.enabled JOIN nextos_auth.membership m ON m.company_id=p.company_id AND m.identity_id=p.identity_id AND m.enabled WHERE p.company_id=$1 AND p.profile_id=$2',[body.empresaId,id]);
      if(rows.length!==1)return null;
      const verified=validatedScope({...rows[0],company:scope.company,manualTaskReady:scope.manualTaskReady},body.empresaId);
      return verified?{...verified.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true}:null;
     };
     const op=await (write==='crm'?prepareCrmLifecycle:prepareModuleLifecycle)({db,scope,body,key:secret,entities,readRecord,lookupProfile,clientRevision,projectTaskLifecycleAuthorization:projectTaskNomination});
     const response=await handleRequest(new Request('https://nextflowss.com/api/v1/native/authorized-data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),{createClient:()=>({auth:{me:async()=>scope.user},asServiceRole:{entities}})});
     const payload=await response.json();
     if(!response.ok)throw op.rejection()??fail(response.status,payload.code??'NATIVE_COMMAND_REJECTED');
     result={status:200,ok:true,payload:await op.confirm(payload)};
    }else if(write==='agenda'){
     const {entities,readRecord}=makeEntities({db,scope,companyId:body.empresaId,write:false,body,key:secret});
     const grant=body.commandId.startsWith('agenda-local:')?grantFor(scope,'agenda.internal.create'):null;
    const op=await prepareAgendaCommand({db,scope,body,key:secret,entities,readRecord,signed:!!grant,manualAgendaAuthorization:manualAgendaNomination??scoped(grant,'projectId',body.data.projeto_id)});
     const response=await handleRequest(new Request('https://nextflowss.com/api/v1/native/authorized-data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),{createClient:()=>({auth:{me:async()=>scope.user},asServiceRole:{entities},functions:op.functions})});
     const payload=await response.json();
     if(!response.ok)throw op.rejection()??fail(response.status,payload.code??'NATIVE_COMMAND_REJECTED');
     result={status:200,ok:true,payload:await op.confirm(payload)};
    }else if(write==='automation'){
     const {entities,readRecord}=makeEntities({db,scope,companyId:body.empresaId,write:false,body,key:secret});
     // Only already linked active profiles may be looked up by the recurrence
     // core for assignment; no directory/profile data returned to the client.
     if(automation.kind==='task_recurrence'){
      const source=await readRecord('Tarefa',automation.sourceId);
      const allowed=new Set([source?.responsavel_id,...(Array.isArray(source?.responsaveis_ids)?source.responsaveis_ids:[])].filter(validId));
      entities.UsuarioAcesso.get=async id=>{
       if(!allowed.has(id))return null;
       const {rows}=await db.query("SELECT i.id,i.email,m.role,p.payload AS profile FROM nextos_native.operational_profile p JOIN nextos_auth.identity i ON i.id=p.identity_id AND i.enabled JOIN nextos_auth.membership m ON m.identity_id=p.identity_id AND m.company_id=p.company_id AND m.enabled WHERE p.company_id=$1 AND p.profile_id=$2",[body.empresaId,id]);
       if(rows.length!==1)return null;
       const verified=validatedScope({...rows[0],company:scope.company,manualTaskReady:scope.manualTaskReady},body.empresaId);
       return verified?{...verified.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true}:null;
      };
     }
     const op=await prepareNativeAutomation({db,scope,intent:automation,key:secret,entities,readRecord});
     const response=await handleRequest(new Request('https://nextflowss.com/api/v1/native/authorized-data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(op.body)}),{createClient:()=>({auth:{me:async()=>scope.user},asServiceRole:{entities}})});
     const payload=await response.json();
     if(!response.ok)throw fail(op.reconciliationBlocked()?409:response.status,op.reconciliationBlocked()?'AUTOMATION_RECONCILIATION_REQUIRED':payload.code??'NATIVE_COMMAND_REJECTED');
     result={status:200,ok:true,payload:await op.confirm(payload)};
    }else result=write==='batch'?{status:200,ok:true,payload:await executeNativeFinanceBatch({db,scope,intent:batch,key:secret,
     executeLine:async line=>(await runCore(normalizeNativeSettlement(line),'finance')).payload})}:await runCore(body,write);
    const payload=result.payload;
    // No raw names, document values, session tokens or event payloads in the
    // privacy audit. A failed sink prevents data delivery/command confirmation.
    await record(!result.ok?{action:'access',outcome:'denied'}:{action:'access',outcome:'allowed',actorId:scope.user.id,companyId:body.empresaId});
    return Response.json(payload,{status:result.status});
   });
   if(write==='staff_display'&&staffDisplayCapability){
    // Finish the verified canonical permission read before a separate SQL
    // write; the typed function independently rechecks the same live scope.
    const scope=await executeScoped(withTransaction);
    if(!scope.staffDisplayActor)return scope;
    const {empresaId:companyId,profileId,expectedRevision,displayName}=body,actorId=scope.staffDisplayActor;
    const actorRef=createHmac('sha256',secret).update(JSON.stringify(['staff_display',companyId,actorId])).digest('hex');
    const revision=await staffDisplayCapability.append({sessionHash:hash(token),companyId,actorId,profileId,expectedRevision,displayName,actorRef});
    if(revision===-1)return reply(409,'NATIVE_DISPLAY_SCOPE_CHANGED');
    if(revision===0)return reply(409,'NATIVE_DISPLAY_STALE');
    if(revision!==expectedRevision+1)throw fail(503,'NATIVE_DISPLAY_AUDIT_UNCONFIRMED');
    return Response.json({profileId,displayName,displayNameRevision:revision});
   }
   if(write==='staff_display')return await executeScoped(withStaffDisplayTransaction);
   if(body.operation==='list_access_profiles'&&staffDisplayCapability)return await executeScoped(withTransaction,true);
   if(body.operation==='list_access_profiles'&&withStaffDisplayTransaction){
    try{return await executeScoped(withStaffDisplayTransaction,true);}catch{/* Revalidate permission using the original roster only. */}
   }
   return await executeScoped(withTransaction);
  }catch(e){
   if(write==='project_piece_metadata'&&['55P03','40P01','40001'].includes(e?.code))return reply(409,'CYCLE_GRAPH_BUSY_RETRY');
   if(write==='staff_display'&&e?.code==='40001')return reply(409,'NATIVE_DISPLAY_STALE');
   if(write==='crm_marker'&&e?.code==='40001')return reply(409,'CRM_MARKER_STALE');
   const status=[400,401,403,404,409,422].includes(e?.status)?e.status:503;
   if(status===403){try{await record({action:'access',outcome:'denied'});}catch{return reply(503,'NATIVE_SERVICE_UNAVAILABLE');}}
   return reply(status,status===503?'NATIVE_SERVICE_UNAVAILABLE':String(e?.code??'NATIVE_COMMAND_REJECTED').replace(/[^A-Z0-9_]/g,'').slice(0,80)||'NATIVE_COMMAND_REJECTED');
  }
 };
}
