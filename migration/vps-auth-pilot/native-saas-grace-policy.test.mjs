import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateNativeSaasAccess,saasGraceSeconds} from './native-saas-grace-policy.mjs';

const end=1780000000,day=86400,sub='sub_fixture',customer='cus_fixture';
const item=(changes={})=>({id:'in_month',subscriptionId:sub,customerId:customer,currency:'brl',status:'open',amountDue:12700,
 amountRemaining:12700,amountPaid:0,dueAt:null,firstAttemptAt:end,paymentConfirmed:false,...changes});
const settled=(changes={})=>item({status:'paid',amountRemaining:0,amountPaid:12700,paymentConfirmed:true,...changes});
function evaluate({now=end,billingHold=false,invoices=[item()],snapshot={},previousAnchors={}}={}){
 return evaluateNativeSaasAccess({now,billingHold,previousAnchors,snapshot:{checkedAt:now,complete:true,subscriptionId:sub,
  customerId:customer,status:'past_due',riskHold:false,trialEnd:end,paidThrough:null,paidInvoiceId:null,invoices,...snapshot}});
}
test('free trial does not require fee or first paid invoice, but zero invoice cannot extend the trial',()=>{
 const zero=settled({amountDue:0,amountPaid:0,firstAttemptAt:null,paymentConfirmed:false});
 const snap={status:'trialing',paidInvoiceId:zero.id,paidThrough:end+30*day};
 assert.equal(evaluate({now:end-1,invoices:[zero],snapshot:snap}).operationsAllowed,true);
 assert.equal(evaluate({invoices:[zero],snapshot:snap}).operationsAllowed,false);
 assert.equal(evaluate({invoices:[zero],snapshot:{...snap,status:'active'}}).operationsAllowed,false);
});
test('after trial first due or first verified attempted automatic charge counts exactly seven days',()=>{
 assert.equal(saasGraceSeconds,604800);
 const at=end+2*day;
 for(const debit of [item({dueAt:at,firstAttemptAt:end}),item({firstAttemptAt:at})]){
  const grace=evaluate({now:at+saasGraceSeconds-1,invoices:[debit]});
  assert.equal(grace.state,'grace');assert.equal(grace.operationsAllowed,true);assert.equal(grace.cutoffAt,at+saasGraceSeconds);
  const denied=evaluate({now:at+saasGraceSeconds,invoices:[debit]});
  assert.equal(denied.operationsAllowed,false);assert.equal(denied.state,'billing_hold');assert.equal(denied.cutoffAt,grace.cutoffAt);
 }
});
test('retry, revised due date and duplicate delivery cannot postpone a stored anchor',()=>{
 const first=evaluate({now:end+1});
 const renewed=item({dueAt:end+4*day,firstAttemptAt:end+day});
 const after=evaluate({now:end+7*day,invoices:[renewed],previousAnchors:first.anchors});
 assert.equal(after.state,'billing_hold');assert.deepEqual(after.anchors,first.anchors);
 assert.deepEqual(evaluate({now:end+7*day,invoices:[renewed],previousAnchors:after.anchors}),after);
});
test('oldest applicable debt keeps the workspace closed and a paid invoice does not erase other debts',()=>{
 const paid=settled(),early=item({id:'in_early',firstAttemptAt:end-14*day}),later=item({id:'in_later'});
 const provider={status:'active',paidInvoiceId:paid.id,paidThrough:end+30*day};
 const denied=evaluate({billingHold:true,invoices:[paid,later,early],snapshot:provider});
 assert.equal(denied.state,'billing_hold');assert.equal(denied.cutoffAt,end-7*day);assert.equal(denied.canClearBillingHold,false);
 const recent=evaluate({billingHold:true,invoices:[paid,later],snapshot:provider});
 assert.equal(recent.state,'grace');assert.equal(recent.operationsAllowed,false);assert.equal(recent.canClearBillingHold,false);
 const upcoming=evaluate({billingHold:true,invoices:[paid,item({id:'in_future',dueAt:end+day,firstAttemptAt:null})],snapshot:provider});
 assert.equal(upcoming.canClearBillingHold,false);
});
test('clearing a billing hold needs a current qualifying paid period and complete Stripe reconciliation',()=>{
 const paid=settled();const provider={status:'active',paidInvoiceId:paid.id,paidThrough:end+30*day};
 const recovered=evaluate({billingHold:true,invoices:[paid],snapshot:provider});
 assert.equal(recovered.state,'paid');assert.equal(recovered.canClearBillingHold,true);assert.equal(recovered.operationsAllowed,false);
 assert.equal(evaluate({invoices:[paid],snapshot:provider}).operationsAllowed,true);
 for(const [snapshot,inv] of [[{...provider,complete:false},paid],[{...provider,checkedAt:end-301},paid],
  [{...provider,riskHold:true},paid],[{...provider,status:'canceled'},paid],[provider,settled({paymentConfirmed:false})],
  [provider,settled({customerId:'cus_other'})],[provider,settled({subscriptionId:'sub_other'})]]){
  const bad=evaluate({billingHold:true,invoices:[inv],snapshot});
  assert.equal(bad.canClearBillingHold,false);assert.equal(bad.operationsAllowed,false);
 }
});
test('a missing anchor, duplicated observations or written-off debt cannot impersonate a recovered payment',()=>{
 for(const list of [[item({firstAttemptAt:null})],[item(),item()],[item({status:'uncollectible',firstAttemptAt:end-8*day,amountRemaining:0})]]){
  const r=evaluate({invoices:list});assert.equal(r.operationsAllowed,false);assert.equal(r.canClearBillingHold,false);
 }
});
