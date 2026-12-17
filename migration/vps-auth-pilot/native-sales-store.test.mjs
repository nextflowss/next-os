import assert from 'node:assert/strict';
import test from 'node:test';
import {createNativeSalesStore,salesEmailKey} from './native-sales-store.mjs';

const key=new Uint8Array(32).fill(1);
const checkoutId='1'.repeat(32), activationHash='a'.repeat(64);
const email='admin@example.test', priceId='price_Test';
const reserve={checkoutId,activationHash,priceId,email,plan:'start',adminName:'Admin Teste',companyName:'Empresa Teste'};
const fresh=new Date();
const row={checkout_id:checkoutId,stripe_session_id:'cs_test_Alpha',stripe_subscription_id:'sub_Alpha',
 stripe_customer_id:'cus_Alpha',plan:'start',price_id:priceId,status:'checkout_criado',revision:2,risk_hold:false,
 created_at:fresh,admin_email:email,admin_name:reserve.adminName,company_name:reserve.companyName,activation_hash:activationHash};
const later=Math.floor(Date.now()/1000)+86400;
const activate={eventId:'evt_A',checkoutId,expectedRevision:2,type:'invoice.paid',sessionId:row.stripe_session_id,
 subscriptionId:row.stripe_subscription_id,customerId:row.stripe_customer_id,priceId,status:'active',
 paidThrough:later,trialEnd:null,cancelAtPeriodEnd:false};
const gate=[/SELECT legacy_reconciled/, [{legacy_reconciled:true}]];
const open=[/native_email_occupied/, [{occupied:false}]];
const existing=[/FOR UPDATE/, [row]];
const unknownEvent=[/SELECT checkout_id,event_type/, []];
const log=[/INSERT INTO nextos_sales.stripe_event/, [{event_id:'evt_A'}]];
const insert=[/INSERT INTO nextos_sales.checkout/, []];
const resultRows=rows=>({rows});
function setup(steps,options={}) {
 const history=[];
 const query=async(sql,params=[])=>{
  history.push({sql,params});
  if(sql==='BEGIN'||sql==='COMMIT'||sql==='ROLLBACK'||sql.startsWith('SET LOCAL'))return resultRows([]);
  const expected=steps.shift();
  assert.ok(expected,sql);assert.match(sql,expected[0]);
  if(expected[1] instanceof Error)throw expected[1];
  expected[2]?.(params);
  return resultRows(expected[1]);
 };
 const db={query,connect:async()=>({query,release:()=>{}})};
 return {store:createNativeSalesStore(db,{emailKey:key,...options}),history,assertDone:()=>assert.equal(steps.length,0)};
}

test('uses a domain-separated keyed digest of normalized email',()=>{
 assert.match(salesEmailKey(email,key),/^[a-f0-9]{64}$/);
 assert.notEqual(salesEmailKey(email,key),salesEmailKey(email,new Uint8Array(32).fill(3)));
 assert.throws(()=>salesEmailKey(email.toUpperCase(),key),{code:'sales_unavailable'});
});

