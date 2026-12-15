import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {planOperationalBootstrap} from './native-operational-bootstrap.mjs';
import {snapshot,counts,exerciseOperationalBootstrap} from './native-operational-bootstrap-qa.mjs';

test('offline operational plan rejects incomplete source, ambiguous archive and cross-tenant links without identifiers',()=>{
 const s=snapshot(),expectedCounts=counts(s);
 delete s.RoteiroGeracao;s.Cliente[0].arquivado=undefined;s.Financeiro[1].financeiro_origem_id='missing';
 const r=planOperationalBootstrap({source:s,expectedCounts}).report;
 assert.equal(r.outcome,'blocked');assert.ok(r.issueCount>=3);
 assert.ok(r.issues.RoteiroGeracao.count_mismatch);
 assert.ok(r.issues.Financeiro.unresolved_reference);
 assert.ok(!JSON.stringify(r).includes('client-IMPORT-A'));
});
test('exact isolated operational bootstrap preserves payload, projections and disabled gates',async t=>{
 const engine=new PGlite();t.after(()=>engine.close());
 for(const f of ['schema','staff-projects-schema','staff-clients-schema','native-crm-schema','staff-deliveries-schema','native-operational-schema','native-finance-schema','native-automation-schema','native-daily-scheduler-schema','native-maintenance-schema'])await engine.exec(await readFile(new URL('./'+f+'.sql',import.meta.url),'utf8'));
 const db={async query(sql,args){const r=await engine.query(sql,args);return {...r,rowCount:r.affectedRows??r.rows.length};}};
 await exerciseOperationalBootstrap(db);
});
