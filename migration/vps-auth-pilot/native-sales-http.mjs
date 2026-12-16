import {createHash,createHmac} from 'node:crypto';
import {isIP} from 'node:net';
import {isStripeId,matchesNativeSession,matchesNativeSubscription,nativeSalesPlans,safeHostedCheckout,stripeSessionId,verifyStripeEvent} from './native-sales-stripe.mjs';

const startPath='/api/v1/public/checkout/start',statusPath='/api/v1/public/checkout/status',webhookPath='/api/v1/webhooks/stripe';
export const nativeSalesRoutes=new Set([startPath,statusPath,webhookPath]);
const sessionEvents=new Set(['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed','checkout.session.expired']);
const subscriptionEvents=new Set(['customer.subscription.created','customer.subscription.updated','customer.subscription.deleted','customer.subscription.paused','customer.subscription.resumed']);
const invoiceEvents=new Set(['invoice.paid','invoice.payment_failed','invoice.payment_action_required']);
const riskEvents=new Set(['charge.dispute.created','charge.refunded','radar.early_fraud_warning.created']);
const stripeStatuses=new Set(['trialing','active','past_due','unpaid','paused','canceled','incomplete','incomplete_expired']);
const tokenShape=/^[A-Za-z0-9_-]{43}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
 'Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",'Content-Type':'application/json; charset=utf-8'};
