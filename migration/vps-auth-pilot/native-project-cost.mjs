// Narrow adapter for the original ensureProjectInternalCostExpense callback.
import {randomUUID} from 'node:crypto';
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
function cents(value){
 if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>1e9)fail(409,'PROJECT_COST_RECONCILIATION_REQUIRED');
 const n=Math.round(value*100);
 if(Math.abs(value*100-n)>0.00002)fail(409,'PROJECT_COST_RECONCILIATION_REQUIRED');
 return n;
}
const same=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
export function createProjectCostAdapter({db,company,actor,action,entities}){
 let project=null,closing=false,amount=0,lookedUp=false,movement=null;
 const oldFilter=entities.Financeiro.filter.bind(entities.Financeiro);
 const key=()=> 'custo-interno:projeto:'+project.id;
 const expected=()=>({
  empresa_id:company,tipo_movimento:'saida',natureza:'saida_avulsa',
  origem_lancamento:project.tipo_projeto==='servico_avulso'?'servico_avulso':'projeto',
  projeto_id:project.id,cliente_id:project.cliente_id??'',contrato_id:project.contrato_id??'',
  categoria:'Custo interno',dre_classificacao:'custo_direto',status_pagamento:'pago',
  tipo_agendamento:'unica',chave_idempotencia:key()
 });
 const verify=row=>{
  if(!row||row.arquivado===true||row.arquivado!==undefined&&row.arquivado!==false||
   Object.entries(expected()).some(([k,v])=>!same(row[k],v))||
   cents(row.total_previsto)!==amount||cents(row.valor_mensal)!==amount)fail(409,'PROJECT_COST_RECONCILIATION_REQUIRED');
 };
 const readMovements=()=>db.query("SELECT record_id,payload FROM nextos_native.operational_record WHERE company_id=$1 AND resource='Financeiro' AND payload->>'chave_idempotencia'=$2 LIMIT 2 FOR UPDATE",[company,key()]);
 const adapter={
  async prepare(row,old){
   if(action!=='update')return;
   if(old.status==='concluido'&&(row.status!=='concluido'||['custo_interno','cliente_id','contrato_id','tipo_projeto'].some(k=>!same(row[k],old[k]))))fail(409,'PROJECT_COMPLETED_TERMS_LOCKED');
   if(row.status!=='concluido')return;
   const {rows}=await db.query('SELECT write_ready FROM nextos_native.project_completion_gate WHERE company_id=$1',[company]);
   if(rows.length!==1||rows[0].write_ready!==true)fail(409,'PROJECT_FINANCIAL_WORKFLOW_REQUIRED');
   amount=cents(row.custo_interno??0);project=row;closing=old.status!=='concluido';
   // The original helper skips Financeiro for zero cost. Do not let that
   // turn a keyed legacy movement into a contradictory zero-cost receipt.
   if(amount===0&&(await readMovements()).rows.length)fail(409,'PROJECT_COST_RECONCILIATION_REQUIRED');
  },
  async confirm(commandId){
   if(!project)return;
   if(amount>0&&(!lookedUp||!movement))fail(503,'PROJECT_COST_UNCONFIRMED');
   if(!closing)return;
   const result=await db.query('INSERT INTO nextos_native.project_completion_receipt(company_id,project_id,command_id,movement_id,cost_cents) VALUES($1,$2,$3,$4,$5)',[company,project.id,commandId,movement?.id??null,amount]);
   if(result.rowCount!==1)fail(503,'PROJECT_COST_UNCONFIRMED');
  }
 };
 entities.Financeiro.filter=async(query,sort,limit)=>{
  if(!project||query?.chave_idempotencia!==key())return oldFilter(query,sort,limit);
  if(amount<=0||lookedUp||query.empresa_id!==company||Object.keys(query).length!==2)fail(403,'PROJECT_COST_SCOPE');
  lookedUp=true;
  const {rows}=await readMovements();
  if(rows.length>1)fail(409,'PROJECT_COST_RECONCILIATION_REQUIRED');
  if(!rows.length){
   // Never silently manufacture a missing expense for a historic completed project.
   if(!closing)fail(409,'PROJECT_COST_RECONCILIATION_REQUIRED');
   return [];
  }
  if(rows[0].payload.id!==rows[0].record_id)fail(409,'PROJECT_COST_RECONCILIATION_REQUIRED');
  verify(rows[0].payload);movement=rows[0].payload;return [movement];
 };
 entities.Financeiro.create=async patch=>{
  if(!project||!closing||!lookedUp||movement||amount<=0||!patch||typeof patch!=='object')fail(403,'PROJECT_COST_SCOPE');
  const fields=['empresa_id','registro_financeiro','tipo_movimento','natureza','origem_lancamento','projeto_id','cliente_id','contrato_id','categoria','favorecido','descricao','data_pagamento','data_vencimento','dias_para_vencer','dre_classificacao','saude_financeira','status_pagamento','total_previsto','valor_mensal','tipo_agendamento','chave_idempotencia','observacoes'];
  if(Object.keys(patch).length!==fields.length||Object.keys(patch).some(k=>!fields.includes(k)))fail(403,'PROJECT_COST_SCOPE');
  verify(patch);
  if(typeof patch.data_pagamento!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(patch.data_pagamento)||patch.data_vencimento!==patch.data_pagamento||
   patch.dias_para_vencer!==0||patch.saude_financeira!=='em_dia'||typeof patch.registro_financeiro!=='string'||patch.registro_financeiro!=='Custo interno | '+project.nome_projeto)fail(403,'PROJECT_COST_SCOPE');
  const id=randomUUID(),now=new Date().toISOString(),row={...patch,id,created_by:actor,created_date:now,updated_date:now,arquivado:false};
  const result=await db.query("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,'Financeiro',$2,$3::jsonb) RETURNING payload",[company,id,JSON.stringify(row)]);
  if(result.rowCount!==1)fail(503,'PROJECT_COST_UNCONFIRMED');
  movement=result.rows[0].payload;return movement;
 };
 return adapter;
}
