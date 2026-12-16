import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
import {createServer,request} from 'node:https';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import {createNativeSalesHttp} from './native-sales-http.mjs';
import {createNativeSalesStore} from './native-sales-store.mjs';
import {createNativeSalesRateLimit} from './native-sales-rate-limit.mjs';
const sql=name=>readFile(new URL(name,import.meta.url),'utf8');
const origin='https://nextflowss.com',id='cs_test_IntegrationFixture';
const plans={start:{priceId:'price_Start'},business:{priceId:'price_Business'},pro:{priceId:'price_Pro'},pro_max:{priceId:'price_ProMax'}};
const proofSecret='whsec_'+'s'.repeat(32),key=Buffer.alloc(32,9);
test('TLS start, repeat, webhook, and receipt use the same PostgreSQL contract',async()=>{
 const temp=await mkdtemp(join(tmpdir(),'nextos-sales-https-')),db=new PGlite();
 let server;
 try{
  await db.exec('CREATE SCHEMA nextos_auth; CREATE TABLE nextos_auth.identity (email text); CREATE ROLE nextos_app_sales LOGIN NOINHERIT;');
  for(const name of ['native-sales-schema.sql','native-sales-role-grants.sql','native-sales-rate-limit.sql'])await db.exec(await sql(name));
  await db.exec('SET ROLE nextos_app_sales');
  const query=async(...args)=>{const r=await db.query(...args);return {...r,rowCount:r.rows.length||r.affectedRows};};
  const pool={query,connect:async()=>({query,release(){}})};
  const store=createNativeSalesStore(pool,{emailKey:Buffer.alloc(32,8)});
  let providerCall=0,created=null,mode='open';
  const info=()=>({nextos_checkout_id:created.checkoutId,nextos_plan:'start',nextos_runtime:'native-sales-v1'});
  const checkout=()=>({id,object:'checkout.session',livemode:false,client_reference_id:created.checkoutId,mode:'subscription',
   metadata:info(),status:mode,url:'https://checkout.stripe.com/c/pay/'+id+'#fixture',
   ...(mode==='complete'?{payment_status:'no_payment_required',customer:'cus_Fixture',subscription:'sub_Fixture'}:{})});
  const stripe={accountId:'acct_IntegrationFixture',livemode:false,
   createSession:async args=>{providerCall++;created=args;return checkout();},getSession:async()=>checkout(),
   getSubscription:async()=>({id:'sub_Fixture',object:'subscription',livemode:false,customer:'cus_Fixture',metadata:info(),status:'trialing',
    cancel_at_period_end:false,trial_end:Math.floor(Date.now()/1000)+604800,
    items:{has_more:false,data:[{quantity:1,price:{id:'price_Start',object:'price',currency:'brl',unit_amount:12700,billing_scheme:'per_unit',type:'recurring',recurring:{interval:'month',interval_count:1,usage_type:'licensed'}},id:'si_Fixture'}]}}),
   getInvoice:async()=>assert.fail('trial does not use paid invoice'),
   getCharge:async()=>assert.fail('no disputes in this case'),
   listInvoicePayments:async()=>assert.fail('no payments in this case'),
  };
  const handler=createNativeSalesHttp({origin,plans,stripe,store,activationKey:key,webhookSecret:proofSecret,rateLimit:createNativeSalesRateLimit(pool),activationEnabled:true});
  const pem=join(temp,'cert.pem'),pemKey=join(temp,'key.pem');
  execFileSync('openssl',['req','-new','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=nextflowss.com','-addext','subjectAltName=DNS:nextflowss.com','-keyout',pemKey,'-out',pem],{stdio:'ignore'});
  const ca=await readFile(pem);server=createServer({cert:ca,key:await readFile(pemKey)},handler);
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
  const post=(path,object,headers={})=>new Promise((ok,fail)=>{
   const bytes=Buffer.isBuffer(object)?object:Buffer.from(JSON.stringify(object));
   const req=request({host:'127.0.0.1',port:server.address().port,servername:'nextflowss.com',ca,path,method:'POST',
    headers:{host:'nextflowss.com',origin,'content-type':'application/json','content-length':bytes.length,...headers}},res=>{
     let content='';res.setEncoding('utf8');res.on('data',x=>{content+=x;});res.on('end',()=>{try{ok({code:res.statusCode,data:JSON.parse(content)});}catch(err){fail(err);}});
    });
   req.on('error',fail);req.end(bytes);
  });
  const form={plano:'start',empresaNome:'Next OS Fixture',adminNome:'Teste QA',adminEmail:'fixture@example.test'};
  const idem={'idempotency-key':randomUUID()},start='/api/v1/public/checkout/start',status='/api/v1/public/checkout/status',hook='/api/v1/webhooks/stripe';
  assert.notEqual((await post(start,form,idem)).code,200);
  assert.equal(providerCall,0);
  await db.exec('RESET ROLE; UPDATE nextos_sales.cutover_gate SET legacy_reconciled=true; SET ROLE nextos_app_sales');
  assert.equal((await post(start,form,idem)).code,200);
  assert.equal((await post(start,form,idem)).code,200);
  assert.equal((await post(start,form,{'idempotency-key':randomUUID()})).code,409);
  assert.equal(providerCall,1);
  assert.equal((await post(status,{sessionId:id,activationToken:'n'.repeat(43)})).code,404);
  assert.deepEqual(await post(status,{sessionId:id,activationToken:created.token}),{code:202,data:{provisionado:false,ativacaoDisponivel:false}});
  mode='complete';
  const t=Math.floor(Date.now()/1000);
  const payload=Buffer.from(JSON.stringify({object:'event',id:'evt_IntegrationFixture',livemode:false,created:t,type:'checkout.session.completed',data:{object:checkout()}}));
  const signature='t='+t+',v1='+createHmac('sha256',proofSecret).update(t+'.').update(payload).digest('hex');
  assert.equal((await post(hook,payload,{'stripe-signature':signature})).code,200);
  assert.equal((await post(hook,payload,{'stripe-signature':signature})).code,200);
  const result=await store.readBinding({sessionId:id});assert.equal(result.subscriptionId,'sub_Fixture');
  assert.deepEqual(await post(status,{sessionId:id,activationToken:created.token}),{code:202,data:{provisionado:false,ativacaoDisponivel:false}});
 }finally{
  if(server)await new Promise(resolve=>server.close(resolve));
  await db.close();await rm(temp,{force:true,recursive:true});
 }
});