test('unreconciled cutover gate prevents reservation and rolls back before any write',async()=>{
 const t=setup([[/SELECT legacy_reconciled/,[{legacy_reconciled:false}]]]);
 await assert.rejects(t.store.reserveCheckout(reserve),{code:'sales_unavailable'});
 assert.equal(t.history.at(-1).sql,'ROLLBACK'); t.assertDone();
});
test('native or legacy email collision produces one generic conflict',async()=>{
 const t=setup([gate,[/native_email_occupied/,[{occupied:true}],([h,e])=>{
  assert.match(h,/^[a-f0-9]{64}$/);assert.equal(e,email);
 }]]);
 await assert.rejects(t.store.reserveCheckout(reserve),{code:'checkout_conflict'}); t.assertDone();
});
test('one durable intent binds server-selected plan and price without persisting public token',async()=>{
 const t=setup([gate,open,[insert[0],[{...row,stripe_session_id:null}],params=>{
   assert.deepEqual(params,[checkoutId,'start',email,salesEmailKey(email,key),'Admin Teste','Empresa Teste',priceId,activationHash]);
 }]]);
 const out=await t.store.reserveCheckout(reserve);
 assert.equal(out.checkoutId,checkoutId);assert.equal(out.createdAt,+fresh);assert.equal(out.sessionId,null);
 assert.equal(out.activationHash,undefined);assert.equal(out.email,undefined);
 assert.equal(t.history.at(-1).sql,'COMMIT');t.assertDone();
});
test('stable retry differs from submitting a changed purchase using an existing nonce',async()=>{
 let t=setup([gate,open,insert,[/SELECT checkout_id,plan/,[row]]]);
 assert.equal((await t.store.reserveCheckout(reserve)).sessionId,row.stripe_session_id); t.assertDone();
 t=setup([gate,open,insert,[/SELECT checkout_id,plan/,[row]]]);
 await assert.rejects(t.store.reserveCheckout({...reserve,companyName:'Empresa Outra'}),{code:'checkout_conflict'});
 t.assertDone();
});
test('aged ambiguous intent is not retried past provider idempotency',async()=>{
 const old={...row,stripe_session_id:null,created_at:new Date(Date.now()-23*60*60*1000)};
 const t=setup([gate,open,insert,[/SELECT checkout_id,plan/,[old]]]);
 await assert.rejects(t.store.reserveCheckout(reserve),{code:'sales_unavailable'});t.assertDone();
});
test('new nonce collision normalizes unique-index error without sending detail',async()=>{
 const t=setup([gate,open,[insert[0],Object.assign(new Error('PII would be here'),{code:'23505'})]]);
 await assert.rejects(t.store.reserveCheckout(reserve),{message:'checkout_conflict'});t.assertDone();
});
test('attach is idempotent for original session and never reassigns a bound Stripe session',async()=>{
 let t=setup([[/UPDATE nextos_sales.checkout/,[{checkout_id:checkoutId}]]]);
 await t.store.attachSession(checkoutId,{sessionId:row.stripe_session_id});t.assertDone();
 t=setup([[/UPDATE nextos_sales.checkout/,[]],[/WHERE checkout_id=\$1/,[row]]]);
 await t.store.attachSession(checkoutId,{sessionId:row.stripe_session_id});t.assertDone();
 t=setup([[/UPDATE nextos_sales.checkout/,[]],[/WHERE checkout_id=\$1/,[row]]]);
 await assert.rejects(t.store.attachSession(checkoutId,{sessionId:'cs_test_Other'}),{code:'checkout_conflict'});t.assertDone();
});
test('status masks email and billing evidence alone never enables access',async()=>{
 const t=setup([[/FROM nextos_sales.checkout WHERE stripe_session_id/,[{...row,status:'active',paid_through:new Date(later*1000)}]]]);
 const out=await t.store.readStatus({sessionId:row.stripe_session_id,activationHash});
 assert.deepEqual(out,{status:'incompleta',plano:'start',empresaCriada:false,provisionado:false,ativacaoDisponivel:false,adminEmailMasked:'ad***@example.test'});
 t.assertDone();
});
test('wrong, expired or unprovided proof cannot consult provisioner or reveal status',async()=>{
 const refuse=()=>assert.fail('must not consult provisioning');
 let t=setup([[/FROM nextos_sales.checkout WHERE stripe_session_id/,[row]]],{readProvisioned:refuse});
 assert.equal(await t.store.readStatus({sessionId:row.stripe_session_id,activationHash:'b'.repeat(64)}),null);t.assertDone();
 t=setup([[/FROM nextos_sales.checkout WHERE stripe_session_id/,[{...row,created_at:new Date(Date.now()-11*86400000)}]]],{readProvisioned:refuse});
 assert.equal(await t.store.readStatus({sessionId:row.stripe_session_id,activationHash}),null);t.assertDone();
});
test('activation requires authoritative provisioner plus current trial or paid period; held means pending',async()=>{
 const future={...row,status:'active',paid_through:new Date(later*1000)};
 let t=setup([[/FROM nextos_sales.checkout WHERE stripe_session_id/,[future]]],{readProvisioned:async id=>id===checkoutId});
 assert.equal((await t.store.readStatus({sessionId:row.stripe_session_id,activationHash})).status,'ativa');t.assertDone();
 for(const inactive of [{...future,risk_hold:true},{...future,paid_through:null},{...future,paid_through:new Date(Date.now()-1000)}]){
  t=setup([[/FROM nextos_sales.checkout WHERE stripe_session_id/,[inactive]]],{readProvisioned:()=>assert.fail('should not grant')});
  assert.equal((await t.store.readStatus({sessionId:row.stripe_session_id,activationHash})).provisionado,false);t.assertDone();
 }
});
test('pending claim requires configured trusted activation capability and a live trial',async()=>{
 const trial={...row,status:'trialing',trial_end:new Date(later*1000)};
 const t=setup([[/FROM nextos_sales.checkout WHERE stripe_session_id/,[trial]]],{
  readActivationAvailable:async id=>id===checkoutId
 });
 const out=await t.store.readStatus({sessionId:row.stripe_session_id,activationHash});
 assert.equal(out.provisionado,false);assert.equal(out.ativacaoDisponivel,true);t.assertDone();
});
test('stale provider snapshots request a retry without acknowledging event',async()=>{
 const t=setup([existing,unknownEvent]);
 assert.equal(await t.store.applyStripeEvent({...activate,expectedRevision:1}),'retry');t.assertDone();
});
test('exact duplicate is acknowledged; same event ID cannot cross checkout boundaries',async()=>{
 let t=setup([existing,[unknownEvent[0],[{checkout_id:checkoutId,event_type:activate.type}]]]);
 assert.equal(await t.store.applyStripeEvent(activate),'duplicate');t.assertDone();
 t=setup([existing,[unknownEvent[0],[{checkout_id:'2'.repeat(32),event_type:activate.type}]]]);
 await assert.rejects(t.store.applyStripeEvent(activate),{code:'stripe_binding_conflict'});t.assertDone();
});
test('provider IDs are immutable after attachment; different price or customer is rejected before logging',async()=>{
 for(const change of [{customerId:'cus_Other'},{priceId:'price_Other'},{sessionId:'cs_test_Other'},{subscriptionId:'sub_Other'}]){
  const t=setup([existing,unknownEvent]);
  await assert.rejects(t.store.applyStripeEvent({...activate,...change}),{code:'stripe_binding_conflict'});t.assertDone();
 }
});
test('verified paid period and event receipt commit together',async()=>{
 const t=setup([existing,unknownEvent,log,[/UPDATE nextos_sales.checkout/,[],params=>{
  assert.deepEqual(params,[checkoutId,row.stripe_session_id,row.stripe_subscription_id,
   row.stripe_customer_id,'active',null,later,false,false]);
 }]]);
 assert.equal(await t.store.applyStripeEvent(activate),'applied');
 assert.equal(t.history.at(-1).sql,'COMMIT');t.assertDone();
});
test('late active cannot resurrect terminal state or clear a risk review',async()=>{
 const t=setup([[/FOR UPDATE/,[{...row,status:'canceled',risk_hold:true}]],unknownEvent,log,
   [/UPDATE nextos_sales.checkout/,[],p=>{assert.equal(p[4],'canceled');assert.equal(p[6],null);assert.equal(p[8],true);} ]]);
 assert.equal(await t.store.applyStripeEvent(activate),'applied');t.assertDone();
});
test('risk event requires explicit durable hold; malformed trial/expired states do not reach DB',async()=>{
 const t=setup([]);
 await assert.rejects(t.store.applyStripeEvent({...activate,type:'charge.refunded'}),{code:'stripe_event_invalid'});
 await assert.rejects(t.store.applyStripeEvent({...activate,status:'expired',type:'checkout.session.expired'}),{code:'stripe_event_invalid'});
 await assert.rejects(t.store.applyStripeEvent({...activate,status:'trialing',paidThrough:null}),{code:'stripe_event_invalid'});
 t.assertDone();
});
