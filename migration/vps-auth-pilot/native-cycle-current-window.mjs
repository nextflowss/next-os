// Civil dates in the operating timezone. No lenient parsing or UTC day gaps.
const civilFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Fortaleza',year:'numeric',month:'2-digit',day:'2-digit'});
function civil(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.slice(0,4)<'1900')return false;
 const parsed=new Date(value+'T00:00:00Z');
 return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;
}
export function isCurrentCycleReconciliationWindow({cycle,contract,now}){
 if(!(now instanceof Date)||!Number.isFinite(now.getTime())||contract?.status_contrato!=='ativo'||
    cycle?.contrato_id!==contract.id||contract.empresa_id!==cycle.empresa_id||
    contract.cliente_id!==cycle.cliente_id||contract.arquivado!==false)return false;
 const dates=[cycle.periodo_inicio,cycle.periodo_fim,contract.data_inicio,contract.data_fim];
 if(!dates.every(civil))return false;
 const {year,month,day}=Object.fromEntries(civilFormatter.formatToParts(now).map(({type,value})=>[type,value]));
 const current=year+'-'+month+'-'+day;
 return dates[0]<=current&&current<=dates[1]&&dates[2]<=current&&current<=dates[3];
}
