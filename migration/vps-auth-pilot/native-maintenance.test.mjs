import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {exerciseNativeMaintenance} from './native-maintenance-qa.mjs';
test('original daily maintenance commits complete scoped effects and durable Drive request or rolls back',async t=>{
 const engine=new PGlite();t.after(()=>engine.close());
 for(const f of ['schema','staff-projects-schema','staff-clients-schema','native-crm-schema','native-operational-schema','native-daily-scheduler-schema','native-maintenance-schema']) await engine.exec(await readFile(new URL('./'+f+'.sql',import.meta.url),'utf8'));
 const db={async query(sql,args){const r=await engine.query(sql,args);return {...r,rowCount:r.affectedRows??r.rows.length};}};
 const withTransaction=async fn=>{await db.query('BEGIN');try{const v=await fn(db);await db.query('COMMIT');return v;}catch(e){await db.query('ROLLBACK');throw e;}};
 await exerciseNativeMaintenance({query:db.query,withTransaction});
});
