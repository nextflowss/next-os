import {isStripeId} from './native-sales-stripe.mjs';

export const saasGraceSeconds = 7 * 24 * 60 * 60;
const subscriptions=new Set(['trialing','active','past_due','unpaid','paused','canceled','incomplete','incomplete_expired']);
const invoices=new Set(['draft','open','paid','void','uncollectible']);
const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const epoch=x=>Number.isSafeInteger(x)&&x>0&&x<=253402300799;
const optionalEpoch=x=>x===null||epoch(x);
const cents=x=>Number.isSafeInteger(x)&&x>=0;

function decision(state,changes={}){
 return {state,operationsAllowed:false,canClearBillingHold:false,cutoffAt:null,anchors:{},...changes};
}

// Internal, pure decision only. Inputs must come from a verified and complete
// Stripe reconciliation, never a redirect, UI request, or an event payload
// alone. Persist returned anchors with an atomic minimum, never last-write.
export function evaluateNativeSaasAccess({now,billingHold,snapshot,previousAnchors={}}={}){
 if(!epoch(now)||typeof billingHold!=='boolean'||!plain(snapshot)||!plain(previousAnchors)||
  snapshot.complete!==true||!epoch(snapshot.checkedAt)||snapshot.checkedAt>now||now-snapshot.checkedAt>300||
  !isStripeId(snapshot.subscriptionId,'subscription')||!isStripeId(snapshot.customerId,'customer')||
  !subscriptions.has(snapshot.status)||typeof snapshot.riskHold!=='boolean'||
  !optionalEpoch(snapshot.trialEnd)||!optionalEpoch(snapshot.paidThrough)||
  !(snapshot.paidInvoiceId===null||isStripeId(snapshot.paidInvoiceId,'invoice'))||
  !Array.isArray(snapshot.invoices)||snapshot.invoices.length>250||
  Object.keys(previousAnchors).length>250||Object.entries(previousAnchors).some(([id,at])=>!isStripeId(id,'invoice')||!epoch(at)||at>now))
  return decision('unverified');
 if(snapshot.riskHold)return decision('risk_hold');
 if(['paused','canceled','incomplete','incomplete_expired'].includes(snapshot.status))return decision('subscription_unavailable');

 const anchors={},seen=new Set();
 let hasBalance=false,confirmedCurrentPeriod=false,unanchored=false;
 for(const invoice of snapshot.invoices){
  if(!plain(invoice)||!isStripeId(invoice.id,'invoice')||seen.has(invoice.id)||
   invoice.subscriptionId!==snapshot.subscriptionId||invoice.customerId!==snapshot.customerId||
   invoice.currency!=='brl'||!invoices.has(invoice.status)||!cents(invoice.amountDue)||
   !cents(invoice.amountRemaining)||!cents(invoice.amountPaid)||!optionalEpoch(invoice.dueAt)||
   !optionalEpoch(invoice.firstAttemptAt)||(invoice.firstAttemptAt!==null&&invoice.firstAttemptAt>snapshot.checkedAt)||
   typeof invoice.paymentConfirmed!=='boolean')return decision('unverified');
  seen.add(invoice.id);
  if(invoice.id===snapshot.paidInvoiceId&&invoice.status==='paid'&&invoice.amountDue>0&&invoice.amountPaid>0&&
   invoice.amountRemaining===0&&invoice.paymentConfirmed===true)confirmedCurrentPeriod=true;
  const applicable=(invoice.status==='open'&&invoice.amountRemaining>0)||(invoice.status==='uncollectible'&&invoice.amountDue>0);
  if(!applicable)continue;
  hasBalance=true;
  // Invoice due date is authoritative; without it use the first verified
  // charge attempt. A previously anchored debt cannot be postponed.
  const current=invoice.dueAt??invoice.firstAttemptAt;
  const previous=Object.hasOwn(previousAnchors,invoice.id)?previousAnchors[invoice.id]:null;
  const anchor=current===null?previous:(previous===null?current:Math.min(previous,current));
  if(anchor===null){unanchored=true;continue;}
  if(anchor<=now)anchors[invoice.id]=anchor;
 }
 const points=Object.values(anchors);
 if(points.length){
  const cutoffAt=Math.min(...points)+saasGraceSeconds;
  if(now>=cutoffAt)return decision('billing_hold',{cutoffAt,anchors});
  if(unanchored)return decision('unverified',{anchors});
  return decision('grace',{operationsAllowed:!billingHold,cutoffAt,anchors});
 }
 if(unanchored)return decision('unverified');
 if(snapshot.status==='trialing'&&snapshot.trialEnd!==null&&snapshot.trialEnd>now)
  return decision('trial',{operationsAllowed:!billingHold});
 if(snapshot.status==='active'&&confirmedCurrentPeriod&&snapshot.paidThrough!==null&&snapshot.paidThrough>now)
  return decision('paid',{operationsAllowed:!billingHold,canClearBillingHold:billingHold&&!hasBalance});
 return decision('unverified');
}
