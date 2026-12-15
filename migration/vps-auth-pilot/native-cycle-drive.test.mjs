import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {exerciseCycleDrive} from './native-cycle-drive-qa.mjs';
test('cycle Drive queue persists reservations before creation, retries lost responses and verifies ACLs and canonical links',async t=>{
 const engine=new PGlite();t.after(()=>engine.close());
 for(const f of ['schema','staff-projects-schema','staff-clients-schema','native-crm-schema','native-operational-schema','native-daily-scheduler-schema','native-maintenance-schema','native-cycle-drive-schema'])await engine.exec(await readFile(new URL('./'+f+'.sql',import.meta.url),'utf8'));
 const db={async query(sql,args){const r=await engine.query(sql,args);return {...r,rowCount:r.affectedRows??r.rows.length};}};
 await exerciseCycleDrive({query:db.query,withConnection:async fn=>fn(db)});
});
