import {test} from 'node:test';
import assert from 'node:assert/strict';
import {previewRoteiroAttachments} from './roteiro-attachment-preview.mjs';
const approved={id:'draft-x',empresa_id:'workspace-x',cliente_id:'customer-x',ciclo_mensal_id:'cycle-x',
  drive_cliente_pdf_file_id:'client-pdf',drive_producao_pdf_file_id:'production-pdf',
  drive_pdf_file_id:'production-pdf',aprovacao_cliente_status:'aprovado',drive_cliente_pdf_content_hash:'b'.repeat(64)};
const meta=(id,permissions=[{type:'anyone',role:'reader'}])=>({id,mime_type:'application/pdf',size:'42',sha256_checksum:'a'.repeat(64),
  source_visibility_status:'permission_metadata_available',permissions});
const lookup=(out,id)=>out.find(x=>x.fileId===id);
test('generic alias to production never becomes a client candidate despite approval or public Drive metadata',()=>{
  const out=previewRoteiroAttachments([approved],[meta('client-pdf'),meta('production-pdf')]);
  assert.deepEqual(out.map(x=>x.review),['awaiting_verified_bytes_and_portal_grant','internal_only']);
  assert.equal(lookup(out,'production-pdf').legacyAlias,true);
  assert.equal(lookup(out,'production-pdf').observedDriveAcl,'anyone_reader');
  const missingClient=previewRoteiroAttachments([{...approved,drive_cliente_pdf_file_id:null}],[meta('production-pdf')]);
  assert.deepEqual(missingClient.map(x=>x.review),['internal_only']);
});
test('role conflicts across records and unclassified generic files stay held',()=>{
  const second={...approved,id:'draft-y',drive_cliente_pdf_file_id:'production-pdf',drive_producao_pdf_file_id:null};
  const standalone={...second,id:'draft-z',drive_cliente_pdf_file_id:null,drive_pdf_file_id:'unclassified'};
  const out=previewRoteiroAttachments([approved,second,standalone],[meta('production-pdf'),meta('unclassified')]);
  assert.equal(out.find(x=>x.generation==='draft-y').review,'hold_role_conflict');
  assert.equal(lookup(out,'unclassified').review,'hold_legacy_role');
});
test('version hash and provider byte checksum remain distinct; no scope or approval inferred from public metadata',()=>{
  const m=meta('client-pdf');
  const client=lookup(previewRoteiroAttachments([approved],[m]),'client-pdf');
  assert.equal(client.providerSha256,'a'.repeat(64));
  assert.equal(client.sourceVersionFingerprint,'b'.repeat(64));
  assert.equal(lookup(previewRoteiroAttachments([{...approved,aprovacao_cliente_status:'ajuste_solicitado'}],[m]),'client-pdf').review,'hold_approval');
  assert.equal(lookup(previewRoteiroAttachments([{...approved,ciclo_mensal_id:null}],[m]),'client-pdf').review,'hold_scope');
  assert.equal(lookup(previewRoteiroAttachments([approved],[m,m]),'client-pdf').review,'hold_metadata');
});
