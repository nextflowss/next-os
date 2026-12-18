// Evidence only: do not use this inventory to create file_binding or grant access.
const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(value.trim())?value.trim():null;
const sha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)?value:null;
const time=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(value)
  ?Date.parse(value):NaN;
export function previewRoteiroAttachments(sourceRows,metadataRows) {
  if(!Array.isArray(sourceRows)||!Array.isArray(metadataRows)) throw new TypeError('Scoped source and metadata arrays required');
  const metadata=new Map(), duplicateMetadata=new Set(), production=new Set(), refCounts=new Map(), clientSources=new Map();
  for(const row of metadataRows){
    const key=id(row?.id);
    if(!key) continue;
    if(metadata.has(key)) duplicateMetadata.add(key);
    metadata.set(key,row);
  }
  for(const row of sourceRows){
    const p=id(row?.drive_producao_pdf_file_id), r=id(row?.id);
    if(p) production.add(p);
    if(r) refCounts.set(r,(refCounts.get(r)??0)+1);
    const c=id(row?.drive_cliente_pdf_file_id);
    if(c){
      const keys=clientSources.get(c)??new Set();
      keys.add(JSON.stringify([r,id(row?.empresa_id),id(row?.cliente_id),id(row?.ciclo_mensal_id),id(row?.peca_conteudo_id)]));
      clientSources.set(c,keys);
    }
  }
  return sourceRows.flatMap(row=>{
    const generation=id(row?.id), company=id(row?.empresa_id), client=id(row?.cliente_id);
    const cycle=id(row?.ciclo_mensal_id), piece=id(row?.peca_conteudo_id);
    const c=id(row?.drive_cliente_pdf_file_id), p=id(row?.drive_producao_pdf_file_id), g=id(row?.drive_pdf_file_id);
    const observedApproval=row?.aprovacao_cliente_status==='aprovado'?'approved':row?.aprovacao_cliente_status==='ajuste_solicitado'?'changes_requested':'not_verified';
    const approvedAt=time(row?.aprovacao_cliente_em), savedAt=time(row?.drive_cliente_pdf_saved_at);
    const absent=value=>value===undefined||value===null||value==='';
    const notAfter=value=>absent(value)||Number.isFinite(time(value))&&time(value)<=approvedAt;
    const temporalEvidence=Number.isFinite(approvedAt)&&Number.isFinite(savedAt)&&savedAt<=approvedAt&&
      notAfter(row?.ultima_revisao_em)&&notAfter(row?.ajuste_cliente_solicitado_em);
    const scopeComplete=Boolean(generation&&refCounts.get(generation)===1&&company&&client&&cycle);
    return [...new Set([c,p,g].filter(Boolean))].map(fileId=>{
      const m=metadata.get(fileId);
      const role=production.has(fileId)?'production':fileId===c?'client':'unresolved_legacy';
      const roleConflict=role==='production'&&fileId===c;
      const providerSha256=sha(m?.sha256_checksum);
      const sourceVersionFingerprint=fileId===c&&!roleConflict?sha(row?.drive_cliente_pdf_content_hash)
        :fileId===p&&!roleConflict?sha(row?.drive_producao_pdf_content_hash):null;
      const permissions=Array.isArray(m?.permissions)?m.permissions:[];
      const observedDriveAcl=permissions.some(x=>x?.type==='anyone'&&x.role==='reader')?'anyone_reader'
        :permissions.some(x=>x?.type==='anyone')?'other_anyone_role'
        :permissions.length&&m?.source_visibility_status==='permission_metadata_available'?'restricted_observed':'not_verified';
      const metadataVerified=Boolean(m&&m.mime_type==='application/pdf'&&m.trashed===false&&providerSha256&&
        /^\d+$/.test(String(m.size??''))&&Number.isSafeInteger(Number(m.size))&&Number(m.size)>0&&!duplicateMetadata.has(fileId));
      const review=role==='production'?(roleConflict?'hold_role_conflict':'internal_only')
        :role==='unresolved_legacy'?'hold_legacy_role'
        :!scopeComplete?'hold_scope'
        :clientSources.get(fileId)?.size!==1?'hold_source_conflict'
        :!metadataVerified?'hold_metadata'
        :observedApproval!=='approved'?'hold_approval'
        :!temporalEvidence||!sourceVersionFingerprint?'hold_approval_version_evidence'
        :'awaiting_exact_approval_bytes_and_portal_grant';
      return {generation,company,client,cycle,piece,fileId,role,legacyAlias:fileId===g,roleConflict,
        observedApproval,observedDriveAcl,metadataVerified,providerSha256,sourceVersionFingerprint,review};
    });
  });
}
