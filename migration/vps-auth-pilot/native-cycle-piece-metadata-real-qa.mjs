import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './native-project-piece-metadata.test.mjs';

test('monthly deliverable through the actual release-role fence in disposable PostgreSQL',async t=>{
 const h=await harness(t,{cycle:true}),admin='A'.repeat(43);
 const update={operation:'update_project_piece_metadata',id:'cycle-existing',cycleId:'cycle-live',
  commandId:'qa-cycle-piece-01',expectedRevision:'1',data:{tema_titulo:'Tema aprovado em QA',legenda_pronta:'Legenda QA'}};
 const read={operation:'get_project_piece_metadata',id:update.id,cycleId:update.cycleId};
 await h.enable();
 assert.equal((await h.call(read,admin)).status,403);
 await h.query("UPDATE nextos_native.cycle_reconciliation_gate SET enabled=true WHERE cycle_id='cycle-live'");
 const initial=await h.payload(update.id);
 const confirmed=await h.call(read,admin);assert.equal(confirmed.status,200,JSON.stringify(confirmed));
 assert.equal((await h.call({...update,cycleId:'other-cycle'},admin)).status,403);
 assert.equal((await h.call(update)).status,403);
 assert.equal((await h.call({...update,data:{status_da_peca:'publicado'}},admin)).status,400);
 const saved=await h.call(update,admin);assert.equal(saved.status,200,JSON.stringify(saved));
 assert.equal(saved.body.auditRecorded,true);
 assert.equal((await h.call(update,admin)).body.idempotentReplay,true);
 const reopened=await h.call(read,admin);
 assert.deepEqual(reopened.body,{record:{id:update.id,...update.data},revision:'2'});
 const stored=await h.payload(update.id);
 assert.deepEqual(stored.payload,{...initial.payload,...update.data,updated_date:stored.payload.updated_date});
 const stale={...update,commandId:'qa-cycle-piece-02'};
 assert.equal((await h.call(stale,admin)).body.code,'PIECE_REVISION_CHANGED');
 const {checkCyclePieceInChromium}=await import('./native-cycle-piece-chromium-qa.mjs');
 const browser=await checkCyclePieceInChromium({execute:({token,body})=>h.request(body,token)});
 const afterBrowser=await h.payload(update.id);
 assert.equal(afterBrowser.revision,'3');
 assert.deepEqual(afterBrowser.payload,{...initial.payload,...browser,updated_date:afterBrowser.payload.updated_date});
 console.log('NEXTOS_CYCLE_MONTHLY_METADATA_CHROMIUM_PG16_OK');
 await h.query("UPDATE nextos_native.operational_record SET payload=jsonb_set(payload,'{status_recalculo_hash}','\"stale\"'::jsonb) WHERE record_id='cycle-live'");
 assert.equal((await h.call(read,admin)).body.code,'CYCLE_PIECE_RECALCULATION_REQUIRED');
 assert.equal((await h.call({...stale,expectedRevision:'3'},admin)).status,409);
 assert.equal((await h.payload(update.id)).revision,'3');
 assert.equal((await h.query('SELECT count(*)::int AS n FROM nextos_native.project_piece_metadata_event')).rows[0].n,2);
 assert.equal((await h.query('SELECT count(*)::int AS n FROM nextos_native.cycle_reconciliation_receipt')).rows[0].n,0);
});
