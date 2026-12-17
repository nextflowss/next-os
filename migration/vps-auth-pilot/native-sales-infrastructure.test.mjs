import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {parsePrivateSettings} from './native-private-runtime.mjs';
import {postgresSocialState} from './native-social-state.mjs';
import {createNativeSalesRateLimit} from './native-sales-rate-limit.mjs';
const sql=name=>readFile(new URL(name,import.meta.url),'utf8');

test('commercial serving is opt-in only in a sales migration database',()=>{
 assert.throws(()=>parsePrivateSettings({database:'nextos',port:18443,salesSandbox:true}));
 assert.throws(()=>parsePrivateSettings({database:'nextos_migration_p0_dec16',port:18443,salesSandbox:true}));
 assert.throws(()=>parsePrivateSettings({database:'nextos_migration_sales_fixture',port:18443,salesSandbox:'true'}));
 assert.equal(parsePrivateSettings({database:'nextos_migration_sales_fixture',port:18443,salesSandbox:true}).salesSandbox,true);
 assert.equal(parsePrivateSettings({database:'nextos',port:18443}).salesSandbox,undefined);
 const combined={database:'nextos_migration_sales_fixture',port:18443,salesSandbox:true,portalPdfs:true,portalPdfVersions:true};
 assert.deepEqual(parsePrivateSettings(combined),{...combined,firstAccess:false});
 assert.throws(()=>parsePrivateSettings({...combined,portalPdfs:false}));
 assert.throws(()=>parsePrivateSettings({...combined,database:'nextos'}));
});

test('PostgreSQL executes one-use buyer OAuth state and isolates it from normal staff OAuth',async()=>{
 const db=new PGlite();
 try{
  await db.exec('CREATE SCHEMA nextos_auth');
  for(const file of ['native-social-schema.sql','native-staff-enrollment-flow-upgrade.sql','native-sales-social-state.sql'])await db.exec(await sql(file));
  const pg={query:async(...args)=>{const r=await db.query(...args);return {...r,rowCount:r.rows.length};}};
  const store=postgresSocialState(pg,{checkoutEnabled:true,enrollmentEnabled:true});
  const base={provider:'google',stateHash:'a'.repeat(64),browserHash:'b'.repeat(64),nonceHash:'c'.repeat(64),verifier:'d'.repeat(43),previousSessionHash:null};
  const checkout={sessionId:'cs_test_Fixture',activationHash:'5'.repeat(64)};
  const consume=(extra={})=>store.consume({...base,...extra});
  assert.equal(await store.start({...base,checkout}),true);
  assert.equal(await consume({browserHash:'6'.repeat(64)}),null);
  assert.deepEqual((await consume()).checkout,checkout);
  assert.equal(await consume(),null);
  assert.equal(await store.start({...base,enrollment:{hash:'7'.repeat(64),company:'existing-one'}}),true);
  const staff=await consume();assert.equal(staff.checkout,undefined);assert.equal(staff.enrollment.company,'existing-one');
  assert.equal(await store.start(base),true);
  const regular=await consume();assert.equal(regular.checkout,undefined);assert.equal(regular.enrollment,undefined);
 }finally{await db.close();}
});

test('PostgreSQL persists a bounded rate decision without exposing raw buckets to the runtime',async()=>{
 const db=new PGlite();
 try{
  await db.exec('CREATE SCHEMA nextos_sales; REVOKE ALL ON SCHEMA nextos_sales FROM PUBLIC; CREATE ROLE nextos_app_sales; GRANT USAGE ON SCHEMA nextos_sales TO nextos_app_sales');
  await db.exec(await sql('native-sales-rate-limit.sql'));
  await db.exec('SET ROLE nextos_app_sales');
  const limit=createNativeSalesRateLimit(db), input={kind:'start',key:'a'.repeat(64)};
  const verdict=await db.query("SELECT count(*) FILTER (WHERE nextos_sales.take_checkout_bucket('start',repeat('a',64)))::int AS admitted FROM generate_series(1,13)");
  assert.equal(verdict.rows[0].admitted,12);
  assert.equal(await limit({kind:'status',key:'b'.repeat(64)}),true);
  assert.equal(await limit({kind:'start',key:'c'.repeat(64)}),true);
  await assert.rejects(db.query('SELECT * FROM nextos_sales.checkout_rate_bucket'),/permission denied/);
  await assert.rejects(db.query('TRUNCATE nextos_sales.checkout_rate_bucket'),/permission denied/);
 }finally{await db.close();}
});