function reply(res,code,payload,extra={}){
 res.writeHead(code,{...headers,...extra});res.end(JSON.stringify(payload));
}
function bad(status,code){throw Object.assign(Error(code),{publicStatus:status,publicCode:code});}
function header(req,key){
 if(req.headersDistinct&&req.headersDistinct[key]?.length!==1)return null;
 const value=req.headers?.[key];
 return typeof value==='string'?value:null;
}
async function readBody(req,max){
 if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(header(req,'content-type')??'')||req.headers['content-encoding'])bad(415,'unsupported_media_type');
 const declared=header(req,'content-length');
 if(declared!==null&&(!/^\d{1,9}$/.test(declared)||Number(declared)>max))bad(413,'payload_too_large');
 let size=0;const chunks=[];
 for await(const item of req.iterator({destroyOnReturn:false})){
  size+=item.length;
  if(size>max)bad(413,'payload_too_large');
  chunks.push(item);
 }
 if(declared!==null&&size!==Number(declared))bad(400,'invalid_request');
 return Buffer.concat(chunks);
}
function plain(value,keys){
 return Boolean(value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k)&&typeof value[k]==='string'));
}
function parse(raw,keys){
 let value;
 try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}catch{bad(400,'invalid_request');}
 if(!plain(value,keys))bad(400,'invalid_request');
 return value;
}
const sha=value=>createHash('sha256').update(value).digest('hex');
function name(v,max){
 const value=v.trim().normalize('NFC');
 if(value.length<2||value.length>max||/[\u0000-\u001f\u007f-\u009f]/.test(value))bad(400,'invalid_request');
 return value;
}
function email(v){
 const value=v.trim().toLowerCase();
 if(value.length>254||!/[a-z0-9]/.test(value)||!(/^[A-Za-z0-9.!#$%&'*+/=?^_{}|~-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/).test(value))bad(400,'invalid_request');
 return value;
}
function invoiceSub(invoice){
 const subscription=invoice?.parent?.subscription_details?.subscription??invoice?.subscription;
 return isStripeId(subscription,'subscription')?subscription:null;
}
function nativeMetadata(o){
 return o?.metadata?.nextos_runtime==='native-sales-v1'&&isStripeId(o.metadata.nextos_checkout_id,'checkout')?o.metadata.nextos_checkout_id:null;
}
function recordMatched(value,id,livemode){
 return Boolean(value&&value.id===id&&value.livemode===livemode);
}
function paidThrough(invoice,sub,binding){
 const item=sub.items.data[0];
 const end=item.current_period_end;
 if(invoice?.id!==sub.latest_invoice||invoiceSub(invoice)!==sub.id||invoice.customer!==sub.customer||
  invoice.status!=='paid'||!(Number.isSafeInteger(invoice.amount_paid)&&invoice.amount_paid>0)||invoice.currency!=='brl'||
  !['subscription_create','subscription_cycle'].includes(invoice.billing_reason)||!Number.isSafeInteger(end)||end<=0||
  !isSubscriptionItem(item.id)||invoice.lines?.has_more!==false||!Array.isArray(invoice.lines.data))return null;
 const lines=invoice.lines.data.filter(line=>
  line?.pricing?.price_details?.price===binding.priceId&&line.parent?.type==='subscription_item_details'&&
  line.parent.subscription_item_details?.subscription_item===item.id&&line.parent.subscription_item_details.proration===false&&
  line.period?.end===end&&line.period.start===item.current_period_start);
 return lines.length===1?end:null;
}
function isSubscriptionItem(value){return typeof value==='string'&&/^si_[A-Za-z0-9]{1,128}$/.test(value);}
function subscriptionReady(session){
 return session.status==='complete'&&['no_payment_required','paid'].includes(session.payment_status)&&isStripeId(session.subscription,'subscription')&&isStripeId(session.customer,'customer');
}

export function createNativeSalesHttp({origin,plans,stripe,store,activationKey,webhookSecret,rateLimit,activationEnabled=false,now=Date.now}){
 const expected=new URL(origin);
 if(expected.protocol!=='https:'||expected.origin!==origin||!plans||Object.keys(plans).length!==Object.keys(nativeSalesPlans).length||
  !Object.keys(nativeSalesPlans).every(k=>Object.hasOwn(plans,k)&&isStripeId(plans[k]?.priceId,'price'))||
  new Set(Object.keys(nativeSalesPlans).map(k=>plans[k].priceId)).size!==Object.keys(nativeSalesPlans).length||
  !isStripeId(stripe?.accountId,'account')||typeof stripe.livemode!=='boolean'||
  !['getSession','getSubscription','getInvoice','getCharge','listInvoicePayments','createSession'].every(k=>typeof stripe[k]==='function')||
  !['reserveCheckout','attachSession','readStatus','readBinding','applyStripeEvent'].every(k=>typeof store?.[k]==='function')||
  !Buffer.isBuffer(activationKey)||activationKey.length!==32||typeof webhookSecret!=='string'||!/^whsec_[A-Za-z0-9_]{12,240}$/.test(webhookSecret)||
  typeof rateLimit!=='function'||typeof activationEnabled!=='boolean'||typeof now!=='function')throw TypeError('Private sales capabilities required');
 const priceByPlan=Object.freeze(Object.fromEntries(Object.keys(nativeSalesPlans).map(k=>[k,plans[k].priceId])));
 const mac=(purpose,value,encoding='hex')=>createHmac('sha256',activationKey).update(purpose+'\0'+value).digest(encoding);
 const integrationIdentifier='nextos-native-'+mac('provider-label',stripe.accountId).slice(0,8).replace(/[0-9a-f]/g,c=>String.fromCharCode(97+parseInt(c,16)));
 async function admit(kind,scope,value){
  const key=mac('rate-'+kind+'-'+scope,value);
  if(await rateLimit({kind,key})!==true)bad(429,'try_later');
 }
 async function reconcile(event){
  const type=event.type,body=event.data?.object;
  if(!body||typeof body!=='object')bad(400,'invalid_event');
  const fromSession=sessionEvents.has(type),risk=riskEvents.has(type);
  let binding,checkout,subscriptionId,canonicalInvoice,chargeCustomer;
  if(fromSession){
   if(!stripeSessionId(body.id,stripe.livemode))bad(400,'invalid_event');
   const hint=nativeMetadata(body);
   binding=await store.readBinding({sessionId:body.id});
   if(!binding&&hint)binding=await store.readBinding({checkoutId:hint});
   if(!binding){if(hint)bad(503,'reconciliation_pending');return;}
   checkout=await stripe.getSession(body.id);
   if(!recordMatched(checkout,body.id,stripe.livemode)||!matchesNativeSession(checkout,binding))bad(503,'reconciliation_pending');
   if(checkout.status==='expired'){
    if(checkout.subscription||binding.subscriptionId)bad(503,'reconciliation_pending');
    const result=await store.applyStripeEvent({eventId:event.id,type,checkoutId:binding.checkoutId,expectedRevision:binding.revision,
     sessionId:checkout.id,subscriptionId:null,customerId:null,priceId:binding.priceId,status:'expired',trialEnd:null,paidThrough:null,cancelAtPeriodEnd:false,riskHold:false});
    if(!['applied','duplicate'].includes(result))bad(503,'reconciliation_pending');
    return;
   }
   if(!subscriptionReady(checkout)){
    // No positive fulfillment on complete+unpaid/async failure. A later verified
    // payment-success event may reconcile it; risk/expiry is never guessed.
    return;
   }
   subscriptionId=checkout.subscription;
  }else{
   if(subscriptionEvents.has(type)){
    if(!isStripeId(body.id,'subscription'))bad(400,'invalid_event');
    subscriptionId=body.id;
   }else if(invoiceEvents.has(type)){
    if(!isStripeId(body.id,'invoice'))bad(400,'invalid_event');
    canonicalInvoice=await stripe.getInvoice(body.id);
    if(!recordMatched(canonicalInvoice,body.id,stripe.livemode))bad(503,'reconciliation_pending');
    subscriptionId=invoiceSub(canonicalInvoice);
    if(!subscriptionId)return;
   }else if(risk){
    const chargeId=type==='charge.refunded'?body.id:body.charge;
    if(!isStripeId(chargeId,'charge'))bad(400,'invalid_event');
    const charge=await stripe.getCharge(chargeId);
    if(!recordMatched(charge,chargeId,stripe.livemode))bad(503,'reconciliation_pending');
    if(!isStripeId(charge.payment_intent,'paymentIntent'))return;
    chargeCustomer=charge.customer;
    const payments=await stripe.listInvoicePayments(charge.payment_intent);
    if(!payments.length)return;
    const invoices=[...new Set(payments.map(x=>x.invoice))];
    if(invoices.length!==1)bad(503,'reconciliation_pending');
    canonicalInvoice=await stripe.getInvoice(invoices[0]);
    if(!recordMatched(canonicalInvoice,invoices[0],stripe.livemode))bad(503,'reconciliation_pending');
    subscriptionId=invoiceSub(canonicalInvoice);
    if(!subscriptionId)return;
   }else return;
   binding=await store.readBinding({subscriptionId});
   if(!binding){
    // Read only to identify the native integration; never apply based on event
    // metadata by itself. A billing event may precede the Checkout event.
    const identity=await stripe.getSubscription(subscriptionId);
    const hint=nativeMetadata(identity);
    if(!hint)return;
    binding=await store.readBinding({checkoutId:hint});
    if(!binding?.sessionId)bad(503,'reconciliation_pending');
   }
   // Verify the initial commercial contract before binding the first subscription
   // regardless of whether the webhook came from Billing or Checkout.
   if(!binding.subscriptionId){
    checkout=await stripe.getSession(binding.sessionId);
    if(!recordMatched(checkout,binding.sessionId,stripe.livemode)||!matchesNativeSession(checkout,binding)||
     !subscriptionReady(checkout)||checkout.subscription!==subscriptionId)bad(503,'reconciliation_pending');
   }
  }
  // Read canonical Stripe status *after* the local revision used for CAS.
  // Older events cannot replay a stale object payload and roll state backwards.
  const sub=await stripe.getSubscription(subscriptionId);
  if(!recordMatched(sub,subscriptionId,stripe.livemode)||!matchesNativeSubscription(sub,binding)||
   (binding.subscriptionId&&binding.subscriptionId!==subscriptionId)||
   (checkout&&checkout.customer!==sub.customer)||(canonicalInvoice&&canonicalInvoice.customer!==sub.customer)||
   (risk&&chargeCustomer!==sub.customer)||!stripeStatuses.has(sub.status)||typeof sub.cancel_at_period_end!=='boolean'||
   !(sub.trial_end===null||Number.isSafeInteger(sub.trial_end)))bad(503,'reconciliation_pending');
  if(checkout?.payment_status==='no_payment_required'&&sub.status==='active'&&sub.trial_end===null)bad(503,'reconciliation_pending');
  let entitlementEnd=null;
  if(sub.status==='active'&&isStripeId(sub.latest_invoice,'invoice')){
   const paid=canonicalInvoice?.id===sub.latest_invoice?canonicalInvoice:await stripe.getInvoice(sub.latest_invoice);
   if(!recordMatched(paid,sub.latest_invoice,stripe.livemode))bad(503,'reconciliation_pending');
   entitlementEnd=paidThrough(paid,sub,binding);
  }
  const result=await store.applyStripeEvent({eventId:event.id,type,checkoutId:binding.checkoutId,expectedRevision:binding.revision,
   sessionId:checkout?.id??binding.sessionId,subscriptionId,customerId:sub.customer,priceId:binding.priceId,status:sub.status,
   trialEnd:sub.trial_end,paidThrough:entitlementEnd,cancelAtPeriodEnd:sub.cancel_at_period_end,riskHold:risk});
  if(!['applied','duplicate'].includes(result))bad(503,'reconciliation_pending');
 }
 return async (req,res)=>{
  try{
   if(!nativeSalesRoutes.has(req.url))return reply(res,404,{error:'not_found'});
   if(req.method!=='POST')return reply(res,405,{error:'method_not_allowed'},{Allow:'POST'});
   if(!req.socket?.encrypted||header(req,'host')!==expected.host)bad(403,'access_denied');
   if(req.url===webhookPath){
    const signature=header(req,'stripe-signature');
    if(!signature)bad(400,'invalid_event');
    const event=verifyStripeEvent(await readBody(req,262144),signature,webhookSecret,now);
    if(event?.object!=='event'||!isStripeId(event.id,'event')||typeof event.type!=='string'||
     event.livemode!==stripe.livemode||(Object.hasOwn(event,'account')&&event.account!==stripe.accountId)||
     !Number.isSafeInteger(event.created)||event.created<=0)bad(400,'invalid_event');
    if(sessionEvents.has(event.type)||subscriptionEvents.has(event.type)||invoiceEvents.has(event.type)||riskEvents.has(event.type))await reconcile(event);
    return reply(res,200,{received:true});
   }
   if(header(req,'origin')!==origin)bad(403,'access_denied');
   const kind=req.url===startPath?'start':'status',peer=req.socket.remoteAddress;
   await admit(kind,'peer',typeof peer==='string'&&isIP(peer)?peer:'unidentified');
   const raw=await readBody(req,4096);
   if(kind==='status'){
    const {sessionId,activationToken}=parse(raw,['sessionId','activationToken']);
    if(!stripeSessionId(sessionId,stripe.livemode)||!tokenShape.test(activationToken))bad(400,'invalid_request');
    const row=await store.readStatus({sessionId,activationHash:sha(activationToken)});
    if(!row)bad(404,'checkout_not_found');
    const provisionado=row.provisionado===true;
    const ativacaoDisponivel=activationEnabled&&!provisionado&&row.ativacaoDisponivel===true;
    return reply(res,provisionado||ativacaoDisponivel?200:202,{provisionado,ativacaoDisponivel});
   }
   const idem=header(req,'idempotency-key');
   if(!idem||!uuid.test(idem))bad(400,'invalid_idempotency_key');
   const input=parse(raw,['plano','empresaNome','adminNome','adminEmail']);
   const plan=input.plano,priceId=priceByPlan[plan];
   if(!Object.hasOwn(priceByPlan,plan))bad(400,'invalid_plan');
   const adminName=name(input.adminNome,160),companyName=name(input.empresaNome,180),adminEmail=email(input.adminEmail);
   await admit(kind,'email',adminEmail);
   const checkoutId=mac('checkout-id',idem).slice(0,32);
   const token=mac('checkout-activation',checkoutId,'base64url');
   const binding=await store.reserveCheckout({checkoutId,plan,email:adminEmail,adminName,companyName,priceId,activationHash:sha(token)});
   if(binding?.checkoutId!==checkoutId||binding.plan!==plan||binding.priceId!==priceId)bad(503,'service_unavailable');
   if(!binding.sessionId&&(!Number.isSafeInteger(binding.createdAt)||binding.createdAt>now()+60000||now()-binding.createdAt>22*3600000))bad(409,'checkout_conflict');
   const checkout=binding.sessionId?await stripe.getSession(binding.sessionId):
    await stripe.createSession({checkoutId,plan,priceId,email:adminEmail,origin,token,integrationIdentifier});
   if(!stripeSessionId(checkout?.id,stripe.livemode)||checkout.livemode!==stripe.livemode||
    !matchesNativeSession(checkout,binding)||checkout.status!=='open')bad(409,'checkout_conflict');
   const checkoutUrl=safeHostedCheckout(checkout.url);
   if(!checkoutUrl||new URL(checkoutUrl).pathname!=='/c/pay/'+checkout.id)bad(503,'service_unavailable');
   await store.attachSession(checkoutId,{sessionId:checkout.id});
   return reply(res,200,{checkoutUrl});
  }catch(error){
   if(res.headersSent){res.destroy();return;}
   if(error?.code==='checkout_conflict')return reply(res,409,{error:'checkout_conflict'});
   if(error?.publicStatus)return reply(res,error.publicStatus,{error:error.publicCode},error.publicStatus===429?{'Retry-After':'60'}:{});
   return reply(res,503,{error:'service_unavailable'});
  }finally{req.resume();}
 };
}
