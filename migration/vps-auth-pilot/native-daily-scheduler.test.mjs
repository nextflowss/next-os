import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createDailyMaintenanceScheduler} from './native-daily-scheduler.mjs';
test('scheduler retains original daily 10:05 Brazil time and only enabled active tenants',async t=>{
 const engine=new PGlite();t.after(()=>engine.close());
 const db={async query(sql,args){const r=await engine.query(sql,args);return {...r,rowCount:r.affectedRows??r.rows.length};}};
 await engine.exec("CREATE SCHEMA nextos_native; CREATE TABLE nextos_native.operational_company(company_id text PRIMARY KEY,payload jsonb NOT NULL,read_ready boolean NOT NULL); CREATE TABLE nextos_native.fixture_work(company_id text,command_id text PRIMARY KEY);");
 await engine.exec(await readFile(new URL('./native-daily-scheduler-schema.sql',import.meta.url),'utf8'));
 for(const [company,status,ready,enabled] of [['a','ativa',true,true],['b','ativa',true,false],['c','suspensa',true,true],['d','ativa',false,true]]){
  await db.query('INSERT INTO nextos_native.operational_company VALUES($1,$2::jsonb,$3)',[company,JSON.stringify({status,arquivado:false}),ready]);
  await db.query('INSERT INTO nextos_native.daily_maintenance_gate VALUES($1,$2)',[company,enabled]);
 }
 const tx=async fn=>{await db.query('BEGIN');try{const v=await fn(db);await db.query('COMMIT');return v;}catch(e){await db.query('ROLLBACK');throw e;}};
 let clock=new Date('2026-12-14T13:04:00Z'),failure=true,invocations=0;
 const counts={cycleUpdates:0,projectUpdates:0,taskDeadlineUpdates:0,pieceDeadlineUpdates:0,taskStateUpdates:0,checkedCycles:0,checkedProjects:0,cyclesCreated:0,driveJobsQueued:0};
 const noHandler=createDailyMaintenanceScheduler({withTransaction:tx,now:()=>clock});
 assert.deepEqual(await noHandler.enqueueDue(),{status:'handler_not_configured',queued:0});
 assert.deepEqual(await noHandler.runOne(),{status:'handler_not_configured'});
 const scheduler=createDailyMaintenanceScheduler({withTransaction:tx,now:()=>clock,maintenance:async({db,companyId,businessDate,commandId})=>{
  invocations++;assert.equal(companyId,'a');assert.equal(businessDate,'2026-12-14');
  await db.query('INSERT INTO nextos_native.fixture_work VALUES($1,$2)',[companyId,commandId]);
  if(failure)return {ok:true,auditRecorded:false,outboxRecorded:true,counts};
  return {ok:true,auditRecorded:true,outboxRecorded:true,counts};
 }});
 assert.equal((await scheduler.enqueueDue()).queued,0);
 clock=new Date('2026-12-14T13:05:00Z');
 assert.equal((await scheduler.enqueueDue()).queued,1);
 assert.equal((await scheduler.enqueueDue()).queued,0);
 assert.deepEqual(await scheduler.runOne(),{status:'retry_scheduled',attempts:1,code:'RECEIPT_UNCONFIRMED'});
 assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_native.fixture_work')).rows[0].n,0);
 assert.equal((await scheduler.runOne()).status,'idle');
 clock=new Date('2026-12-14T13:10:00Z');failure=false;
 assert.deepEqual(await scheduler.runOne(),{status:'succeeded',counts});
 assert.equal((await scheduler.runOne()).status,'idle');assert.equal(invocations,2);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_native.fixture_work')).rows[0].n,1);
 const saved=(await db.query('SELECT status,attempts,result FROM nextos_native.daily_maintenance_job')).rows[0];
 assert.equal(saved.status,'succeeded');assert.equal(saved.attempts,2);assert.deepEqual(saved.result,counts);
});
test('five failed attempts block durable job and disabled gate never executes',async t=>{
 const engine=new PGlite();t.after(()=>engine.close());
 const db={async query(sql,args){const r=await engine.query(sql,args);return {...r,rowCount:r.affectedRows??r.rows.length};}};
 await engine.exec("CREATE SCHEMA nextos_native; CREATE TABLE nextos_native.operational_company(company_id text PRIMARY KEY,payload jsonb NOT NULL,read_ready boolean NOT NULL);");
 await engine.exec(await readFile(new URL('./native-daily-scheduler-schema.sql',import.meta.url),'utf8'));
 await db.query("INSERT INTO nextos_native.operational_company VALUES ('a',$1::jsonb,true)",[JSON.stringify({status:'ativa',arquivado:false})]);
 await db.query("INSERT INTO nextos_native.daily_maintenance_gate VALUES ('a',true)");
 let clock=new Date('2026-12-14T13:05:00Z');
 const tx=async fn=>{await db.query('BEGIN');try{const v=await fn(db);await db.query('COMMIT');return v;}catch(e){await db.query('ROLLBACK');throw e;}};
 const scheduler=createDailyMaintenanceScheduler({withTransaction:tx,now:()=>clock,maintenance:async()=>{throw Error('synthetic failure');}});
 await scheduler.enqueueDue();
 await db.query('UPDATE nextos_native.daily_maintenance_gate SET enabled=false');
 assert.equal((await scheduler.runOne()).status,'idle');
 await db.query('UPDATE nextos_native.daily_maintenance_gate SET enabled=true');
 for(let i=1;i<=5;i++){
  assert.deepEqual(await scheduler.runOne(),{status:i===5?'blocked':'retry_scheduled',attempts:i,code:'MAINTENANCE_FAILED'});
  clock=new Date(clock.getTime()+3600000);
 }
 assert.equal((await scheduler.runOne()).status,'idle');
 assert.equal((await db.query('SELECT status FROM nextos_native.daily_maintenance_job')).rows[0].status,'blocked');
});
