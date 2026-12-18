// Bounded nominal release of manual pending project tasks; not a generic gate.
import {canAccessModule} from '../../base44/shared/nextos-access.ts';
import {cycleReleaseDatabase,cycleReleaseOrigin} from './native-cycle-release-policy.mjs';

export const projectTaskReleaseDatabase=cycleReleaseDatabase;
export const projectTaskReleaseOrigin=cycleReleaseOrigin;
const prefix='native_project_task:';
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const nominationKeys=['companyId','identityId','profileId','projectId','profileDigest'];
const activeProjectStates=new Set(['planejamento','agendado','em_andamento','aprovacao']);
const metadata=new Set(['titulo','prazo','prioridade','checklist','estimativa_horas','descricao']);
const createFields=new Set([...metadata,'projeto_id','cliente_id','ciclo_mensal_id','peca_conteudo_id',
 'template_tarefa_id','link_arquivo','ordem','produto','responsavel','responsavel_id','responsaveis_ids','status','tipo','dependencias','concluida']);
const blank=value=>value===undefined||value===null||value==='';
const empty=value=>value===undefined||Array.isArray(value)&&value.length===0;
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
export function validProjectTaskNomination(value){
 return value!==null&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype&&
  Object.keys(value).length===nominationKeys.length&&nominationKeys.every(key=>Object.hasOwn(value,key))&&
  [value.companyId,value.identityId,value.profileId,value.projectId].every(id)&&
  typeof value.profileDigest==='string'&&/^[a-f0-9]{64}$/.test(value.profileDigest);
}
export async function prepareNominatedProjectTask({db,scope,body,authorization,readRecord}){
 if(authorization===undefined)fail(503,'PROJECT_TASK_RELEASE_UNAVAILABLE');
 const company=body.empresaId,actor=scope.user.id,creating=body.action==='create',profile=scope.profile;
 if(!validProjectTaskNomination(authorization)||company!==authorization.companyId||scope.company.id!==company||
    actor!==authorization.identityId||profile.id!==authorization.profileId||
    !canAccessModule({...profile,empresa_plano:scope.company.plano},'tarefas'))fail(403,'FORBIDDEN');
 const {rows}=await db.query(`SELECT g.write_ready,encode(sha256(convert_to(p.payload::text,'UTF8')),'hex') AS digest
  FROM nextos_native.module_lifecycle_gate g JOIN nextos_native.operational_profile p USING(company_id)
  WHERE g.company_id=$1 AND g.resource='Tarefa' AND p.identity_id=$2 AND p.profile_id=$3`,
  [company,actor,profile.id]);
 if(rows.length!==1||rows[0].write_ready!==false||rows[0].digest!==authorization.profileDigest)
  fail(503,'PROJECT_TASK_RELEASE_UNAVAILABLE');
 if(!uuid(body.commandId)||!['create','update'].includes(body.action))fail(403,'PROJECT_TASK_OUT_OF_SCOPE');
 const project=await readRecord('Projeto',authorization.projectId,true);
 if(!project||project.arquivado!==false||!activeProjectStates.has(project.status)||!id(project.cliente_id))
  fail(409,'PROJECT_TASK_PROJECT_UNAVAILABLE');
 const client=await readRecord('Cliente',project.cliente_id);
 if(!client||client.id!==project.cliente_id||client.empresa_id!==company)
  fail(409,'PROJECT_TASK_PROJECT_UNAVAILABLE');
 if(Object.hasOwn(client,'arquivado')){
  if(client.arquivado!==false)fail(409,'PROJECT_TASK_PROJECT_UNAVAILABLE');
 }else{
  // Imported legacy clients can lack the property. Missing is not false:
  // require the independent reconciled listing to match the canonical tuple,
  // state and business fields. Never backfill or overwrite the source payload.
  const {rows:projections}=await db.query(`SELECT company_id,client_id,display_name,person_type,status,archived
    FROM nextos_read_model.client_summary WHERE company_id=$1 AND client_id=$2`,[company,client.id]);
  const summary=projections.length===1?projections[0]:null;
  if(!summary||summary.company_id!==company||summary.client_id!==client.id||summary.archived!==false||
     summary.display_name!==client.nome||summary.person_type!==client.tipo_pessoa||summary.status!==client.status)
   fail(409,'PROJECT_TASK_PROJECT_UNAVAILABLE');
 }
 const assigned=task=>task.responsavel_id===profile.id&&(task.responsaveis_ids===undefined||
  Array.isArray(task.responsaveis_ids)&&task.responsaveis_ids.length===1&&task.responsaveis_ids[0]===profile.id);
 const bound=task=>task.projeto_id===project.id&&task.cliente_id===project.cliente_id&&assigned(task)&&
  blank(task.ciclo_mensal_id)&&blank(task.peca_conteudo_id)&&blank(task.template_tarefa_id)&&
  blank(task.cascade_batch_id)&&blank(task.link_arquivo)&&empty(task.dependencias)&&
  task.tipo==='outro'&&task.status==='pendente';
 const assertPersisted=task=>{
  if(!bound(task)||task.arquivado!==false||task.concluida!==false||task.created_by!==actor||task.status_manual_ativo===true||
     !blank(task.data_inicio)||!blank(task.data_conclusao))
   fail(409,'PROJECT_TASK_OUT_OF_SCOPE');
 };
 const current=creating?null:await readRecord('Tarefa',body.id,true);
 if(creating){
  if(!Object.keys(body.data).every(key=>createFields.has(key))||!bound(body.data)||
     body.data.concluida===true||(body.data.ordem??0)!==0||!blank(body.data.produto)||
     (body.data.responsavel!==undefined&&body.data.responsavel!==''&&body.data.responsavel!==profile.nome))
   fail(403,'PROJECT_TASK_OUT_OF_SCOPE');
 }else{
  if(!current)fail(404,'RECORD_NOT_FOUND');
  assertPersisted(current);
  if(!Object.keys(body.data).every(key=>metadata.has(key)))fail(403,'PROJECT_TASK_OUT_OF_SCOPE');
  const receipt=await db.query(`SELECT 1 FROM nextos_native.module_lifecycle_command
    WHERE company_id=$1 AND resource='Tarefa' AND record_id=$2 AND actor_id=$3 AND action='create'
      AND left(command_id,length($4::text))=$4 LIMIT 2`,[company,body.id,actor,prefix]);
  if(receipt.rows.length!==1)fail(409,'PROJECT_TASK_OUT_OF_SCOPE');
 }
 return {receiptId:prefix+body.commandId,assertPersisted,current};
}
