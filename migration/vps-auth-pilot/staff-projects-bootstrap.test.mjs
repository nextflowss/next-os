import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {projectSnapshot,bootstrapStaffProjectSnapshot} from './staff-projects-bootstrap.mjs';

const project = (id, company='a', changes={}) => ({
  id, empresa_id:company, nome_projeto:'Projeto de teste', status:'planejamento', arquivado:'false', ...changes
});
const snapshot = (projects, extra={}) => ({
  companies:[{id:'a'},{id:'b'}],projects,expectedProjectCount:projects.length,...extra
});

test('only imports authoritative tenant IDs and the five allowlisted fields',()=>{
 const [row]=projectSnapshot(snapshot([project('x','a',{observacao:'privado',arquivado:'true'})]));
 assert.deepEqual(row,{company_id:'a',project_id:'x',title:'Projeto de teste',status:'planejamento',archived:true});
});
test('rejects missing companies, copied IDs, bad types and incomplete counts',()=>{
 assert.throws(()=>projectSnapshot(snapshot([project('x','missing')])),/unresolved_company/);
 assert.throws(()=>projectSnapshot(snapshot([project('x','a'),project('x','b')])),/invalid_project_id/);
 assert.throws(()=>projectSnapshot(snapshot([project('x','a',{status:'foo'})])),/invalid_project_status/);
 assert.throws(()=>projectSnapshot(snapshot([project('x','a',{arquivado:''})])),/invalid_archive_flag/);
 assert.throws(()=>projectSnapshot(snapshot([], {expectedProjectCount:1})),/snapshot_count_mismatch/);
});
test('transaction imports and replays exactly; changed, missing or moved rows abort untouched',async t=>{
 const db = new PGlite();t.after(()=>db.close());
 for(const filename of ['schema','staff-projects-schema']) await db.exec(await readFile(new URL(filename+'.sql',import.meta.url),'utf8'));
 const rows=[project('x'),project('y','b',{arquivado:'true'})];
 const run=entry=>bootstrapStaffProjectSnapshot({db,snapshot:entry});
 await assert.rejects(run(snapshot([project('x'),project('z','missing')])),/unresolved_company/);
 assert.deepEqual(await run(snapshot(rows)),{projects:2,archived:1,inserted:2});
 assert.deepEqual(await run(snapshot(rows)),{projects:2,archived:1,inserted:0});
 await assert.rejects(run(snapshot([project('x','b'),rows[1]])),/target_snapshot_conflict/);
 await assert.rejects(run(snapshot([rows[0]])),/target_snapshot_conflict/);
 await assert.rejects(run(snapshot([...rows,project('z')])),/target_snapshot_conflict/);
 assert.deepEqual((await db.query('SELECT company_id, project_id, archived FROM nextos_read_model.project ORDER BY project_id')).rows,
 [{company_id:'a',project_id:'x',archived:false},{company_id:'b',project_id:'y',archived:true}]);
 for(const table of ['nextos_read_model.staff_project_grant','nextos_auth.identity','nextos_auth.membership'])
   assert.equal((await db.query('SELECT count(*)::int AS n FROM '+table)).rows[0].n,0);
});
