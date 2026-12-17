import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewClientScriptScopes as review} from './native-script-reconciliation.mjs';

function input(){
 const scope={empresa_id:'company',cliente_id:'client'};
 return {
  day:'2026-12-17',
  scripts:[{...scope,id:'gen',ciclo_mensal_id:'cycle',aprovacao_cliente_status:'aprovado',
   aprovacao_cliente_em:'2026-12-05T00:00:00Z',drive_cliente_pdf_saved_at:'2026-12-02T00:00:00Z'}],
  cycles:[{...scope,id:'cycle',contrato_id:'contract',arquivado:false}],
  contracts:[{...scope,id:'contract',arquivado:false,status_contrato:'ativo',data_inicio:'2026-10-01',data_fim:'2026-12-31'}],
  shares:[{empresa_id:'company',client_id:'client',cycle_id:'cycle',id:'share',enabled:true,revoked_at:null}]
 };
}
test('a matched source only qualifies for review',()=>assert.equal(review(input()).requiresNativeReview,1));
for(const [reason,change] of [
 ['noLink',x=>x.shares=[]],
 ['expired',x=>x.contracts[0].data_fim='2026-11-30'],
 ['revokedOnly',x=>Object.assign(x.shares[0],{enabled:false,revoked_at:'2026-10-10'})],
 ['ambiguous',x=>x.shares[0].client_id='wrong'],
 ['ambiguous',x=>x.shares.push({...x.shares[0],id:'another'})],
 ['ambiguous',x=>x.shares[0].project_id='other'],
 ['unresolved',x=>x.contracts[0].empresa_id='wrong'],
 ['unresolved',x=>x.cycles[0].arquivado=true],
 ['needsRevision',x=>x.scripts[0].drive_cliente_pdf_saved_at='2026-12-09'],
 ['needsRevision',x=>x.scripts[0].aprovacao_cliente_status='ajuste_solicitado']
])test(reason+' '+String(change),()=>{
 const x=input();change(x);
 const r=review(x);assert.equal(r[reason],1);assert.equal(r.requiresNativeReview,0);
});
test('duplicate sources rejected',()=>{const x=input();x.scripts.push(x.scripts[0]);assert.throws(()=>review(x));});
