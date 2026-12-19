// Narrow checklist-only mutation for an already-created three-stage task.
// Must be called inside the authenticated native service transaction.
import {createHash} from 'node:crypto';
const fail=(status,code)=>Object.assign(new Error(code),{status,code});
export async function updateNativeStageCheck({db,scope,body,enabled=false}){
 if(!enabled||scope?.company?.three_stage_cycle_enabled!==true)throw fail(503,'THREE_STAGE_DISABLED');
 if(!body||body.operation!=='update_three_stage_check'||!/^[-\w]{1,120}$/.test(body.taskId||'')||
 !/^[-\w:]{1,120}$/.test(body.itemId||'')||typeof body.done!=='boolean'||
 typeof body.expectedRevision!=='number'||!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0||
 Object.keys(body).some(k=>!['operation','empresaId','taskId','itemId','done','expectedRevision'].includes(k)))throw fail(400,'INVALID_CHECKLIST_INTENT');
 if(scope.company.id!==body.empresaId||scope.profile.papel!=='admin')throw fail(403,'FORBIDDEN');
 const companyId=scope.company.id;
 const {rows}=await db.query(`SELECT payload,revision FROM nextos_native.operational_record
 WHERE company_id=$1 AND resource='Tarefa' AND record_id=$2 FOR UPDATE`,[companyId,body.taskId]);
 if(rows.length!==1)throw fail(404,'TASK_NOT_FOUND');
 const old=rows[0].payload;
 if(old.empresa_id!==companyId||old.arquivado===true||!String(old.template_key||'').startsWith('nextos-three-stage-v1:'))throw fail(403,'TASK_SCOPE_MISMATCH');
 if(Number(rows[0].revision)!==body.expectedRevision)throw fail(409,'CHECKLIST_STALE');
 let checklist;try{checklist=JSON.parse(old.checklist)}catch{throw fail(409,'CHECKLIST_INVALID')}
 if(checklist?.schema!=='nextos-stage-checklist-v1'||!Array.isArray(checklist.items))throw fail(409,'CHECKLIST_INVALID');
 const item=checklist.items.find(i=>i.id===body.itemId);
 if(!item)throw fail(404,'CHECK_NOT_FOUND');
 item.done=body.done;item.completed_at=body.done?new Date().toISOString():null;
 const updated={...old,checklist:JSON.stringify(checklist),updated_date:new Date().toISOString()};
 const saved=await db.query(`UPDATE nextos_native.operational_record SET payload=$3::jsonb,revision=revision+1
 WHERE company_id=$1 AND resource='Tarefa' AND record_id=$2 AND revision=$4 RETURNING payload,revision`,
 [companyId,body.taskId,JSON.stringify(updated),body.expectedRevision]);
 if(saved.rowCount!==1)throw fail(409,'CHECKLIST_STALE');
 // The caller's transaction must commit audit together with the task.
 const digest=createHash('sha256').update(JSON.stringify([companyId,body.taskId,body.itemId,body.done,body.expectedRevision])).digest('hex');
 return {task:saved.rows[0].payload,revision:Number(saved.rows[0].revision),audit:{action:'checklist_item_updated',actorId:scope.user.id,companyId,taskId:body.taskId,itemId:body.itemId,digest}};
}
