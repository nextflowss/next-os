import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createHmac,createHash} from 'node:crypto';
import {createNativeSalesHttp} from './native-sales-http.mjs';
import {createNativeStripeProvider,safeHostedCheckout,verifyStripeEvent,stripeApiVersion} from './native-sales-stripe.mjs';

const ORIGIN='https://nextflowss.com', NOW=Date.UTC(2026,11,16), START='/api/v1/public/checkout/start',
 STATUS='/api/v1/public/checkout/status', HOOK='/api/v1/webhooks/stripe', IDEM='b841a945-6134-4e61-874b-7b1a45eefea7';
const MAC=Buffer.alloc(32,1), SECRET='whsec_'+('u'.repeat(32));
const plans={start:{priceId:'price_start'},business:{priceId:'price_business'},pro:{priceId:'price_pro'},pro_max:{priceId:'price_promax'}};
const session='cs_test_session1234',acct='acct_account1234',subId='sub_sub1234',customer='cus_1234';
const form={plano:'start',empresaNome:'Empresa QA',adminNome:'Pessoa de QA',adminEmail:'cliente@exemplo.test'};
const price={id:plans.start.priceId,livemode:false,object:'price',currency:'brl',unit_amount:12700,active:true,billing_scheme:'per_unit',
 type:'recurring',recurring:{interval:'month',interval_count:1,usage_type:'licensed'}};
function meta(checkoutId,plan='start'){return {nextos_checkout_id:checkoutId,nextos_plan:plan,nextos_runtime:'native-sales-v1'};}
function makeSession(checkoutId,over={}){
 return {id:session,object:'checkout.session',livemode:false,client_reference_id:checkoutId,mode:'subscription',
  metadata:meta(checkoutId),status:'open',url:'https://checkout.stripe.com/c/pay/'+session+'#opaque',...over};
}
function makeSubscription(checkoutId,over={}){
 const epoch=NOW/1000;
 return {id:subId,object:'subscription',livemode:false,customer,metadata:meta(checkoutId),status:'trialing',
  cancel_at_period_end:false,trial_end:epoch+604800,items:{has_more:false,data:[{id:'si_1234',quantity:1,price,
   current_period_start:epoch,current_period_end:epoch+2600000}]},...over};
}
function makeInvoice(over={}){
 const epoch=NOW/1000;
 return {id:'in_1234',object:'invoice',livemode:false,customer,currency:'brl',amount_paid:12700,status:'paid',billing_reason:'subscription_cycle',
  parent:{subscription_details:{subscription:subId}},lines:{has_more:false,data:[{pricing:{price_details:{price:price.id}},period:{start:epoch,end:epoch+2600000},
   parent:{type:'subscription_item_details',subscription_item_details:{subscription_item:'si_1234',proration:false}}}]},...over};
}
async function call(handler,url,payload,opts={}){
 const raw=Buffer.isBuffer(payload)?payload:Buffer.from(JSON.stringify(payload));
 const req=Readable.from([raw]);
 Object.assign(req,{url,method:opts.method??'POST',headers:{host:'nextflowss.com',origin:ORIGIN,'content-type':'application/json','content-length':String(raw.length),
  'idempotency-key':IDEM,...opts.headers},socket:{encrypted:opts.encrypted??true,remoteAddress:'127.0.0.1'}});
 const out={};
 await handler(req,{writeHead(status,headers){out.status=status;out.headers=headers;},end(body){out.value=JSON.parse(body);}});
 return out;
}
function delivery(type,object,id='evt_one',{key=SECRET,when=NOW,livemode=false,account}={}){
 const raw=Buffer.from(JSON.stringify({object:'event',id,type,created:NOW/1000,livemode,...(account?{account}:{}),data:{object}}));
 const t=Math.floor(when/1000); const mac=createHmac('sha256',key).update(t+'.').update(raw).digest('hex');
 return {raw,opts:{headers:{'stripe-signature':'t='+t+',v1='+mac,origin:undefined}}};
}
function fixture(changes={}){
 const seen={requests:[],applied:[],rates:[],pending:null,sessionId:null,version:4};
 function row(){return {...seen.pending,sessionId:seen.sessionId,subscriptionId:seen.applied.at(-1)?.subscriptionId??null,
  customerId:seen.applied.at(-1)?.customerId??null,revision:seen.version,createdAt:NOW};}
 const stripe={accountId:acct,livemode:false,createSession:async input=>{seen.requests.push(input);return makeSession(input.checkoutId);},
  getSession:async()=>makeSession(seen.pending.checkoutId,{status:'complete',payment_status:'no_payment_required',customer,subscription:subId}),
  getSubscription:async()=>makeSubscription(seen.pending.checkoutId),getInvoice:async()=>makeInvoice(),
  getCharge:async()=>({id:'ch_1234',livemode:false,customer,payment_intent:'pi_1234'}),listInvoicePayments:async()=>[{invoice:'in_1234'}],
  ...changes.stripe};
 const store={async reserveCheckout(intent){seen.pending??=intent;return row();},async attachSession(id,p){assert.equal(id,seen.pending.checkoutId);seen.sessionId=p.sessionId;},
  async readStatus({sessionId,activationHash}){return seen.sessionId===sessionId&&seen.pending.activationHash===activationHash?{provisionado:seen.granted===true}:null;},
  async readBinding(data){return seen.pending&&(data.checkoutId===seen.pending.checkoutId||data.sessionId===seen.sessionId||seen.applied.some(x=>x.subscriptionId===data.subscriptionId))?row():null;},
  async applyStripeEvent(event){if(seen.applied.some(x=>x.eventId===event.eventId))return 'duplicate';seen.applied.push(event);seen.version++;return 'applied';},...changes.store};
 const handler=createNativeSalesHttp({origin:ORIGIN,plans,stripe,store,activationKey:MAC,webhookSecret:SECRET,now:()=>NOW,
  activationEnabled:changes.activationEnabled===true,rateLimit:async rate=>{seen.rates.push(rate);return !changes.limited;}});
 return {handler,seen,stripe,store};
}

