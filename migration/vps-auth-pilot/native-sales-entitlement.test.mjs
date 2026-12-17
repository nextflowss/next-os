import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {PLAN_MAX_MODULES,PLAN_USER_LIMITS} from '../../base44/shared/nextos-access.ts';
import {createNativeSalesEnrollment,createNativeSalesProvisionedRead,createNativeSalesActivationRead} from './native-sales-entitlement.mjs';

const file=name=>readFile(new URL(name,import.meta.url),'utf8');
const provider='https://accounts.google.com';
const base={issuer:provider};
const roleEnroll='nextos_app_sales_enroll',roleSales='nextos_app_sales';
const approvedStaffCaps=Object.freeze({start:3,business:10,pro:20,pro_max:40});

test('adapter does not query database for malformed Google proof or ID and requires strict booleans',async()=>{
 const calls=[];
 const pool={async query(q,p){calls.push([q,p]);return {rows:[{redeemed:'true',provisioned:'true'}]};}};
 const claim=createNativeSalesEnrollment({pool}), check=createNativeSalesProvisionedRead({pool});
 const proof={...base,sessionId:'cs_test_ABC',activationHash:'b'.repeat(64),subject:'subject-1',verifiedEmail:'Owner@example.invalid'};
 assert.equal(await claim({...proof,issuer:'https://bad.example'}),false);
 assert.equal(await claim({...proof,verifiedEmail:'bad'}),false);
 assert.equal(await claim({...proof,subject:'bad subject'}),false);
 assert.equal(await claim({...proof,activationHash:'b'}),false);
 assert.equal(await claim({...proof,sessionId:'not-stripe'}),false);
 assert.equal(await check('bad'),false);
 assert.equal(calls.length,0);
 assert.equal(await claim(proof),false);
 assert.equal(calls[0][1][4],'owner@example.invalid');
 assert.equal(await check('a'.repeat(32)),false);
});

async function exercise(t){
 const seed=new PGlite(); await seed.exec('CREATE DATABASE nextos_migration_salesci');
 const dump=await seed.dumpDataDir(); await seed.close();
 const db=new PGlite({loadDataDir:dump,database:'nextos_migration_salesci'});
 t.after(()=>db.close());
 await db.exec('CREATE SCHEMA nextos_native;');
 for(const sql of ['schema.sql','staff-federated-schema.sql','native-social-schema.sql','native-operational-schema.sql','native-sales-schema.sql','native-sales-entitlement.sql'])
   await db.exec(await file(sql));
 await db.exec('CREATE ROLE nextos_app_sales_enroll NOINHERIT;CREATE ROLE nextos_app_sales NOINHERIT;CREATE ROLE qa_public NOINHERIT');
 await db.exec(await file('native-sales-entitlement-grants.sql'));
 assert.equal((await db.query('SELECT current_database()')).rows[0].current_database,'nextos_migration_salesci');
 const role=(r)=>({async query(q,args){return db.transaction(async tx=>{await tx.exec('SET LOCAL ROLE '+r);return tx.query(q,args);});}});
 const claim=createNativeSalesEnrollment({pool:role(roleEnroll)}), check=createNativeSalesProvisionedRead({pool:role(roleSales)});
 const activationReady=createNativeSalesActivationRead({pool:role(roleSales)});
 return {db,role,claim,check,activationReady};
}

