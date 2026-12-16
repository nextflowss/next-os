import assert from 'node:assert/strict';
import test from 'node:test';
import {createNativeSalesClient} from './native-sales-client.mjs';

const checkoutUrl='https://checkout.stripe.com/c/pay/cs_test_Example';
const details={plano:'start',empresaNome:' Empresa QA ',adminNome:' Admin QA ',adminEmail:' qa@example.test '};
const statusArgs={sessionId:'cs_test_Example',activationToken:'a'.repeat(43)};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
const create=(res)=>{
 const calls=[]; let ids=0;
 const sales=createNativeSalesClient({
  makeId:()=> '87b27af5-b43f-47c8-8196-9d702f61d74'+(++ids),
  async fetcher(url,opts){calls.push([url,opts]);return typeof res==='function'?res():res.clone();},
 });
 return {sales,calls};
};

test('start sends only approved fields and never follows request redirects or discloses referrer',async()=>{
 const {sales,calls}=create(json({checkoutUrl}));
 assert.deepEqual(await sales.start({...details,ignored:'secret'}),{checkoutUrl});
 const [[path,opts]]=calls;
 assert.equal(path,'/api/v1/public/checkout/start');
 assert.equal(opts.method,'POST'); assert.equal(opts.redirect,'error'); assert.equal(opts.mode,'same-origin');
 assert.equal(opts.referrerPolicy,'no-referrer'); assert.equal(opts.cache,'no-store'); assert.equal(opts.credentials,'omit');
 assert.deepEqual(JSON.parse(opts.body),{plano:'start',empresaNome:'Empresa QA',adminNome:'Admin QA',adminEmail:'qa@example.test'});
 assert.match(opts.headers['Idempotency-Key'],/^[a-f0-9-]{36}$/);
});

test('same intent preserves the key after a failed request, but edits and new intents rotate it',async()=>{
 let failed=false;
 const {sales,calls}=create(()=>{if(!failed){failed=true;throw Error('hidden');}return json({checkoutUrl});});
 await assert.rejects(sales.start(details),{message:'Não foi possível abrir o pagamento agora.'});
 await sales.start(details);
 await sales.start({...details,empresaNome:' Outra empresa '});
 sales.resetStartIntent();
 await sales.start(details);
 const keys=calls.map(([,o])=>o.headers['Idempotency-Key']);
 assert.equal(keys[0],keys[1]);assert.equal(new Set(keys).size,3);
});

test('only approved Stripe HTTPS Checkout URLs are usable',async()=>{
 for(const input of ['http://checkout.stripe.com/c/pay/x','https://stripe.com/c/pay/x','https://checkout.stripe.com:8443/c/pay/x',
  'https://user@checkout.stripe.com/c/pay/x','https://checkout.stripe.com/outro','/c/pay/x']){
  await assert.rejects(create(json({checkoutUrl:input})).sales.start(details));
 }
});

test('valid native activation token is read only from the fragment',()=>{
 const {sales}=create(json({}));
 const p='https://nextflowss.com/next-os/ativar?session_id='+statusArgs.sessionId;
 assert.deepEqual(sales.readActivation(p+'#activation_token='+statusArgs.activationToken),statusArgs);
 assert.deepEqual(sales.readActivation(p+'&activation_token='+statusArgs.activationToken),{sessionId:'',activationToken:''});
});

test('status submits a validated secret in a POST body and distinguishes pending from durable activation',async()=>{
 const {sales,calls}=create(json({provisionado:false},202));
 assert.deepEqual(await sales.status(statusArgs),{provisionado:false,empresaCriada:false,ativacaoDisponivel:false});
 const [[path,opts]]=calls;
 assert.equal(path,'/api/v1/public/checkout/status');
 assert.deepEqual(JSON.parse(opts.body),statusArgs); assert.equal(opts.headers['Idempotency-Key'],undefined);
 const ready=create(json({provisionado:true})).sales;
 assert.deepEqual(await ready.status(statusArgs),{provisionado:true,empresaCriada:true,ativacaoDisponivel:false});
});

test('invalid inputs, fake success and provider errors fail closed',async()=>{
 const {sales,calls}=create(json({provisionado:true}));
 await assert.rejects(sales.start({...details,plano:'other'}));await assert.rejects(sales.status({...statusArgs,activationToken:'invalid'}));
 assert.equal(calls.length,0);
 for(const response of [json({provisionado:'true'}),json({provisionado:true},202),json({untrusted:'do not display'},503),new Response('<h1>Fake</h1>')]){
  await assert.rejects(create(response).sales.status(statusArgs),{message:'Não foi possível verificar a ativação agora.'});
 }
});

test('the buyer CTA is an explicit, distinct status; fulfillment takes precedence',async()=>{
 const readyToEnroll=create(json({provisionado:false,ativacaoDisponivel:true},202)).sales;
 assert.deepEqual(await readyToEnroll.status(statusArgs),{provisionado:false,empresaCriada:false,ativacaoDisponivel:true});
 const enrolled=create(json({provisionado:true,ativacaoDisponivel:true})).sales;
 assert.equal((await enrolled.status(statusArgs)).ativacaoDisponivel,false);
});

test('buyer Google start accepts only the exact OAuth endpoint and callback, receiving only same-origin cookie',async()=>{
 const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
 for(const [k,v] of Object.entries({
  redirect_uri:'https://nextflowss.com/auth/callback/google',response_type:'code',response_mode:'query',
  code_challenge_method:'S256',code_challenge:'a'.repeat(43),state:'b'.repeat(43),nonce:'c'.repeat(43),
 }))url.searchParams.set(k,v);
 const {sales,calls}=create(json({authorizeUrl:url.href}));
 assert.deepEqual(await sales.startBuyerGoogle(statusArgs),{authorizeUrl:url.href});
 const [[path,opts]]=calls;
 assert.equal(path,'/auth/checkout/google'); assert.equal(opts.credentials,'same-origin');
 assert.equal(opts.redirect,'error'); assert.equal(opts.referrerPolicy,'no-referrer');
 assert.deepEqual(JSON.parse(opts.body),statusArgs);
 for(const bad of [
  url.href.replace('https://accounts.google.com','https://example.test'),
  url.href.replace('/o/oauth2/v2/auth','/ServiceLogin'),
  url.href.replace('nextflowss.com','example.test'),
  url.href.replace('S256','plain'),url.href+'&redirect_uri=https://example.test',
 ])await assert.rejects(create(json({authorizeUrl:bad})).sales.startBuyerGoogle(statusArgs));
});