test('start configures canonical plan, persists session before URL, and honours same-key retries',async()=>{
 const f=fixture();
 const r=await call(f.handler,START,form);
 assert.deepEqual(r.value,{checkoutUrl:'https://checkout.stripe.com/c/pay/'+session+'#opaque'});
 assert.equal(r.status,200);assert.equal(f.seen.sessionId,session);
 assert.equal(f.seen.requests[0].priceId,'price_start');
 assert.equal(f.seen.pending.activationHash,createHash('sha256').update(f.seen.requests[0].token).digest('hex'));
 assert.equal(f.seen.rates.length,2);assert.ok(f.seen.rates.every(r=>/^[a-f0-9]{64}$/.test(r.key)));
 f.stripe.getSession=async()=>makeSession(f.seen.pending.checkoutId);
 const retry=await call(f.handler,START,form);
 assert.deepEqual(retry.value,r.value);assert.equal(f.seen.requests.length,1);
});
test('provider POST is stable and returns only canonical trial based on server-verified price',async()=>{
 const held=[];
 const provider=createNativeStripeProvider({apiKey:'rk_'+'test_'+'x'.repeat(24),accountId:acct,livemode:false,fetcher:async(url,args)=>{
  held.push({url,args});
  if(url.endsWith('/account'))return Response.json({id:acct,object:'account'});
  if(url.endsWith('/prices/price_start'))return Response.json(price);
  return Response.json(makeSession('a'.repeat(32)));
 }});
 await provider.createSession({checkoutId:'a'.repeat(32),plan:'start',priceId:'price_start',email:form.adminEmail,
  origin:ORIGIN,token:'a'.repeat(43),integrationIdentifier:'nextos-native-abcdefgh'});
 assert.equal(held.length,3);
 const {args}=held[2];const body=new URLSearchParams(args.body);
 assert.equal(body.get('subscription_data[trial_period_days]'),'7');
 assert.deepEqual([...body].filter(([key])=>key.startsWith('line_items[')),[
  ['line_items[0][price]','price_start'],['line_items[0][quantity]','1'],
 ]);
 assert.equal(body.get('payment_method_collection'),'always');
 assert.equal(body.get('subscription_data[trial_settings][end_behavior][missing_payment_method]'),'cancel');
 assert.ok(body.get('success_url').includes('{CHECKOUT_SESSION_ID}#activation_token='));
 assert.equal(body.get('metadata[admin_email]'),null);
 assert.equal(body.get('payment_method_types[0]'),null);
 assert.equal(args.headers['Stripe-Version'],stripeApiVersion);
 assert.equal(args.headers['Idempotency-Key'],'nextos-checkout-v1-'+'a'.repeat(32));
});
test('wrong Stripe account or commercial price never reaches Checkout POST',async()=>{
 for(const mismatch of ['account','price']){
  let writes=0;
  const provider=createNativeStripeProvider({apiKey:'rk_'+'test_'+'x'.repeat(24),accountId:acct,livemode:false,fetcher:async(url,options)=>{
   if(options.method==='POST')writes++;
   return Response.json(url.endsWith('/account')?{id:mismatch==='account'?'acct_wrong':acct,object:'account'}:{...price,unit_amount:1});
  }});
  await assert.rejects(provider.createSession({checkoutId:'a'.repeat(32),plan:'start',priceId:'price_start',email:form.adminEmail,
   origin:ORIGIN,token:'a'.repeat(43),integrationIdentifier:'nextos-native-abcdefgh'}));
  assert.equal(writes,0);
 }
});
test('backend rejects origin/content/shape/rate tampering and status is query-free',async()=>{
 const f=fixture();
 for(const [path,request,options,expected] of [
  [START,form,{headers:{origin:'https://other.test'}},403],[START,form,{encrypted:false},403],
  [START,form,{headers:{'idempotency-key':'bad'}},400],[START,{...form,priceId:'price_other'},undefined,400],
  [START,{...form,plano:'__proto__'},undefined,400],[START,{...form,adminNome:'A'.repeat(4400)},undefined,413],
  [START,form,{headers:{'content-type':'text/plain'}},415],[STATUS+'?secret=x',{},{},404],
 ]) assert.equal((await call(f.handler,path,request,options)).status,expected);
 assert.equal(f.seen.requests.length,0);
 const limited=fixture({limited:true});assert.equal((await call(limited.handler,START,form)).status,429);
 assert.equal(limited.seen.requests.length,0);
});
test('wrong host URL or unpersisted session never escapes via checkout response',async()=>{
 for(const param of ['host','storage']){
  const x=fixture({store:param==='storage'?{attachSession:async()=>{throw Error('unavailable');}}:{}});
  if(param==='host')x.stripe.createSession=async input=>makeSession(input.checkoutId,{url:'https://checkout.stripe.com.example.invalid/c/pay/'+session});
  assert.equal((await call(x.handler,START,form)).status,503);
  assert.equal(x.seen.sessionId,null);
 }
 for(const url of ['https://checkout.stripe.com:444/c/pay/'+session,'https://test@checkout.stripe.com/c/pay/'+session,'http://checkout.stripe.com/c/pay/'+session]){
  assert.equal(safeHostedCheckout(url),null);
 }
});
test('status verifies bearer hash and never interprets Checkout/browser as provisioning',async()=>{
 const f=fixture();await call(f.handler,START,form);
 const token=f.seen.requests[0].token;
 assert.equal((await call(f.handler,STATUS,{sessionId:session,activationToken:'a'.repeat(43)})).status,404);
 const pending=await call(f.handler,STATUS,{sessionId:session,activationToken:token});
 assert.equal(pending.status,202);assert.deepEqual(pending.value,{provisionado:false,ativacaoDisponivel:false});
 f.seen.granted=true;
 assert.deepEqual((await call(f.handler,STATUS,{sessionId:session,activationToken:token})).value,{provisionado:true,ativacaoDisponivel:false});
});
test('signature covers untouched raw bytes and rejects stale/future/malformed signatures',()=>{
 const d=delivery('checkout.session.completed',{id:session});
 const h=d.opts.headers['stripe-signature'];
 assert.ok(verifyStripeEvent(d.raw,h,SECRET,()=>NOW));
 assert.equal(verifyStripeEvent(Buffer.concat([d.raw,Buffer.from(' ')]),h,SECRET,()=>NOW),null);
 assert.equal(verifyStripeEvent(d.raw,h,SECRET,()=>NOW+301000),null);
 assert.equal(verifyStripeEvent(d.raw,h,SECRET,()=>NOW-301000),null);
 assert.equal(verifyStripeEvent(d.raw,'t='+NOW/1000+','+h,SECRET,()=>NOW),null);
});
test('unauthenticated, unrelated-mode and wrong-account webhooks cannot mutate',async()=>{
 const f=fixture();await call(f.handler,START,form);
 for(const cfg of [{key:SECRET+'x'},{livemode:true},{account:'acct_wrong'}]){
  const e=delivery('checkout.session.completed',{id:session},'evt_wrong',cfg);
  assert.equal((await call(f.handler,HOOK,e.raw,e.opts)).status,400);
 }
 assert.equal(f.seen.applied.length,0);
});
test('checkout trial is reconciled exactly once from Stripe, and unpaid event is not fulfillment',async()=>{
 const f=fixture();await call(f.handler,START,form);
 const browser=delivery('checkout.session.completed',{id:session,subscription:'sub_fake'});
 f.stripe.getSession=async()=>makeSession(f.seen.pending.checkoutId,{status:'complete',payment_status:'unpaid',customer,subscription:subId});
 assert.equal((await call(f.handler,HOOK,browser.raw,browser.opts)).status,200);
 assert.equal(f.seen.applied.length,0);
 f.stripe.getSession=async()=>makeSession(f.seen.pending.checkoutId,{status:'complete',payment_status:'no_payment_required',customer,subscription:subId});
 const ready=delivery('checkout.session.async_payment_succeeded',{id:session},'evt_ready');
 assert.equal((await call(f.handler,HOOK,ready.raw,ready.opts)).status,200);
 assert.equal((await call(f.handler,HOOK,ready.raw,ready.opts)).status,200);
 assert.equal(f.seen.applied.length,1);
 assert.equal(f.seen.applied[0].status,'trialing');assert.equal(f.seen.applied[0].paidThrough,null);
});
test('expired binding has no subscription; mismatched subscribed price fails closed',async()=>{
 const f=fixture();await call(f.handler,START,form);
 f.stripe.getSession=async()=>makeSession(f.seen.pending.checkoutId,{status:'expired',subscription:null});
 let e=delivery('checkout.session.expired',{id:session});
 assert.equal((await call(f.handler,HOOK,e.raw,e.opts)).status,200);
 assert.equal(f.seen.applied[0].status,'expired');assert.equal(f.seen.applied[0].subscriptionId,null);
 f.stripe.getSession=async()=>makeSession(f.seen.pending.checkoutId,{status:'complete',payment_status:'paid',customer,subscription:subId});
 f.stripe.getSubscription=async()=>makeSubscription(f.seen.pending.checkoutId,{items:{has_more:false,data:[{...makeSubscription(f.seen.pending.checkoutId).items.data[0],price:{...price,id:'price_changed'}}]}});
 e=delivery('checkout.session.completed',{id:session},'evt_second');
 assert.equal((await call(f.handler,HOOK,e.raw,e.opts)).status,503);
 assert.equal(f.seen.applied.length,1);
});
test('canonical paid invoice qualifies only the matching item period; risk flags are durable requests',async()=>{
 const f=fixture();await call(f.handler,START,form);
 f.stripe.getSession=async()=>makeSession(f.seen.pending.checkoutId,{status:'complete',payment_status:'paid',customer,subscription:subId});
 f.stripe.getSubscription=async()=>makeSubscription(f.seen.pending.checkoutId,{status:'active',latest_invoice:'in_1234'});
 let e=delivery('invoice.paid',{id:'in_1234'});
 assert.equal((await call(f.handler,HOOK,e.raw,e.opts)).status,200);
 assert.equal(f.seen.applied[0].paidThrough,NOW/1000+2600000);
 f.stripe.getInvoice=async()=>makeInvoice({status:'open'});
 e=delivery('invoice.payment_failed',{id:'in_1234'},'evt_fail');
 assert.equal((await call(f.handler,HOOK,e.raw,e.opts)).status,200);
 assert.equal(f.seen.applied[1].paidThrough,null);
 e=delivery('charge.dispute.created',{charge:'ch_1234'},'evt_risk');
 assert.equal((await call(f.handler,HOOK,e.raw,e.opts)).status,200);
 assert.equal(f.seen.applied[2].riskHold,true);
});
test('provider outage or concurrent revision keeps webhook retryable',async()=>{
 const f=fixture({store:{applyStripeEvent:async()=> 'retry'}});await call(f.handler,START,form);
 const e=delivery('checkout.session.completed',{id:session});
 assert.equal((await call(f.handler,HOOK,e.raw,e.opts)).status,503);
 f.stripe.getSession=async()=>{throw Error('contains private provider response');};
 const r=await call(f.handler,HOOK,e.raw,e.opts);
 assert.equal(r.status,503);assert.deepEqual(r.value,{error:'service_unavailable'});
});

test('Google activation is advertised only by the enabled route and verified store status',async()=>{
 for(const enabled of [false,true]){
  const f=fixture({activationEnabled:enabled,store:{readStatus:async()=>({provisionado:false,ativacaoDisponivel:true})}});
  const r=await call(f.handler,STATUS,{sessionId:session,activationToken:'a'.repeat(43)});
  assert.equal(r.status,enabled?200:202);
  assert.deepEqual(r.value,{provisionado:false,ativacaoDisponivel:enabled});
 }
});
