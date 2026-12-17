import {createHmac,timingSafeEqual} from 'node:crypto';

const ids = Object.freeze({
 checkout:/^[a-f0-9]{32}$/, hash:/^[a-f0-9]{64}$/, price:/^price_[A-Za-z0-9]{1,100}$/,
 session:/^cs_(test|live)_[A-Za-z0-9]{1,150}$/, subscription:/^sub_[A-Za-z0-9]{1,100}$/,
 customer:/^cus_[A-Za-z0-9]{1,100}$/, event:/^evt_[A-Za-z0-9]{1,150}$/,
});
const plans=new Set(['start','business','pro','pro_max']);
const states=new Set(['trialing','active','past_due','unpaid','paused','canceled','incomplete','incomplete_expired','expired']);
const terminal=new Set(['canceled','incomplete_expired','expired']);
const checkoutTypes = new Set(['checkout.session.completed','checkout.session.async_payment_succeeded',
 'checkout.session.async_payment_failed','checkout.session.expired']);
const lifecycleTypes = new Set([
 ...checkoutTypes,'customer.subscription.created','customer.subscription.updated','customer.subscription.deleted',
 'customer.subscription.paused','customer.subscription.resumed','invoice.paid','invoice.payment_failed',
 'charge.dispute.created','charge.refunded','radar.early_fraud_warning.created',
]);
const riskTypes=new Set(['charge.dispute.created','charge.refunded','radar.early_fraud_warning.created']);
const DAY_MS=86_400_000;
const unixSeconds=v=>Number.isSafeInteger(v)&&v>0&&v<=253402300799;
const safe=(kind,value)=>typeof value==='string'&&ids[kind].test(value);
const optional=(kind,value)=>value==null||safe(kind,value);
const nameSafe=(value,max)=>typeof value==='string'&&value.length>=2&&value.length<=max&&value===value.trim()&&!/[\u0000-\u001f\u007f]/.test(value);
const emailSafe=value=>typeof value==='string'&&value===value.toLowerCase()&&value.length<=254&&/^[^\s\u0000-\u001f\u007f@]+@[^\s\u0000-\u001f\u007f@]+\.[^\s\u0000-\u001f\u007f@]+$/u.test(value);
const sameHash=(a,b)=>safe('hash',a)&&safe('hash',b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
const binding=row=>row?{checkoutId:row.checkout_id,sessionId:row.stripe_session_id,subscriptionId:row.stripe_subscription_id,
 customerId:row.stripe_customer_id,priceId:row.price_id,plan:row.plan,status:row.status,revision:row.revision,
 createdAt:+new Date(row.created_at),riskHold:row.risk_hold}:null;
const selectBinding=`SELECT checkout_id, stripe_session_id, stripe_subscription_id, stripe_customer_id, price_id,
 plan, status, revision, created_at, risk_hold FROM nextos_sales.checkout`;
const safeCode=code=>Object.assign(new Error(code),{code});
export function salesEmailKey(email,emailKey) {
 if(!emailSafe(email)||!(emailKey instanceof Uint8Array)||emailKey.length!==32)throw safeCode('sales_unavailable');
 return createHmac('sha256',emailKey).update('nextos-sales-email-v1\0').update(email).digest('hex');
}

function isSameIntent(row,input) {
 return row.checkout_id===input.checkoutId&&row.plan===input.plan&&row.admin_email===input.email&&
  row.admin_name===input.adminName&&row.company_name===input.companyName&&row.price_id===input.priceId&&
  sameHash(row.activation_hash,input.activationHash);
}
function statusKind(row) {
 if(row.risk_hold||row.status==='paused')return 'incompleta';
 if(terminal.has(row.status))return 'cancelada';
 if(row.status==='past_due'||row.status==='unpaid')return 'inadimplente';
 // Paid/trial alone must not present the workspace as already provisioned.
 return row.status==='checkout_criado'?'checkout_criado':'incompleta';
}
function validateReservation(i) {
 if(!i||!safe('checkout',i.checkoutId)||!safe('hash',i.activationHash)||!plans.has(i.plan)||
  !emailSafe(i.email)||!safe('price',i.priceId)||!nameSafe(i.adminName,160)||!nameSafe(i.companyName,180))
  throw safeCode('checkout_invalid');
}
function validateEvent(i) {
 if(!i||!safe('event',i.eventId)||!safe('checkout',i.checkoutId)||!lifecycleTypes.has(i.type)||
  !Number.isInteger(i.expectedRevision)||i.expectedRevision<0||!safe('session',i.sessionId)||!safe('price',i.priceId)||
  !states.has(i.status)||!optional('subscription',i.subscriptionId)||!optional('customer',i.customerId)||
  typeof i.cancelAtPeriodEnd!=='boolean'||(i.riskHold!==undefined&&typeof i.riskHold!=='boolean')||
  (riskTypes.has(i.type)&&i.riskHold!==true)||
  (i.trialEnd!=null&&!unixSeconds(i.trialEnd))||
  (i.paidThrough!=null&&(!unixSeconds(i.paidThrough)||i.status!=='active')))
  throw safeCode('stripe_event_invalid');
 if(i.status==='expired'){
  if(i.type!=='checkout.session.expired'||i.subscriptionId!=null||i.customerId!=null||i.trialEnd!=null||
   i.cancelAtPeriodEnd||i.riskHold)throw safeCode('stripe_event_invalid');
 }else if(!safe('subscription',i.subscriptionId)||!safe('customer',i.customerId)||
  (i.status==='trialing'&&i.trialEnd==null)||i.type==='checkout.session.expired')
  throw safeCode('stripe_event_invalid');
}

export function createNativeSalesStore(pool,{emailKey,readProvisioned,readActivationAvailable}={}) {
 if(!pool||typeof pool.query!=='function'||typeof pool.connect!=='function'||
  !(emailKey instanceof Uint8Array)||emailKey.length!==32||
  (readProvisioned!==undefined&&typeof readProvisioned!=='function')||
  (readActivationAvailable!==undefined&&typeof readActivationAvailable!=='function'))throw safeCode('sales_unavailable');
 const emailHashKey=Buffer.from(emailKey);
 async function transact(run) {
  const client=await pool.connect();
  let discard;
  try {
   await client.query('BEGIN');
   await client.query("SET LOCAL lock_timeout = '2s'");
   await client.query("SET LOCAL statement_timeout = '4s'");
   const result=await run(client);
   await client.query('COMMIT');
   return result;
  }catch(error){
   try {await client.query('ROLLBACK');}catch(rollbackError){discard=rollbackError;}
   // Never forward SQL detail, values, or constraint dump to the public edge.
   if(error?.code==='23505')throw safeCode('checkout_conflict');
   if(error?.code==='55P03'||error?.code==='57014'||error?.code==='40001'||error?.code==='40P01')
    throw safeCode('sales_unavailable');
   if(['checkout_invalid','checkout_conflict','sales_unavailable','stripe_event_invalid','stripe_binding_conflict'].includes(error?.code))throw error;
   throw safeCode('sales_unavailable');
  }finally{client.release(discard);}
 }

 return Object.freeze({
  async reserveCheckout(i) {
   validateReservation(i);
   const key=salesEmailKey(i.email,emailHashKey);
   return transact(async client=>{
    const {rows:[gate]}=await client.query('SELECT legacy_reconciled FROM nextos_sales.cutover_gate WHERE singleton');
    if(gate?.legacy_reconciled!==true)throw safeCode('sales_unavailable');
    // The single database index guards multiple different request keys for the same liable customer.
    const {rows:[collision]}=await client.query(`SELECT nextos_sales.native_email_occupied($2) OR
      EXISTS(SELECT FROM nextos_sales.legacy_email_hold WHERE email_key=$1) AS occupied`,[key,i.email]);
    if(collision?.occupied!==false)throw safeCode('checkout_conflict');
    const {rows:[created]}=await client.query(`INSERT INTO nextos_sales.checkout
     (checkout_id,plan,admin_email,email_key,admin_name,company_name,price_id,activation_hash)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (checkout_id) DO NOTHING
     RETURNING checkout_id,stripe_session_id,stripe_subscription_id,stripe_customer_id,price_id,plan,status,revision,created_at,risk_hold`,
     [i.checkoutId,i.plan,i.email,key,i.adminName,i.companyName,i.priceId,i.activationHash]);
    if(created)return binding(created);
    const {rows:[previous]}=await client.query(`SELECT checkout_id,plan,admin_email,admin_name,company_name,price_id,
     activation_hash,stripe_session_id,stripe_subscription_id,stripe_customer_id,status,revision,risk_hold,created_at
     FROM nextos_sales.checkout WHERE checkout_id=$1`,[i.checkoutId]);
    if(!previous||!isSameIntent(previous,i)||previous.status!=='checkout_criado'||previous.risk_hold)
     throw safeCode('checkout_conflict');
    // Stripe may forget idempotency keys at 24h. Never retry an unbound ambiguous create near that boundary.
    if(!previous.stripe_session_id&&Date.now()-+new Date(previous.created_at)>=22*60*60*1000)
     throw safeCode('sales_unavailable');
    return binding(previous);
   });
  },
  async attachSession(checkoutId,{sessionId}={}) {
   if(!safe('checkout',checkoutId)||!safe('session',sessionId))throw safeCode('checkout_invalid');
   return transact(async client=>{
    const {rows:[attached]}=await client.query(`UPDATE nextos_sales.checkout SET
     stripe_session_id=$2,revision=revision+1,updated_at=now()
     WHERE checkout_id=$1 AND stripe_session_id IS NULL AND status='checkout_criado' AND NOT risk_hold
     RETURNING checkout_id`,[checkoutId,sessionId]);
    if(attached)return;
    const {rows:[previous]}=await client.query(selectBinding+' WHERE checkout_id=$1',[checkoutId]);
    if(previous?.stripe_session_id!==sessionId)throw safeCode('checkout_conflict');
   });
  },
  async readBinding({checkoutId,sessionId,subscriptionId}={}) {
   if(!optional('checkout',checkoutId)||!optional('session',sessionId)||!optional('subscription',subscriptionId)||
    (!checkoutId&&!sessionId&&!subscriptionId))return null;
   // Explicit metadata fallback is allowed only to discover an unbound checkout;
   // any already-bound resources must match the supplied provider identifiers exactly.
   const {rows}=await pool.query(selectBinding+`
    WHERE ($1::text IS NULL OR checkout_id=$1)
     AND ($2::text IS NULL OR stripe_session_id=$2 OR ($1::text IS NOT NULL AND stripe_session_id IS NULL))
     AND ($3::text IS NULL OR stripe_subscription_id=$3 OR ($1::text IS NOT NULL AND stripe_subscription_id IS NULL))
    LIMIT 2`,[checkoutId??null,sessionId??null,subscriptionId??null]);
   return rows.length===1?binding(rows[0]):null;
  },
  async readStatus({sessionId,activationHash}={}) {
   if(!safe('session',sessionId)||!safe('hash',activationHash))return null;
   const {rows:[row]}=await pool.query(`SELECT checkout_id, plan, status, risk_hold, admin_email, activation_hash, created_at, paid_through, trial_end
      FROM nextos_sales.checkout WHERE stripe_session_id=$1`,[sessionId]);
   if(!sameHash(row?.activation_hash,activationHash)||Date.now()-+new Date(row.created_at)>=10*DAY_MS)return null;
   const [local,domain]=row.admin_email.split('@');
   const eligible=!row.risk_hold&&((row.status==='trialing'&&+new Date(row.trial_end)>Date.now())||
     (row.status==='active'&&+new Date(row.paid_through)>Date.now()));
   const provisionado=eligible&&readProvisioned!==undefined&&(await readProvisioned(row.checkout_id))===true;
   const ativacaoDisponivel=eligible&&!provisionado&&readActivationAvailable!==undefined&&
     (await readActivationAvailable(row.checkout_id))===true;
   return {status:provisionado?'ativa':statusKind(row),plano:row.plan,empresaCriada:provisionado,provisionado,ativacaoDisponivel,
    adminEmailMasked:local.slice(0,2)+'***@'+domain};
  },
  async applyStripeEvent(i) {
   validateEvent(i);
   return transact(async client=>{
    // Canonical Stripe reads happened outside the transaction. CAS below prevents an older
    // fetch from overwriting a version committed since it started.
    const {rows:[row]}=await client.query(selectBinding+' WHERE checkout_id=$1 FOR UPDATE',[i.checkoutId]);
    if(!row)throw safeCode('stripe_binding_conflict');
    const {rows:[prior]}=await client.query(`SELECT checkout_id,event_type FROM nextos_sales.stripe_event WHERE event_id=$1`,[i.eventId]);
    if(prior){
     if(prior.checkout_id!==i.checkoutId||prior.event_type!==i.type)throw safeCode('stripe_binding_conflict');
     return 'duplicate';
    }
    if(row.revision!==i.expectedRevision)return 'retry';
    if(row.price_id!==i.priceId||
     (row.stripe_session_id&&row.stripe_session_id!==i.sessionId)||
     (row.stripe_subscription_id&&row.stripe_subscription_id!==i.subscriptionId)||
     (row.stripe_customer_id&&row.stripe_customer_id!==i.customerId)||
     (!row.stripe_session_id&&!checkoutTypes.has(i.type)))
     throw safeCode('stripe_binding_conflict');

    // Stripe can't transition a terminated subscription back to billable. Keep terminal state
    // even when an older notification arrives, but never clear a review hold automatically.
    const nextStatus=terminal.has(row.status)?row.status:i.status;
    const hold=row.risk_hold||i.riskHold===true;
    const {rows:[logged]}=await client.query(`INSERT INTO nextos_sales.stripe_event(event_id,checkout_id,event_type)
     VALUES($1,$2,$3) ON CONFLICT (event_id) DO NOTHING RETURNING event_id`,[i.eventId,i.checkoutId,i.type]);
    if(!logged)throw safeCode('stripe_binding_conflict');
    if(row.status==='expired'&&i.status!=='expired')throw safeCode('stripe_binding_conflict');
    await client.query(`UPDATE nextos_sales.checkout SET stripe_session_id=$2, stripe_subscription_id=$3,
      stripe_customer_id=$4, status=$5, trial_end=CASE WHEN $6::bigint IS NULL THEN NULL ELSE to_timestamp($6::bigint) END,
      paid_through=CASE WHEN $7::bigint IS NULL THEN NULL ELSE to_timestamp($7::bigint) END,
      cancel_at_period_end=$8, risk_hold=$9, revision=revision+1, updated_at=now()
      WHERE checkout_id=$1`,[i.checkoutId,i.sessionId,i.subscriptionId??null,i.customerId??null,nextStatus,
      i.trialEnd??null,nextStatus==='active'?i.paidThrough??null:null,i.cancelAtPeriodEnd,hold]);
    return 'applied';
   });
  },
 });
}
