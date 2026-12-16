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
 const rows=(await db.query(`SELECT e.company_id,c.payload AS company,p.payload AS profile,b.plan
   FROM nextos_sales.workspace_entitlement e JOIN nextos_sales.checkout b USING(checkout_id)
   JOIN nextos_native.operational_company c USING(company_id)
   JOIN nextos_native.operational_profile p ON p.company_id=e.company_id AND p.identity_id=e.identity_id
   ORDER BY b.plan`)).rows;
 assert.equal(rows.length,4);
 for(const {plan,company,profile} of rows){
   assert.deepEqual([...profile.modulos_habilitados].sort(),[...PLAN_MAX_MODULES[plan]].sort());
   assert.equal(company.limite_usuarios,PLAN_USER_LIMITS[plan]);
   assert.equal(company.is_plataforma,false);
   assert.equal(profile.papel,'admin');
   assert.equal(profile.empresa_id,company.id);
 }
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
