import {test} from 'node:test';
import assert from 'node:assert/strict';
import {previewPortalProvisioning} from './entitlement-preview.mjs';
const now=new Date('2026-12-14T14:40:00Z');
const owner={empresa_id:'qa-company',cliente_id:'qa-client'};
const share={id:'qa-share',empresa_id:owner.empresa_id,client_id:owner.cliente_id,enabled:true,project_id:'qa-project',token:'do-not-return'};
const item={...owner,id:'qa-project',contrato_id:'qa-contract',data_inicio:'2026-12-06'};
const contract={...owner,id:'qa-contract',data_inicio:'2026-12-06',data_fim:'2026-12-07',status_contrato:'encerrado',tipo_valor:'total',secret:'do-not-return'};
const project={share,item,contract};
test('preview preserves the avulso local day, without credential or token leakage',async()=>{
 const [good]=await previewPortalProvisioning([{...project,linkExpiresAt:'2027-01-06T03:00:00Z'}],{now});
 assert.equal(good.status,'relation_candidate');
 assert.equal(good.entitlement.endsOn,'2027-01-05');
 assert.equal(good.linkLifetimeChecked,true);
 assert.doesNotMatch(JSON.stringify(good),/token|secret|do-not-return/);
 const [bad]=await previewPortalProvisioning([{...project,linkExpiresAt:'2027-01-06T02:59:59.999Z'}],{now});
 assert.equal(bad.reason,'link_lifetime_truncates_project_window');
});
test('missing anchor must not be reassigned to a different project',async()=>{
 const [missing]=await previewPortalProvisioning([{...project,item:null}],{now});
 const [wrong]=await previewPortalProvisioning([{...project,item:{...item,id:'other'}}],{now});
 assert.equal(missing.reason,'unresolved_scope');
 assert.deepEqual(missing,wrong);
});
test('stale active monthly contract is held without changing its known source status',async()=>{
 const row={share:{...share,project_id:null,cycle_id:'qa-cycle'},item:{...item,id:'qa-cycle'},contract:{
   ...contract,status_contrato:'ativo',tipo_valor:'mensal',renovacao:false,data_fim:'2026-11-30'}};
 const [result]=await previewPortalProvisioning([row],{now});
 assert.equal(result.reason,'active_past_end_without_renewal');
 assert.equal(row.contract.status_contrato,'ativo');
});
test('tenant mismatch, duplicate shares and revoked links do not become candidates',async()=>{
 const rows=[{...project,share:{...share,id:'mismatch',empresa_id:'other'}},project,project,
  {...project,share:{...share,id:'revoked',revoked_at:'2026-12-12T10:00:00Z'}}];
 const results=await previewPortalProvisioning(rows,{now});
 assert.deepEqual(results.map(result=>result.reason),['ineligible_or_unresolved_contract','invalid_or_duplicate_share',
  'invalid_or_duplicate_share','disabled_or_revoked']);
});
