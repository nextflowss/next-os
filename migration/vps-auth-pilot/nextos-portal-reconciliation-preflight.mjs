// Offline historical portal reconciliation (report-only, no loader).
export function reconcilePortalHistory(source, expected, day) {
  const id = x => typeof x === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(x);
  const date = x => typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x)
    && Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,10) === x;
  const names=['Empresa','Cliente','Contrato','Projeto','CicloMensal','CycleShare','ContratoDocumento','ContratoAceiteEletronico'];
  const index={}, issues={}, counts={};
  const add=(code)=>issues[code]=(issues[code]??0)+1;
  if(!date(day)) throw TypeError('missing_explicit_business_date');
  for(const name of names){
    const list=source?.[name], want=expected?.[name];
    if(!Array.isArray(list)||!Number.isSafeInteger(want)||want<0||list.length!==want)
      throw Error('portal_snapshot_count_mismatch');
    counts[name]=list.length; index[name]=new Map();
    for(const r of list){
      if(!r||!id(r.id)||index[name].has(r.id)) throw Error('portal_snapshot_identity_invalid');
      if(['token','pin','pin_hash','portal_token_hash','session_hash','signatario_email','signatario_documento'].some(k=>Object.hasOwn(r,k)))
        throw Error('portal_snapshot_sensitive_fields_forbidden');
      index[name].set(r.id,r);
    }
  }
  const counts2={documentsSameTenant:0,documentsIssued:0,documentsSuperseded:0,
    enabledShares:0,revokedShares:0,sharesSameTenant:0,sharesPastContractEnd:0,
    sharesInconsistent:0,receiptsMatch:0,receiptsOriginRevoked:0,receiptsUniqueExactOrigin:0,receiptsAmbiguousDocumentTuple:0,
    documentsWithMultipleMatchingShares:0,shareWithMultipleIssuedDocuments:0,
    sharesHistoricalProjectionOnly:0,activationCandidates:0};
  const company = k=>id(k)&&index.Empresa.has(k);
  const inTenant=(r,co,cl)=>!!r&&r.empresa_id===co&&r.cliente_id===cl;
  const validClient=(co,cl)=>company(co)&&id(cl)&&index.Cliente.get(cl)?.empresa_id===co;
  const docByContract=new Map(), shareByContract=new Map();
  for(const doc of index.ContratoDocumento.values()){
    const co=doc.empresa_id,cl=doc.cliente_id,ct=index.Contrato.get(doc.contrato_id);
    if(!validClient(co,cl)||!inTenant(ct,co,cl)){add('document_tenant_or_contract_unresolved');continue}
    if(doc.tipo_documento!=='individual'||(doc.contratos_ids?.length&&
      (doc.contratos_ids.length!==1||doc.contratos_ids[0]!==doc.contrato_id))){
      add('document_type_not_supported');continue
    }
    if(typeof doc.document_version!=='string'||!doc.document_version.length||
       doc.document_version.length>120||!/^[a-f0-9]{64}$/.test(doc.document_hash)||
       !['emitido','substituido'].includes(doc.status_documento)){
      add('document_version_state_or_hash_metadata_invalid');continue
    }
    counts2.documentsSameTenant++;
    if(doc.status_documento==='emitido')counts2.documentsIssued++;else counts2.documentsSuperseded++;
    const ds=docByContract.get(ct.id)??[];ds.push(doc);docByContract.set(ct.id,ds);
  }
  const validHistoricalShare = (s) => {
    const co=s.empresa_id,cl=s.client_id;
    if(!validClient(co,cl)||Boolean(s.cycle_id)===Boolean(s.project_id))return null;
    const anchor = s.cycle_id ? index.CicloMensal.get(s.cycle_id) : index.Projeto.get(s.project_id);
    if(!inTenant(anchor,co,cl))return null;
    const ct=index.Contrato.get(anchor.contrato_id);
    return inTenant(ct,co,cl)?ct:null;
  };
  for(const s of index.CycleShare.values()){
    if(s.enabled===false&&s.revoked_at){counts2.revokedShares++;continue}
    if(s.enabled!==true||s.revoked_at){counts2.sharesInconsistent++;add('share_enabled_revoked_state_unknown');continue}
    counts2.enabledShares++;
    const ct=validHistoricalShare(s);
    if(!ct){add('enabled_share_owner_or_anchor_unresolved');continue}
    counts2.sharesSameTenant++; counts2.sharesHistoricalProjectionOnly++;
    const ss=shareByContract.get(ct.id)??[];ss.push(s);shareByContract.set(ct.id,ss);
    if(!date(ct.data_inicio)||ct.data_inicio>day||ct.status_contrato!=='ativo'||ct.data_encerramento||
       (ct.data_fim&&!date(ct.data_fim))){
      add('share_contract_state_or_window_unresolved');continue;
    }
    if(ct.data_fim&&ct.data_fim<day){counts2.sharesPastContractEnd++;add('share_contract_past_end_review_required');}
  }
  for(const [key,ss] of shareByContract){
    const docs=docByContract.get(key)??[];
    if(ss.length>1)counts2.documentsWithMultipleMatchingShares+=docs.length;
    if(docs.filter(x=>x.status_documento==='emitido').length>1)counts2.shareWithMultipleIssuedDocuments+=ss.length;
  }
  const receiptsByDocument=new Map();
  for(const a of index.ContratoAceiteEletronico.values()){
    const doc=index.ContratoDocumento.get(a.contrato_documento_id);
    const s=index.CycleShare.get(a.cycle_share_id);
    if(!doc||!docByContract.get(doc.contrato_id)?.includes(doc)||doc.empresa_id!==a.empresa_id||
      doc.cliente_id!==a.cliente_id||doc.contrato_id!==a.contrato_id||
      doc.document_version!==a.document_version||doc.document_hash!==a.document_hash||
      a.status!=='aceito'||a.tipo_aceite!=='portal_pin'||!Number.isFinite(Date.parse(a.aceito_em))){
      add('receipt_document_or_method_unresolved');continue;
    }
    counts2.receiptsMatch++;
    // A historical receipt may reference a revoked link. It is never authority.
    if(s&&s.enabled===false&&s.revoked_at)counts2.receiptsOriginRevoked++;
    const anchorContract=s&&validHistoricalShare(s);
    const anchored=Boolean(anchorContract?.id===a.contrato_id&&
      ((id(s.cycle_id)&&s.cycle_id===a.ciclo_mensal_id&&!a.projeto_id)||(id(s.project_id)&&s.project_id===a.projeto_id&&!a.ciclo_mensal_id)));
    if(!anchored)add('receipt_origin_scope_unresolved');
    const afterRevocation=Boolean(s?.revoked_at&&(!Number.isFinite(Date.parse(s.revoked_at))||
      Date.parse(a.aceito_em)>=Date.parse(s.revoked_at)));
    if(afterRevocation)add('receipt_after_or_unresolved_revocation');
    const candidates=receiptsByDocument.get(doc.id)??[];
    candidates.push(anchored&&!afterRevocation);
    receiptsByDocument.set(doc.id,candidates);
  }
  for(const candidates of receiptsByDocument.values()){
    if(candidates.length>1){
      counts2.receiptsAmbiguousDocumentTuple+=candidates.length;
      add('receipt_duplicate_document_version_hash');
    }else if(candidates[0])counts2.receiptsUniqueExactOrigin++;
  }
  return {outcome:'historical_metadata_only',counts,verified:counts2,issues,
    blockers:['verified_immutable_document_and_receipt_objects','entitlement_window_and_expiry',
      'fresh_scoped_native_invitation_and_pin','private_object_reader_and_tenant_qa']};
}
