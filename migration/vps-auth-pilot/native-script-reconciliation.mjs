// Offline reconciliation only. No link, download grant or activation is issued.
export function reviewClientScriptScopes({scripts,shares,cycles,contracts,day}){
 const date=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
 const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
 if(!date(day))throw Error('invalid_day');
 for(const list of [scripts,shares,cycles,contracts]){
  if(!Array.isArray(list)||list.some(x=>!id(x?.id)||!id(x.empresa_id))||new Set(list.map(x=>x.id)).size!==list.length)
   throw Error('ambiguous_inventory');
 }
 const result={total:0,revokedOnly:0,noLink:0,ambiguous:0,expired:0,unresolved:0,needsRevision:0,requiresNativeReview:0};
 for(const s of scripts){
  result.total++;
  const tenant=x=>x.empresa_id===s.empresa_id&&x.cliente_id===s.cliente_id;
  const cycle=cycles.find(x=>x.id===s.ciclo_mensal_id&&tenant(x));
  const contract=contracts.find(x=>x.id===cycle?.contrato_id&&tenant(x));
  if(!id(s.cliente_id)||!cycle||!contract||cycle.arquivado!==false||contract.arquivado!==false){result.unresolved++;continue;}
  const links=shares.filter(x=>x.cycle_id===cycle.id&&x.empresa_id===s.empresa_id);
  if(!links.length){result.noLink++;continue;}
  if(links.some(x=>x.client_id!==s.cliente_id||x.project_id||!(x.enabled===true&&x.revoked_at==null||x.enabled===false&&Number.isFinite(Date.parse(x.revoked_at))))){result.ambiguous++;continue;}
  const active=links.filter(x=>x.enabled);
  if(!active.length){result.revokedOnly++;continue;}
  if(active.length!==1){result.ambiguous++;continue;}
  if(contract.status_contrato!=='ativo'||contract.data_encerramento||!date(contract.data_inicio)||contract.data_inicio>day||!date(contract.data_fim)){result.unresolved++;continue;}
  if(contract.data_fim<day){result.expired++;continue;}
  const saved=Date.parse(s.drive_cliente_pdf_saved_at),approved=Date.parse(s.aprovacao_cliente_em);
  if(s.aprovacao_cliente_status!=='aprovado'||!Number.isFinite(saved)||!Number.isFinite(approved)||approved<saved){result.needsRevision++;continue;}
  result.requiresNativeReview++;
 }
 return result;
}
