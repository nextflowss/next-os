import {test} from 'node:test';
import assert from 'node:assert/strict';
import {auditRestoredAcceptances} from './acceptance-audit.mjs';

const tenant={empresa_id:'qa-company',cliente_id:'qa-client',contrato_id:'qa-contract'};
const doc={...tenant,id:'qa-document-1',document_version:'1',document_hash:'fixture-document-a',status_documento:'substituido',
  financial_snapshot:{amount:100},scope_snapshot:{title:'private-fixture'}};
const newDoc={...doc,id:'qa-document-2',document_version:'2',document_hash:'fixture-document-b',status_documento:'emitido'};
const oldShare={empresa_id:'qa-company',client_id:'qa-client',cycle_id:'qa-old-cycle',id:'qa-old-link',enabled:false,revoked_at:'2026-11-27T18:00:00Z',token:'private-token'};
const newShare={empresa_id:'qa-company',client_id:'qa-client',project_id:'qa-new-project',id:'qa-new-link',enabled:true};
const receipt={...tenant,id:'qa-acceptance',ciclo_mensal_id:oldShare.cycle_id,cycle_share_id:oldShare.id,
  contrato_documento_id:doc.id,document_version:'1',document_hash:doc.document_hash,status:'aceito',
  aceito_em:'2026-11-20T12:00:00.000Z',evidence_hash:'fixture-receipt-hash'};
const baseline={ContratoDocumento:[doc,newDoc],ContratoAceiteEletronico:[receipt],CycleShare:[oldShare,newShare]};
test('an original acceptance survives a revoked historical share and a distinct live scope',()=>{
 const r=auditRestoredAcceptances(baseline,structuredClone(baseline));
 assert.equal(r.complete,true);
 assert.deepEqual(r.accepted,{source:1,matchedHistory:1,revokedHistoricalShare:1,otherLiveScope:1,unresolved:0});
 assert.doesNotMatch(JSON.stringify(r),/qa-|fixture|token/);
});
test('a missing revoked share or an acceptance reassigned to the current scope fails reconciliation',()=>{
 const activeOnly={...baseline,CycleShare:[newShare]};
 assert.equal(auditRestoredAcceptances(baseline,activeOnly).accepted.unresolved,1);
 const reattached={...baseline,ContratoAceiteEletronico:[{...receipt,cycle_share_id:newShare.id,
   ciclo_mensal_id:null,projeto_id:newShare.project_id}]};
 assert.equal(auditRestoredAcceptances(baseline,reattached).complete,false);
});
test('a new version cannot inherit the old receipt and snapshot value changes are detected',()=>{
 const newVersion={...baseline,ContratoAceiteEletronico:[{...receipt,contrato_documento_id:newDoc.id}]};
 assert.equal(auditRestoredAcceptances(baseline,newVersion).accepted.unresolved,1);
 const rewritten={...baseline,ContratoDocumento:[{...doc,financial_snapshot:{amount:'100'}},newDoc]};
 assert.equal(auditRestoredAcceptances(baseline,rewritten).collections.ContratoDocumento.mismatched,1);
});
test('duplicate evidence or a missing collection never silently passes',()=>{
 const doubled={...baseline,ContratoAceiteEletronico:[receipt,receipt]};
 assert.equal(auditRestoredAcceptances(baseline,doubled).complete,false);
 assert.equal(auditRestoredAcceptances(baseline,{}).complete,false);
});
