// Offline exact canonical bootstrap. No login creation, provider calls,
// destructive merge, activation or handling of raw credentials.
import {canonicalClientSnapshot} from './native-crm-bootstrap.mjs';
import {projectSnapshot} from './staff-projects-bootstrap.mjs';
import {projectDeliverySource} from './staff-deliveries.mjs';
import {PLAN_MAX_MODULES} from '../../base44/shared/nextos-access.ts';
export const operationalEntities=Object.freeze(['Catalogo','Projeto','CicloMensal','Tarefa','PecaConteudo','Agenda','Contrato','Financeiro','ApontamentoHora','Patrimonio','SimulacaoDivisao','RoteiroGeracao','RoteiroControle']);
export const bootstrapEntities=Object.freeze(['Empresa','Cliente',...operationalEntities]);
const id=/^[A-Za-z0-9_-]{1,120}$/;
const validId=v=>typeof v==='string'&&id.test(v);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const fail=code=>{throw Error(code);};
const referenceFields={
 Contrato:{cliente_id:['Cliente',true],produto_catalogo_id:['Catalogo']},
 Projeto:{cliente_id:['Cliente',true],contrato_id:['Contrato'],produto_catalogo_id:['Catalogo']},
 CicloMensal:{cliente_id:['Cliente',true],contrato_id:['Contrato'],produto_id:['Catalogo']},
 Tarefa:{cliente_id:['Cliente'],ciclo_mensal_id:['CicloMensal'],projeto_id:['Projeto'],peca_conteudo_id:['PecaConteudo']},
 PecaConteudo:{cliente_id:['Cliente'],ciclo_mensal_id:['CicloMensal'],projeto_id:['Projeto']},
 Agenda:{cliente_id:['Cliente'],ciclo_mensal_id:['CicloMensal'],projeto_id:['Projeto'],tarefa_id:['Tarefa'],peca_conteudo_id:['PecaConteudo']},
 Financeiro:{cliente_id:['Cliente'],contrato_id:['Contrato'],projeto_id:['Projeto'],ciclo_mensal_id:['CicloMensal'],financeiro_origem_id:['Financeiro'],baixa_estorno_de_id:['Financeiro']},
 ApontamentoHora:{tarefa_id:['Tarefa',true],projeto_id:['Projeto'],ciclo_mensal_id:['CicloMensal'],cliente_id:['Cliente']},
 SimulacaoDivisao:{produto_catalogo_id:['Catalogo'],cliente_id:['Cliente'],contrato_id:['Contrato'],ciclo_mensal_id:['CicloMensal'],projeto_id:['Projeto']},
 RoteiroGeracao:{cliente_id:['Cliente'],ciclo_mensal_id:['CicloMensal'],peca_conteudo_id:['PecaConteudo']},
 RoteiroControle:{ciclo_mensal_id:['CicloMensal',true],cliente_id:['Cliente',true]},
};
function jsonValue(value,depth=0){
 if(depth>80)fail('invalid_snapshot_json');
 if(value===null||typeof value==='boolean'||typeof value==='string'||typeof value==='number'&&Number.isFinite(value))return;
 if(Array.isArray(value)){for(const child of value)jsonValue(child,depth+1);return;}
 if(plain(value)){for(const child of Object.values(value))jsonValue(child,depth+1);return;}
 fail('invalid_snapshot_json');
}
export function planOperationalBootstrap({source,expectedCounts}){
 if(!plain(source)||!plain(expectedCounts))fail('snapshot_manifest_missing');
 const maps={},issues={},counts={};
 const issue=(entity,code)=>{issues[entity]??={};issues[entity][code]=(issues[entity][code]??0)+1;};
 let total=0;
 for(const entity of bootstrapEntities){
  const rows=source[entity],n=expectedCounts[entity],index=new Map();
  maps[entity]=index;
  counts[entity]=Array.isArray(rows)?rows.length:null;
  if(!Array.isArray(rows)||!Number.isSafeInteger(n)||n<0||rows.length!==n){issue(entity,'count_mismatch');continue;}
  total+=n;if(total>100000)fail('snapshot_size_limit');
  for(const row of rows){
   if(!plain(row)||!validId(row.id)){issue(entity,'invalid_identity');continue;}
   if(index.has(row.id)){issue(entity,'duplicate_id');continue;}
   try{jsonValue(row);}catch{issue(entity,'invalid_json');continue;}
   index.set(row.id,row);
  }
 }
 if(!maps.Empresa.size)issue('Empresa','company_missing');
 for(const row of maps.Empresa.values()){
  if(!['ativa','suspensa','cancelada'].includes(row.status)||typeof row.arquivado!=='boolean'||!Object.hasOwn(PLAN_MAX_MODULES,row.plano))
   issue('Empresa','company_policy_ambiguous');
 }
 for(const entity of bootstrapEntities.filter(x=>x!=='Empresa')){
  for(const row of maps[entity].values()){
   if(!validId(row.empresa_id)||!maps.Empresa.has(row.empresa_id)){issue(entity,'unresolved_company');continue;}
   // Cliente and Catalogo legacy listings hide only explicit true.
   // An absent flag stays absent; invalid explicit values still block import.
   const missingLegacyFlag=(entity==='Cliente'||entity==='Catalogo')&&!Object.hasOwn(row,'arquivado');
   if(entity!=='RoteiroGeracao'&&!missingLegacyFlag&&typeof row.arquivado!=='boolean')issue(entity,'archive_flag_ambiguous');
   for(const [field,[target,required]] of Object.entries(referenceFields[entity]??{})){
    const value=row[field];
    if(value===null||value===undefined||value===''){if(required)issue(entity,'missing_reference');continue;}
    const ref=validId(value)?maps[target].get(value):null;
    if(!ref)issue(entity,'unresolved_reference');
    else if(ref.empresa_id!==row.empresa_id)issue(entity,'cross_company_reference');
   }
   if(['Tarefa','PecaConteudo','Agenda'].includes(entity)&&row.ciclo_mensal_id&&row.projeto_id)issue(entity,'ambiguous_parent');
   if(entity==='Tarefa'&&Array.isArray(row.dependencias))for(const dependency of row.dependencias){
    const ref=maps.Tarefa.get(dependency);
    if(!ref)issue(entity,'unresolved_dependency');
    else if(ref.empresa_id!==row.empresa_id)issue(entity,'cross_company_dependency');
   }
   if(entity==='Financeiro'&&['parcial','total','estorno'].includes(row.baixa_tipo)&&!row.financeiro_origem_id)issue(entity,'missing_settlement_source');
   if(entity==='Financeiro'&&row.baixa_tipo==='estorno'&&!row.baixa_estorno_de_id)issue(entity,'missing_reversal_source');
  }
 }
 let clients=[],projects=[],deliveries=[];
 const companies=[...maps.Empresa.values()];
 try{clients=canonicalClientSnapshot({companies,clients:[...maps.Cliente.values()],expectedClientCount:expectedCounts.Cliente});}
 catch{issue('Cliente','canonical_projection_invalid');}
 try{projects=projectSnapshot({companies,projects:[...maps.Projeto.values()],expectedProjectCount:expectedCounts.Projeto});}
 catch{issue('Projeto','project_projection_invalid');}
 const knownProjects=new Set(projects.map(p=>p.company_id+'/'+p.project_id));
 let cycleOnly=0,standalone=0;
 for(const row of maps.PecaConteudo.values()){
  if(!row.projeto_id){if(row.ciclo_mensal_id)cycleOnly++;else standalone++;continue;}
  const projected=projectDeliverySource(row,{knownProjects});
  if(!projected.value){issue('PecaConteudo','project_delivery_projection_invalid');continue;}
  const p=projected.value;
  deliveries.push({company_id:p.companyId,project_id:p.projectId,delivery_id:p.id,title:p.title,due_on:p.dueOn,status:p.status,archived:p.archived});
 }
 const issueCount=Object.values(issues).reduce((n,c)=>n+Object.values(c).reduce((a,b)=>a+b,0),0);
 const report={outcome:issueCount?'blocked':'ready_for_isolated_import',counts,issueCount,issues,projections:{clients:clients.length,projects:projects.length,projectDeliveries:deliveries.length,cycleDeliveries:cycleOnly,standaloneDeliveries:standalone}};
 if(issueCount)return {report};
 return {report,companies:companies.map(row=>({company_id:row.id,payload:row})),clients,projects,deliveries,records:operationalEntities.flatMap(resource=>[...maps[resource].values()].map(row=>({company_id:row.empresa_id,resource,record_id:row.id,payload:row})))};
}
const tablePlans=[
 ['nextos_native.operational_company','companies','company_id text,payload jsonb',['company_id','payload']],
 ['nextos_native.client','clients','company_id text,client_id text,payload jsonb',['company_id','client_id','payload']],
 ['nextos_read_model.client_summary','clients','company_id text,client_id text,display_name text,person_type text,status text,archived boolean',['company_id','client_id','display_name','person_type','status','archived']],
 ['nextos_native.operational_record','records','company_id text,resource text,record_id text,payload jsonb',['company_id','resource','record_id','payload']],
 ['nextos_read_model.project','projects','company_id text,project_id text,title text,status text,archived boolean',['company_id','project_id','title','status','archived']],
 ['nextos_read_model.staff_delivery_item','deliveries','company_id text,project_id text,delivery_id text,title text,due_on date,status text,archived boolean',['company_id','project_id','delivery_id','title','due_on','status','archived']]
];
const gates=[
 ['nextos_native.crm_gate','write_ready'],
 ['nextos_native.operational_finance_gate','settlement_ready'],
 ['nextos_native.operational_automation_gate','contract_schedule_ready','recurrence_ready'],
 ['nextos_native.daily_maintenance_gate','enabled','evidence_ready'],
];
// Operator preflight only: exact source vs destination JSON and projections for
// one independently selected tenant. Never imports data or advances any gate.
// Use a dedicated, idle connection with SELECT only on the reviewed tables.
export async function compareNativeOperationalSnapshot({db,source,expectedCounts,companyId}){
 if(!validId(companyId))return {outcome:'blocked',issue:'invalid_company_scope'};
 const plan=planOperationalBootstrap({source,expectedCounts});
 if(plan.report.outcome==='blocked')return {outcome:'blocked',issue:'source_snapshot_invalid',issueCount:plan.report.issueCount};
 if(!plan.companies.some(row=>row.company_id===companyId))
  return {outcome:'blocked',issue:'company_not_in_source_snapshot'};
 const checks={};
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await db.query("SET LOCAL statement_timeout = '10s'");
  for(const [table,key,types,columns] of tablePlans){
   const expected=plan[key].filter(row=>row.company_id===companyId);
   const cols=columns.join(',');
   const sql='WITH source AS (SELECT '+cols+' FROM jsonb_to_recordset($1::jsonb) AS x('+types+')), '
    +'target AS (SELECT '+cols+' FROM '+table+' WHERE company_id=$2), '
    +'missing AS (SELECT * FROM source EXCEPT ALL SELECT * FROM target), '
    +'extra AS (SELECT * FROM target EXCEPT ALL SELECT * FROM source) '
    +'SELECT (SELECT count(*)::int FROM target) AS observed, '
    +'(SELECT count(*)::int FROM missing) AS missing, (SELECT count(*)::int FROM extra) AS extra';
   const result=(await db.query(sql,[JSON.stringify(expected),companyId])).rows[0];
   if(!result||!['observed','missing','extra'].every(k=>Number.isSafeInteger(result[k])&&result[k]>=0))
    throw Error('invalid_comparison_result');
   checks[table]={expected:expected.length,...result};
  }
  const gate=(await db.query('SELECT read_ready FROM nextos_native.operational_company WHERE company_id=$1',[companyId])).rows[0];
  await db.query('COMMIT');
  const matches=Object.values(checks).every(x=>x.expected===x.observed&&x.missing===0&&x.extra===0);
  return {outcome:matches?'canonical_snapshot_matches':'blocked',
   ...(matches?{}:{issue:'canonical_snapshot_mismatch'}),
   readReady:gate?.read_ready===true,checks};
 }catch{
  await db.query('ROLLBACK').catch(()=>{});
  return {outcome:'blocked',issue:'canonical_comparison_unavailable'};
 }
}
export async function bootstrapNativeOperational({db,source,expectedCounts}){
 const plan=planOperationalBootstrap({source,expectedCounts});
 if(plan.report.outcome==='blocked')return plan.report;
 // Caller must provide a single isolated owner connection, never a pool.
 await db.query('BEGIN');
 try{
  await db.query("SET LOCAL lock_timeout = '5s'");
  await db.query('LOCK TABLE '+[...tablePlans.map(x=>x[0]),...gates.map(x=>x[0])].join(',')+' IN SHARE ROW EXCLUSIVE MODE');
  const active=await db.query('SELECT count(*)::int AS n FROM nextos_native.operational_company WHERE read_ready OR manual_task_ready');
  if(active.rows[0].n!==0)fail('target_already_active');
  for(const [table,...flags] of gates){
   const enabled=await db.query('SELECT count(*)::int AS n FROM '+table+' WHERE '+flags.join(' OR '));
   if(enabled.rows[0].n!==0)fail('target_already_active');
  }
  // Never rewrite a used canonical table, even if values coincidentally match.
  for(const table of ['nextos_native.client','nextos_native.operational_record']){
   if((await db.query('SELECT count(*)::int AS n FROM '+table+' WHERE revision<>1')).rows[0].n!==0)fail('target_already_used');
  }
  const inserted={};
  for(const [table,key,types,columns] of tablePlans){
   const data=JSON.stringify(plan[key]),cols=columns.join(','),sourceSql='SELECT '+cols+' FROM jsonb_to_recordset($1::jsonb) AS x('+types+')';
   const count=(await db.query('SELECT count(*)::int AS n FROM '+table)).rows[0].n;
   inserted[table]=0;
   if(count===0&&plan[key].length){
    const r=await db.query('INSERT INTO '+table+'('+cols+') '+sourceSql,[data]);
    if(r.rowCount!==plan[key].length)fail('target_snapshot_conflict');
    inserted[table]=r.rowCount;
   }
   const checked=await db.query('WITH source AS ('+sourceSql+'), diff AS ((SELECT '+cols+' FROM source EXCEPT ALL SELECT '+cols+' FROM '+table+') UNION ALL (SELECT '+cols+' FROM '+table+' EXCEPT ALL SELECT '+cols+' FROM source)) SELECT NOT EXISTS(SELECT 1 FROM diff) AS matched',[data]);
   if(checked.rows[0]?.matched!==true)fail('target_snapshot_conflict');
  }
  // No activation or authorization/grant import. All new gates are false.
  for(const [table,...flags] of gates){
   await db.query('INSERT INTO '+table+'(company_id,'+flags.join(',')+') SELECT company_id,'+flags.map(()=> 'false').join(',')+' FROM nextos_native.operational_company ON CONFLICT(company_id) DO NOTHING');
  }
  await db.query('COMMIT');
  return {...plan.report,outcome:'matched_isolated_canonical_snapshot',inserted};
 }catch(error){
  await db.query('ROLLBACK').catch(()=>{});
  if(['target_snapshot_conflict','target_already_active','target_already_used'].includes(error?.message))return {...plan.report,outcome:'blocked',targetIssue:error.message};
  // No raw driver error, row content, DSN or identifiers in the report.
  return {...plan.report,outcome:'blocked',targetIssue:'canonical_bootstrap_failed'};
 }
}
