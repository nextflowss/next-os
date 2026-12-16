import {createHmac,timingSafeEqual} from 'node:crypto';

export const stripeApiVersion='2026-11-18.endive';
export const nativeSalesPlans=Object.freeze({start:12700,business:29700,pro:59700,pro_max:99700});
const accountShape=/^acct_[A-Za-z0-9]{1,128}$/;
const checkoutShape=/^[a-f0-9]{32}$/;
const sessionShape=/^cs_(?:live|test)_[A-Za-z0-9]{1,200}$/;
export const stripeIds=Object.freeze({
 checkout:checkoutShape,session:sessionShape,account:accountShape,subscription:/^sub_[A-Za-z0-9]{1,128}$/,
 customer:/^cus_[A-Za-z0-9]{1,128}$/,price:/^price_[A-Za-z0-9]{1,128}$/,invoice:/^in_[A-Za-z0-9]{1,128}$/,
 charge:/^ch_[A-Za-z0-9]{1,128}$/,paymentIntent:/^pi_[A-Za-z0-9]{1,128}$/,event:/^evt_[A-Za-z0-9]{1,128}$/,
});
export function isStripeId(value,kind){return typeof value==='string'&&stripeIds[kind].test(value);}
export function stripeSessionId(value,livemode){return isStripeId(value,'session')&&value.startsWith(livemode?'cs_live_':'cs_test_');}
export function verifyStripeEvent(raw,signature,secret,now=Date.now){
 if(!Buffer.isBuffer(raw)||typeof signature!=='string'||signature.length>2048||
  typeof secret!=='string'||!/^whsec_[A-Za-z0-9_]{12,240}$/.test(secret))return null;
 const items=signature.split(',').map(x=>x.trim());
 if(items.length>16)return null;
 const times=items.filter(x=>x.startsWith('t='));
 const hex=items.filter(x=>/^v1=[a-f0-9]{64}$/.test(x));
 if(times.length!==1||!/^t=[0-9]{10}$/.test(times[0])||!hex.length)return null;
 const stamp=times[0].slice(2);
 const age=Math.floor(now()/1000)-Number(stamp);
 if(!Number.isSafeInteger(age)||Math.abs(age)>300)return null;
 const expected=createHmac('sha256',secret).update(stamp+'.','ascii').update(raw).digest();
 let matched=0;
 for(const v of hex)matched|=Number(timingSafeEqual(expected,Buffer.from(v.slice(3),'hex')));
 if(!matched)return null;
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}catch{return null;}
}
export function safeHostedCheckout(value){
 if(typeof value!=='string'||value.length>4096||/[\u0000-\u0020\u007f]/.test(value))return null;
 try{
  const target=new URL(value);
  if(target.origin!=='https://checkout.stripe.com'||target.username||target.password||!/^\/c\/pay\/cs_(?:live|test)_[A-Za-z0-9]{1,200}$/.test(target.pathname))return null;
  return target.href;
 }catch{return null;}
}
export function matchesNativeSubscription(object,binding){
 if(!object||object.object!=='subscription'||object.metadata?.nextos_checkout_id!==binding.checkoutId||object.metadata?.nextos_plan!==binding.plan||
  object.metadata?.nextos_runtime!=='native-sales-v1'||!isStripeId(object.customer,'customer')||
  (binding.customerId&&object.customer!==binding.customerId)||!Array.isArray(object.items?.data)||object.items.has_more!==false||object.items.data.length!==1)return false;
 const item=object.items.data[0],price=item?.price;
 return item?.quantity===1&&price?.id===binding.priceId&&nativeMonthlyPrice(price,binding.plan);
}
function nativeMonthlyPrice(value,plan){
 return Object.hasOwn(nativeSalesPlans,plan)&&value?.object==='price'&&value.currency==='brl'&&value.unit_amount===nativeSalesPlans[plan]&&
  value.billing_scheme==='per_unit'&&value.type==='recurring'&&value.recurring?.interval==='month'&&value.recurring.interval_count===1&&
  value.recurring.usage_type==='licensed'&&!value.transform_quantity;
}
export function matchesNativeSession(object,binding){
 return Boolean(object?.object==='checkout.session'&&object.client_reference_id===binding.checkoutId&&object.mode==='subscription'&&
  object.metadata?.nextos_checkout_id===binding.checkoutId&&object.metadata?.nextos_plan===binding.plan&&
  object.metadata?.nextos_runtime==='native-sales-v1'&&(!binding.sessionId||object.id===binding.sessionId)&&
  (!binding.subscriptionId||object.subscription===binding.subscriptionId)&&(!binding.customerId||object.customer===binding.customerId));
}

