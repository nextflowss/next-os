// Offline comparison of authoritative JSON exports and an independently read
// restore. Do not call with generated or incomplete collections as evidence of
// completeness. Returns counts only: no client IDs, names, hashes or amounts.
const id=/^[A-Za-z0-9_-]{1,120}$/;
export const requiredMigrationEntities=Object.freeze(['Empresa','Cliente','Catalogo','Contrato','Projeto','CicloMensal','Tarefa','PecaConteudo','Agenda','Financeiro','ContratoDocumento','ContratoAceiteEletronico','CycleShare']);
const refs={
 Contrato:{cliente_id:['Cliente',true],produto_catalogo_id:['Catalogo']},
 Projeto:{cliente_id:['Cliente',true],contrato_id:['Contrato'],produto_catalogo_id:['Catalogo']},
 CicloMensal:{cliente_id:['Cliente',true],contrato_id:['Contrato'],produto_id:['Catalogo']},
 Tarefa:{cliente_id:['Cliente'],ciclo_mensal_id:['CicloMensal'],projeto_id:['Projeto'],peca_conteudo_id:['PecaConteudo']},
 PecaConteudo:{cliente_id:['Cliente'],ciclo_mensal_id:['CicloMensal'],projeto_id:['Projeto']},
 Agenda:{cliente_id:['Cliente'],ciclo_mensal_id:['CicloMensal'],projeto_id:['Projeto'],tarefa_id:['Tarefa'],peca_conteudo_id:['PecaConteudo']},
 Financeiro:{cliente_id:['Cliente'],contrato_id:['Contrato'],projeto_id:['Projeto'],ciclo_mensal_id:['CicloMensal'],financeiro_origem_id:['Financeiro']},
 ContratoDocumento:{contrato_id:['Contrato',true],cliente_id:['Cliente',true]},
 ContratoAceiteEletronico:{contrato_id:['Contrato',true],cliente_id:['Cliente',true],contrato_documento_id:['ContratoDocumento',true],ciclo_mensal_id:['CicloMensal'],projeto_id:['Projeto'],cycle_share_id:['CycleShare']},
 CycleShare:{client_id:['Cliente'],cycle_id:['CicloMensal'],project_id:['Projeto']}
};
function stable(value){
 if(value===null||typeof value==='string'||typeof value==='boolean')return JSON.stringify(value);
 if(typeof value==='number'&&Number.isFinite(value))return JSON.stringify(value);
 if(Array.isArray(value))return '['+value.map(stable).join(',')+']';
 if(value&&typeof value==='object'&&[null,Object.prototype].includes(Object.getPrototypeOf(value)))return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+stable(value[k])).join(',')+'}';
 throw Error('invalid_json_value');
}
function collection(input,name,counts,side,issue){
 const rows=input?.[name],map=new Map();
 if(!Array.isArray(rows)){issue(name,side+'_missing_collection');return map;}
 if(!Number.isSafeInteger(counts?.[name])||counts[name]<0||rows.length!==counts[name])issue(name,side+'_count_mismatch');
 for(const row of rows){
  if(typeof row?.id!=='string'||!id.test(row.id)){issue(name,side+'_invalid_id');continue;}
  if(map.has(row.id)){issue(name,side+'_duplicate_id');continue;}
  try{stable(row);}catch{issue(name,side+'_invalid_json');continue;}
  map.set(row.id,row);
 }
 return map;
}
export function reconcileNativeSnapshots({source,target,expectedCounts}){
 const report=Object.fromEntries(requiredMigrationEntities.map(name=>[name,{source:0,target:0,identical:0,issues:{}}]));
 const issue=(name,code)=>{const x=report[name].issues;x[code]=(x[code]??0)+1;};
 const inputs={source,target},indexes={};
 for(const side of Object.keys(inputs)){
  indexes[side]={};
  for(const name of requiredMigrationEntities){
   const rows=inputs[side]?.[name];
   report[name][side]=Array.isArray(rows)?rows.length:null;
   indexes[side][name]=collection(inputs[side],name,expectedCounts,side,issue);
  }
 }
 for(const side of Object.keys(indexes)){
  const collections=indexes[side];
  for(const name of requiredMigrationEntities){
   if(name==='Empresa')continue;
   for(const row of collections[name].values()){
    if(typeof row.empresa_id!=='string'||!collections.Empresa.has(row.empresa_id)){
     issue(name,side+'_unresolved_company');continue;
    }
    for(const [field,[destination,required]] of Object.entries(refs[name]??{})){
     const value=row[field];
     if(value===undefined||value===null||value===''){if(required)issue(name,side+'_missing_reference');continue;}
     if(typeof value!=='string'||!id.test(value)){issue(name,side+'_invalid_reference');continue;}
     const related=collections[destination].get(value);
     if(!related)issue(name,side+'_missing_reference');
     else if(related.empresa_id!==row.empresa_id)issue(name,side+'_cross_company_reference');
    }
   }
  }
 }
 for(const name of requiredMigrationEntities){
  const a=indexes.source[name],b=indexes.target[name];
  for(const [key,row] of a){
   if(!b.has(key)){issue(name,'missing_in_restore');continue;}
   if(stable(row)!==stable(b.get(key)))issue(name,'content_mismatch');
   else report[name].identical++;
  }
  for(const key of b.keys())if(!a.has(key))issue(name,'unexpected_in_restore');
 }
 const issueCount=Object.values(report).reduce((n,r)=>n+Object.values(r.issues).reduce((a,b)=>a+b,0),0);
 return {outcome:issueCount===0?'matched':'blocked',issueCount,entities:report};
}
