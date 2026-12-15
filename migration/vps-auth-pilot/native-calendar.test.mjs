import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {exerciseCalendarQueue} from './native-calendar-qa.mjs';
test('calendar outbox safely retries lost create, reschedules, archives and restores with provider identity',async t=>{
 const engine=new PGlite();t.after(()=>engine.close());
 for(const f of ['schema','staff-projects-schema','staff-clients-schema','native-crm-schema','native-operational-schema','native-agenda-schema','native-calendar-source-schema'])await engine.exec(await readFile(new URL('./'+f+'.sql',import.meta.url),'utf8'));
 const db={async query(sql,args){const r=await engine.query(sql,args);return {...r,rowCount:r.affectedRows??r.rows.length};}};
 await exerciseCalendarQueue({query:db.query,withConnection:async fn=>fn(db)});
});
