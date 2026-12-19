import {reconcilePortalHistory} from './nextos-portal-reconciliation-preflight.mjs';

import assert from 'node:assert/strict';
const H='a'.repeat(64), end='2027-01-01', day='2026-12-17';
const fixture=()=>({Empresa:[{id:'e'}],Cliente:[{id:'l',empresa_id:'e'}],
Contrato:[{id:'c',empresa_id:'e',cliente_id:'l',status_contrato:'ativo',data_inicio:'2026-12-01',data_fim:end}],
Projeto:[],CicloMensal:[{id:'z',empresa_id:'e',cliente_id:'l',contrato_id:'c'}],
CycleShare:[{id:'s',enabled:true,empresa_id:'e',client_id:'l',cycle_id:'z'}],
ContratoDocumento:[{id:'d',empresa_id:'e',cliente_id:'l',contrato_id:'c',document_version:'1',
document_hash:H,status_documento:'emitido',tipo_documento:'individual'}],
ContratoAceiteEletronico:[{id:'r',empresa_id:'e',cliente_id:'l',contrato_id:'c',contrato_documento_id:'d',
document_version:'1',document_hash:H,status:'aceito',tipo_aceite:'portal_pin',aceito_em:'2026-12-15T00:00:00Z',cycle_share_id:'s',ciclo_mensal_id:'z'}]});
const run=d=>reconcilePortalHistory(d,Object.fromEntries(Object.entries(d).map(([k,v])=>[k,v.length])),day);
const good=run(fixture());assert.equal(good.verified.documentsIssued,1);assert.equal(good.verified.receiptsMatch,1);assert.equal(good.verified.receiptsUniqueExactOrigin,1);assert.equal(good.verified.activationCandidates,0);
const cases=[
 [d=>{d.CycleShare[0].client_id=null},r=>r.issues.enabled_share_owner_or_anchor_unresolved===1],
 [d=>{d.CycleShare[0].project_id='foreign'},r=>r.issues.enabled_share_owner_or_anchor_unresolved===1],
 [d=>{d.CicloMensal[0].empresa_id='other'},r=>r.issues.enabled_share_owner_or_anchor_unresolved===1],
 [d=>{d.Contrato[0].data_fim='2026-12-16'},r=>r.verified.sharesPastContractEnd===1],
 [d=>{d.CycleShare[0].enabled=false;d.CycleShare[0].revoked_at='2026-12-10'},r=>r.verified.receiptsOriginRevoked===1&&r.verified.enabledShares===0],
 [d=>{d.ContratoAceiteEletronico.push({...d.ContratoAceiteEletronico[0],id:'r2'})},r=>r.verified.receiptsAmbiguousDocumentTuple===2&&r.verified.receiptsUniqueExactOrigin===0],
 [d=>{d.ContratoAceiteEletronico[0].ciclo_mensal_id=null},r=>r.issues.receipt_origin_scope_unresolved===1&&r.verified.receiptsUniqueExactOrigin===0],
 [d=>{d.CycleShare[0].enabled=false;d.CycleShare[0].revoked_at='2026-12-10'},r=>r.issues.receipt_after_or_unresolved_revocation===1&&r.verified.receiptsUniqueExactOrigin===0],
 [d=>{d.CycleShare[0].enabled=false;d.CycleShare[0].revoked_at='2026-12-16'},r=>r.verified.receiptsUniqueExactOrigin===1&&r.verified.activationCandidates===0],
 [d=>{d.ContratoAceiteEletronico[0].document_version='2'},r=>r.issues.receipt_document_or_method_unresolved===1],
 [d=>{d.ContratoDocumento[0].empresa_id='other'},r=>r.issues.document_tenant_or_contract_unresolved===1],
 [d=>{d.CycleShare.push({...d.CycleShare[0],id:'s2'})},r=>r.verified.documentsWithMultipleMatchingShares===1],
 [d=>{d.ContratoDocumento.push({...d.ContratoDocumento[0],id:'d2'})},r=>r.verified.shareWithMultipleIssuedDocuments===1]
];
for(const [mut,verify] of cases){const d=fixture();mut(d);const got=run(d);assert.ok(verify(got));assert.equal(got.verified.activationCandidates,0)}
const d=fixture();d.CycleShare[0].token='fixture';assert.throws(()=>run(d),/sensitive/);
const e=fixture();assert.throws(()=>reconcilePortalHistory(e,{},day),/count_mismatch/);
console.log('PASS 16 synthetic cases');