export function createNativeStripeProvider({apiKey,accountId,livemode,fetcher=fetch}){
 if(!isStripeId(accountId,'account')||typeof livemode!=='boolean'||typeof apiKey!=='string'||apiKey.length>512||
  !(livemode?/^[rs]k_live_[A-Za-z0-9_]{8,}$/:/^[rs]k_test_[A-Za-z0-9_]{8,}$/).test(apiKey)||typeof fetcher!=='function')throw TypeError('Invalid Stripe configuration');
 async function api(path,{params,method='GET',idempotencyKey}={}){
  try {
   const body=method==='POST'?params.toString():undefined;
   const query=method==='GET'&&params?'?'+params.toString():'';
   const result=await fetcher('https://api.stripe.com/v1/'+path+query,{method,headers:{Authorization:'Bearer '+apiKey,'Stripe-Version':stripeApiVersion,
    ...(body?{'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':idempotencyKey}:{})},body,redirect:'error',signal:AbortSignal.timeout(4500)});
   if(!result.ok)throw Error();
   const chunks=[];let bytes=0;
   if(!result.body)throw Error();
   const stream=result.body.getReader();
   try {
    while(true){
     const {done,value}=await stream.read();if(done)break;
     bytes+=value.byteLength;if(bytes>524288){await stream.cancel();throw Error();}
     chunks.push(Buffer.from(value));
    }
   }finally{stream.releaseLock();}
   return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
  }catch{throw Error('stripe_unavailable');}
 }
 let accountValidUntil=0,checking;
 async function assertAccount(){
  if(Date.now()<accountValidUntil)return;
  if(!checking)checking=(async()=>{
   const a=await api('account');
   if(a?.object!=='account'||a.id!==accountId)throw Error('stripe_account_mismatch');
   accountValidUntil=Date.now()+60000;
  })();
  try{await checking;}finally{checking=null;}
 }
 async function lookup(path,id,kind,object,extra){
  if(!isStripeId(id,kind)||(kind==='session'&&!stripeSessionId(id,livemode)))throw Error('stripe_identifier_invalid');
  await assertAccount();
  const value=await api(path+'/'+id,extra);
  if(value?.object!==object||value.id!==id||value.livemode!==livemode)throw Error('stripe_object_mismatch');
  return value;
 }
 return Object.freeze({accountId,livemode,
  getSession:id=>lookup('checkout/sessions',id,'session','checkout.session'),
  getSubscription:id=>lookup('subscriptions',id,'subscription','subscription'),
  getInvoice:id=>lookup('invoices',id,'invoice','invoice'),
  getCharge:id=>lookup('charges',id,'charge','charge'),
  async listInvoicePayments(paymentIntent){
   if(!isStripeId(paymentIntent,'paymentIntent'))throw Error('stripe_identifier_invalid');
   await assertAccount();
   const v=await api('invoice_payments',{params:new URLSearchParams({'payment[type]':'payment_intent','payment[payment_intent]':paymentIntent,limit:'10'})});
   if(v?.object!=='list'||v.has_more!==false||!Array.isArray(v.data)||v.data.length>10||
    v.data.some(p=>p?.object!=='invoice_payment'||p.livemode!==livemode||p.payment?.payment_intent!==paymentIntent||!isStripeId(p.invoice,'invoice')))throw Error('stripe_invoice_payment_mismatch');
   return v.data; 
  },
  async createSession({checkoutId,plan,priceId,email,origin,token,integrationIdentifier}){
   if(!checkoutShape.test(checkoutId)||!Object.hasOwn(nativeSalesPlans,plan)||!isStripeId(priceId,'price')||
    typeof email!=='string'||email.length>254||!/^[-A-Za-z0-9_]{43}$/.test(token)||!/^nextos-native-[a-z]{8}$/.test(integrationIdentifier)||
    new URL(origin).origin!==origin||!origin.startsWith('https://'))throw Error('stripe_checkout_configuration_invalid');
   const p=await lookup('prices',priceId,'price','price');
   if(p.active!==true||!nativeMonthlyPrice(p,plan))throw Error('stripe_price_mismatch');
   const params=new URLSearchParams({
    mode:'subscription',payment_method_collection:'always',customer_email:email,
    success_url:origin+'/next-os/ativar?session_id={CHECKOUT_SESSION_ID}#activation_token='+token,
    cancel_url:origin+'/next-os?checkout=cancelado',client_reference_id:checkoutId,
    integration_identifier:integrationIdentifier,
    'line_items[0][price]':priceId,'line_items[0][quantity]':'1','subscription_data[trial_period_days]':'7',
    'subscription_data[trial_settings][end_behavior][missing_payment_method]':'cancel',
   });
   for(const [key,value] of Object.entries({nextos_checkout_id:checkoutId,nextos_plan:plan,nextos_runtime:'native-sales-v1'})){
    params.set('metadata['+key+']',value);params.set('subscription_data[metadata]['+key+']',value);
   }
   const value=await api('checkout/sessions',{method:'POST',params,idempotencyKey:'nextos-checkout-v1-'+checkoutId});
   if(!stripeSessionId(value?.id,livemode)||value.livemode!==livemode||!matchesNativeSession(value,{checkoutId,plan}))throw Error('stripe_session_mismatch');
   return value;
  },
 });
}
