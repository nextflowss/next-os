import {canPerform} from '../../base44/shared/nextos-access.ts';
import {calculateCycle,legacyCycleHealth} from '../../base44/shared/production-cycle-calculation.ts';

const validId=v=>typeof v==='string'&&/^[A-Za-z\d_-]{1,120}$/.test(v);
const plain=v=>v!==null&&typeof v==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
const noLink=v=>v===undefined||v===null||v==='';
const cycleStatuses=new Set(['planejamento','em_andamento','revisao','aprovacao','concluido','atrasado','cancelado']);
const cycleHealth=new Set(['otimo','bom','atencao','critico']);
const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const checkRecord=(row,company,id)=>plain(row)&&row.id===id&&row.empresa_id===company&&typeof row.arquivado==='boolean';
// Fetch exactly one canonical cycle and its entire (bounded) graph in a *single*
// PostgreSQL statement snapshot. Do not truncate or use the projected list UI.
export const cycleProgressSnapshotSql=`WITH cycle AS MATERIALIZED (
 SELECT r.payload,r.revision
 FROM nextos_native.operational_record r
 JOIN nextos_native.operational_company c
   ON c.company_id=r.company_id AND c.read_ready
 JOIN nextos_native.cycle_progress_preview_gate gate
   ON gate.company_id=r.company_id AND gate.preview_ready
 WHERE r.company_id=$1 AND r.resource='CicloMensal' AND r.record_id=$2
), child AS (
 SELECT x.resource,item.record_id,item.payload
 FROM (VALUES ('Tarefa'),('PecaConteudo'),('Agenda')) AS x(resource)
 CROSS JOIN LATERAL (
  SELECT y.record_id,y.payload
  FROM nextos_native.operational_record y
  WHERE EXISTS (SELECT 1 FROM cycle)
   AND y.company_id=$1 AND y.resource=x.resource
   AND y.payload->>'ciclo_mensal_id'=$2
  ORDER BY y.record_id LIMIT 500
 ) item
)
SELECT
 EXISTS(SELECT 1 FROM nextos_native.cycle_progress_preview_gate WHERE company_id=$1 AND preview_ready) AS enabled,
 (SELECT payload FROM cycle) AS cycle,
 (SELECT revision::text FROM cycle) AS revision,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('resource',resource,'record_id',record_id,'payload',payload)) FROM child),'[]'::jsonb) AS children`;

export function normalizeCycleProgressPreview(body){
 if(!plain(body)||body.operation!=='preview_cycle_progress'||!validId(body.empresaId)||!validId(body.id)||
  Object.keys(body).some(k=>!['operation','empresaId','id'].includes(k)))
  fail(400,'INVALID_CYCLE_PREVIEW_REQUEST');
 return body;
}
export async function runCycleProgressPreview({db,scope,body,clock=()=>new Date()}){
 const profile={...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true};
 // Update permission on both resources matches the legacy function boundary;
 // Produção is further limited to the responsible IDs, never e-mail inference.
 if(!canPerform(profile,'update','Tarefa')||!canPerform(profile,'update','CicloMensal'))fail(403,'FORBIDDEN');
 const {rows}=await db.query(cycleProgressSnapshotSql,[body.empresaId,body.id]);
 if(rows.length!==1)fail(503,'CYCLE_SNAPSHOT_UNCONFIRMED');
 const {enabled,cycle,revision,children}=rows[0];
 if(enabled!==true)fail(503,'CYCLE_PREVIEW_NOT_READY');
 if(!cycle)fail(404,'RECORD_NOT_FOUND');
 if(!checkRecord(cycle,body.empresaId,body.id)||cycle.arquivado!==false||!validId(cycle.cliente_id)||
  !Array.isArray(children)||typeof revision!=='string'||!/^[1-9][0-9]{0,18}$/.test(revision))
  fail(409,'CYCLE_GRAPH_REVIEW_REQUIRED');
 const owners=[cycle.responsavel_id,...(Array.isArray(cycle.responsaveis_ids)?cycle.responsaveis_ids:[])];
 if(profile.papel==='producao'&&!owners.includes(profile.id))fail(403,'RESPONSIBILITY_SCOPE_FORBIDDEN');
 const grouped={Tarefa:[],PecaConteudo:[],Agenda:[]};
 for(const entry of children){
  if(!plain(entry)||!Object.hasOwn(grouped,entry.resource)||!validId(entry.record_id)||
   !checkRecord(entry.payload,body.empresaId,entry.record_id)||entry.payload.ciclo_mensal_id!==body.id||
   !noLink(entry.payload.projeto_id)||(!noLink(entry.payload.cliente_id)&&entry.payload.cliente_id!==cycle.cliente_id))
   fail(409,'CYCLE_GRAPH_REVIEW_REQUIRED');
  const collection=grouped[entry.resource];
  collection.push(entry.payload);
  if(collection.length>=500)fail(409,'PRODUCTION_SCOPE_LIMIT');
 }
 const pieces=new Map(grouped.PecaConteudo.map(p=>[p.id,p]));
 for(const item of [...grouped.Tarefa,...grouped.Agenda]){
  if(!noLink(item.peca_conteudo_id)&&(!validId(item.peca_conteudo_id)||!pieces.has(item.peca_conteudo_id)))
   fail(409,'CYCLE_GRAPH_REVIEW_REQUIRED');
  if(!noLink(item.peca_conteudo_id)&&item.cliente_id&&pieces.get(item.peca_conteudo_id)?.cliente_id&&
    item.cliente_id!==pieces.get(item.peca_conteudo_id).cliente_id)fail(409,'CYCLE_GRAPH_REVIEW_REQUIRED');
 }
 const next=calculateCycle(cycle,grouped.Tarefa,grouped.PecaConteudo,grouped.Agenda,clock());
 return {cycleId:body.id,revision,previewOnly:true,
  persisted:{status:cycleStatuses.has(cycle.status_do_ciclo)?cycle.status_do_ciclo:null,statusOverride:cycle.status_override_ativo===true,
   percentual:count(cycle.percentual_do_ciclo)<=100?count(cycle.percentual_do_ciclo):null,
   totalTasks:count(cycle.total_tarefas),completedTasks:count(cycle.tarefas_concluidas),
   health:cycleHealth.has(cycle.saude_do_ciclo)?cycle.saude_do_ciclo:null},
  calculated:{automaticStatus:next.status,percentual:next.percentual,totalTasks:next.totalTasks,completedTasks:next.completedTasks,
   totalPieces:next.totalPieces,completedPieces:next.completedPieces,health:legacyCycleHealth(next.health),blocked:next.blocked,
   overdue:next.overdue,reason:next.reason}};
}