test('postgres transaction: gates, verified buyer, launch-plan parity, idempotency, foreign scope, lapse and privileges',async t=>{
 const {db,role,claim,check,activationReady}=await exercise(t);
 const add=async (key, plan, status='trialing')=>{
 const id=key.repeat(32), sessionId='cs_test_'+key, activationHash=key.repeat(64);
 await db.query(`INSERT INTO nextos_sales.checkout(checkout_id,plan,admin_email,admin_name,company_name,email_key,price_id,activation_hash,
    stripe_session_id,stripe_customer_id,stripe_subscription_id,status,trial_end,paid_through)
    VALUES ($1,$2,$3,'Buyer','New tenant',$4,'price_Test123',$4,$5,$6,$7,$8,now()+interval '1 day',NULL)`,
    [id,plan,key+'@example.invalid',activationHash,sessionId,'cus_'+key,'sub_'+key,status]);
 return {id,...base,sessionId,activationHash,subject:'subject_'+key,verifiedEmail:key+'@example.invalid'};
 };
 const checkout=await add('a','start');
 assert.equal(await claim(checkout),false);
 assert.equal(await check(checkout.id),false);
 assert.equal(await activationReady(checkout.id),false);
 await db.exec('UPDATE nextos_sales.cutover_gate SET legacy_reconciled=true');
 assert.equal(await claim(checkout),false);
 await db.exec('UPDATE nextos_sales.workspace_activation_gate SET authorization_ready=true');
 assert.equal(await claim({...checkout,verifiedEmail:'someone@example.invalid'}),false);
 assert.equal(await claim({...checkout,activationHash:'f'.repeat(64)}),false);
 assert.equal(await claim({...checkout,sessionId:'cs_test_unknown'}),false);
 assert.equal(await activationReady(checkout.id),true);
 assert.equal(await claim(checkout),true);
 assert.equal(await activationReady(checkout.id),false);
 assert.equal(await check(checkout.id),true);
 assert.equal(await claim(checkout),true);
 assert.equal(await claim({...checkout,subject:'unrelated_subject'}),false);
 const existing=await add('b','business');
 assert.equal(await claim({...existing,subject:checkout.subject}),false);
 assert.equal(await claim(existing),true);
 const anotherAdmin=await add('c','pro');
 await db.query("INSERT INTO nextos_auth.identity(id,email,enabled) VALUES('already-existing',$1,true)",[anotherAdmin.verifiedEmail]);
 assert.equal(await claim(anotherAdmin),false);
 assert.equal(await activationReady(anotherAdmin.id),false);
 const activeButUnpaid=await add('d','pro_max','active');
 assert.equal(await claim(activeButUnpaid),false);
 await db.query("UPDATE nextos_sales.checkout SET paid_through=now()+interval '1 day' WHERE checkout_id=$1",[activeButUnpaid.id]);
 assert.equal(await claim(activeButUnpaid),true);
 const pro=await add('e','pro');
 assert.equal(await claim(pro),true);
 const expired=await add('f','start');
 await db.query("UPDATE nextos_sales.checkout SET trial_end=now()-interval '1 second' WHERE checkout_id=$1",[expired.id]);
 assert.equal(await activationReady(expired.id),false);
 assert.equal(await claim(expired),false);
 const rows=(await db.query(`SELECT e.company_id,e.seat_limit,e.reserved_staff,c.payload AS company,p.payload AS profile,b.plan
   FROM nextos_sales.workspace_entitlement e JOIN nextos_sales.checkout b USING(checkout_id)
   JOIN nextos_native.operational_company c USING(company_id)
   JOIN nextos_native.operational_profile p ON p.company_id=e.company_id AND p.identity_id=e.identity_id
   ORDER BY b.plan`)).rows;
 assert.equal(rows.length,4);
 for(const {plan,company,profile,seat_limit,reserved_staff} of rows){
   assert.deepEqual([...profile.modulos_habilitados].sort(),[...PLAN_MAX_MODULES[plan]].sort());
   assert.equal(company.limite_usuarios,approvedStaffCaps[plan]);
   assert.equal(seat_limit,approvedStaffCaps[plan]);
   assert.equal(reserved_staff,1);
   assert.equal(company.is_plataforma,false);
   assert.equal(profile.papel,'admin');
   assert.equal(profile.empresa_id,company.id);
 }
 // Capacity is a PostgreSQL write invariant, even before Google first access.
 // Existing (unmanaged) workspaces and legacy plan policy are not rewritten.
 assert.deepEqual(PLAN_USER_LIMITS,{interno:500,start:2,business:5,pro:15,pro_max:30});
 const seats=async companyId=>(await db.query(
  'SELECT reserved_staff FROM nextos_sales.workspace_entitlement WHERE company_id=$1',[companyId])).rows[0]?.reserved_staff;
 const addSeat=(companyId,staff,enabled)=>db.query(
  "INSERT INTO nextos_auth.membership(identity_id,company_id,role,enabled) VALUES($1,$2,'operations',$3)",[staff,companyId,enabled]);
 const enableSeat=(companyId,staff,enabled)=>db.query(
  'UPDATE nextos_auth.membership SET enabled=$3 WHERE identity_id=$1 AND company_id=$2',[staff,companyId,enabled]);
 const capError=e=>e.code==='23514'&&/seat limit reached/.test(e.message);
 await db.exec(
  "INSERT INTO nextos_auth.identity(id,email,enabled) SELECT 'qa-seat-'||i,'qa-seat-'||i||'@example.invalid',true FROM generate_series(1,41) n(i)");
 for(const {plan,company_id:companyId} of rows){
   const cap=approvedStaffCaps[plan], spare='qa-seat-41';
   await db.query(
    "INSERT INTO nextos_auth.membership(identity_id,company_id,role,enabled) SELECT 'qa-seat-'||i,$1,'operations',true FROM generate_series(1,$2) n(i)",[companyId,cap-1]);
   assert.equal(await seats(companyId),cap);
   await assert.rejects(addSeat(companyId,spare,true),capError);
   assert.equal(await seats(companyId),cap);
   await addSeat(companyId,spare,false);
   await assert.rejects(enableSeat(companyId,spare,true),capError);
   assert.equal(await seats(companyId),cap);
   await enableSeat(companyId,'qa-seat-1',false);
   assert.equal(await seats(companyId),cap-1);
   await enableSeat(companyId,'qa-seat-1',false); // retry cannot release twice
   await enableSeat(companyId,spare,true);
   await enableSeat(companyId,spare,true); // retry cannot consume twice
   assert.equal(await seats(companyId),cap);
   await db.query('DELETE FROM nextos_auth.membership WHERE identity_id=$1 AND company_id=$2',[spare,companyId]);
   assert.equal(await seats(companyId),cap-1);
   await db.query(
    "INSERT INTO nextos_auth.membership(identity_id,company_id,role,enabled) VALUES('qa-seat-2',$1,'operations',true) ON CONFLICT DO NOTHING",[companyId]);
   assert.equal(await seats(companyId),cap-1);
   const counted=(await db.query(
    'SELECT count(*)::integer AS total FROM nextos_auth.membership WHERE company_id=$1 AND enabled',[companyId])).rows[0].total;
   assert.equal(await seats(companyId),counted);
 }
 // A full target rolls back both sides of a reassignment, not just the insert.
 const startTenant=rows.find(r=>r.plan==='start').company_id;
 const businessTenant=rows.find(r=>r.plan==='business').company_id;
 await enableSeat(businessTenant,'qa-seat-1',true);
 await addSeat(startTenant,'qa-seat-41',true);
 await assert.rejects(db.query(
  'UPDATE nextos_auth.membership SET company_id=$2 WHERE company_id=$1 AND identity_id=$3',
  [startTenant,businessTenant,'qa-seat-41']),capError);
 assert.equal(await seats(startTenant),3);
 assert.equal(await seats(businessTenant),10);
 assert.equal((await db.query(
  "SELECT company_id FROM nextos_auth.membership WHERE identity_id='qa-seat-41' AND enabled")).rows[0].company_id,startTenant);

 await db.exec(
  "INSERT INTO nextos_auth.membership(identity_id,company_id,role,enabled) SELECT 'qa-seat-'||i,'legacy-fixture','operations',true FROM generate_series(1,41) n(i)");
 assert.equal(await seats('legacy-fixture'),undefined);
 assert.equal((await db.query(
  "SELECT count(*)::integer AS total FROM nextos_auth.membership WHERE company_id='legacy-fixture' AND enabled")).rows[0].total,41);
 const set=async status=>db.query('UPDATE nextos_sales.checkout SET status=$2 WHERE checkout_id=$1',[activeButUnpaid.id,status]);
 const company=rows.find(r=>r.plan==='pro_max').company_id;
 const allows=async id=>(await db.query('SELECT nextos_sales.workspace_billing_allows_access($1) AS allowed',[id])).rows[0].allowed;
 assert.equal(await allows('unknown-manual-tenant'),null);
 assert.equal(await allows(company),true);
 for(const status of ['past_due','unpaid','paused','canceled']){
   await set(status);
   assert.equal(await allows(company),false);
   assert.equal(await check(activeButUnpaid.id),false);
   assert.equal(await claim(activeButUnpaid),false);
 }
 await set('active');
 await db.query("UPDATE nextos_sales.checkout SET paid_through=now()-interval '1 second' WHERE checkout_id=$1",[activeButUnpaid.id]);
 assert.equal(await allows(company),false);
 assert.equal(await check(activeButUnpaid.id),false);
 assert.equal(await allows(rows.find(r=>r.plan==='start').company_id),true);
 await db.query("UPDATE nextos_sales.checkout SET paid_through=now()+interval '1 day',risk_hold=true WHERE checkout_id=$1",[activeButUnpaid.id]);
 assert.equal(await allows(company),false);
 const proof=[checkout.sessionId,checkout.activationHash,checkout.issuer,checkout.subject,checkout.verifiedEmail];
 await assert.rejects(role(roleSales).query('SELECT nextos_sales.redeem_workspace_checkout($1,$2,$3,$4,$5)',proof),e=>e.code==='42501');
 await assert.rejects(role('qa_public').query('SELECT nextos_sales.workspace_provisioned($1)',[checkout.id]),e=>e.code==='42501');
 await assert.rejects(role(roleEnroll).query('SELECT admin_email FROM nextos_sales.checkout'),e=>e.code==='42501');
 await assert.rejects(role(roleEnroll).query('UPDATE nextos_sales.workspace_activation_gate SET authorization_ready=true'),e=>e.code==='42501');
});
