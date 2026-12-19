// Issue #41: disabled-by-default native transaction path. No browser-supplied tenant is trusted.
import {randomUUID} from 'node:crypto';
import {STAGES,stageChecklist} from './issue41/three-stage-cycle.mjs';
const fail=(status,code)=>Object.assign(new Error(code),{status,code});
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
export function validateThreeStageIntent(body){
 if(body?.operation!=='initialize_three_stage_cycle'||!id(body.cycleId)||!id(body.empresaId)||
 Object.keys(body).some(k=>!['operation','empresaId','cycleId'].includes(k)))throw fail(400,'INVALID_THREE_STAGE_INTENT');
 return body;
}
export async function initializeNativeThreeStageCycle({db,scope,body,enabled=false}){
 validateThreeStageIntent(body);
 if(!enabled)throw fail(503,'THREE_STAGE_DISABLED');
 if(scope?.company?.id!==body.empresaId)throw fail(403,'FORBIDDEN');
 if(scope.company.three_stage_cycle_enabled!==true)throw fail(503,'COMPANY_THREE_STAGE_DISABLED');
 const profile={...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true};
 // Fail closed: only the verified admin may initialize until role-specific permissions are reviewed.
 if(profile.papel!=='admin')throw fail(403,'FORBIDDEN');
 await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[scope.company.id+':'+body.cycleId+':three-stage']);
 const {rows:cycles}=await db.query(`SELECT payload FROM nextos_native.operational_record
 WHERE company_id=$1 AND resource='CicloMensal' AND record_id=$2 FOR UPDATE`,[scope.company.id,body.cycleId]);
 if(cycles.length!==1)throw fail(404,'CYCLE_NOT_FOUND');
 const cycle=cycles[0].payload;
 if(cycle?.empresa_id!==scope.company.id||cycle?.id!==body.cycleId||cycle?.arquivado===true)throw fail(403,'CYCLE_SCOPE_MISMATCH');
 // Explicit classification only: never guess from the client, product title or browser.
 if(cycle?.tipo_producao!=='audiovisual'||cycle?.modelo_tarefas!=='tres_etapas_v1')throw fail(409,'CYCLE_NOT_OPTED_IN');
 const {rows:existing}=await db.query(`SELECT payload FROM nextos_native.operational_record
 WHERE company_id=$1 AND resource='Tarefa' AND payload->>'ciclo_mensal_id'=$2 FOR UPDATE`,[scope.company.id,body.cycleId]);
 if(existing.length){
  const tasks=existing.map(r=>r.payload);
  const keys=new Set(tasks.map(t=>t.template_key));
  const repeated=tasks.length===3&&STAGES.every(s=>keys.has('nextos-three-stage-v1:'+s.key));
  return {created:0,tasks,legacy:!repeated,repeated};
 }
 const tasks=[];
 for(let i=0;i<STAGES.length;i++){
  const stage=STAGES[i],taskId=randomUUID();
  const responsible=cycle.responsavel_id;
  if(!id(responsible))throw fail(409,'RESPONSIBLE_REQUIRED');
  const task={id:taskId,empresa_id:scope.company.id,ciclo_mensal_id:cycle.id,cliente_id:cycle.cliente_id,
   contrato_id:cycle.contrato_id||'',template_key:'nextos-three-stage-v1:'+stage.key,titulo:stage.title,
   tipo:stage.key,ordem:i+1,status:'pendente',concluida:false,arquivado:false,
   prazo:cycle.prazo_do_mes||'',prioridade:i===2?'alta':'normal',responsavel_id:responsible,
   responsaveis_ids:[responsible],checklist:stageChecklist(stage),
   dependencias:i?[tasks[i-1].id]:[],created_date:new Date().toISOString()};
  const inserted=await db.query(`INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload)
 VALUES($1,'Tarefa',$2,$3::jsonb) RETURNING payload`,[scope.company.id,taskId,JSON.stringify(task)]);
  if(inserted.rowCount!==1)throw fail(503,'TASK_WRITE_UNCONFIRMED');
  tasks.push(inserted.rows[0].payload);
 }
 return {created:3,tasks,legacy:false,repeated:false};
}
