import assert from 'node:assert/strict';
import {createPublicKey,webcrypto} from 'node:crypto';
import test from 'node:test';
import {createBrowserStaffRecipientSession} from './native-staff-browser-recipient.mjs';
import {createStaffDevicePossessionChallenge} from './native-staff-device-possession.mjs';
import {createSealedPrivateStaffDelivery} from './native-staff-sealed-delivery.mjs';

const initial=1_798_000_000_000;
const receipt='a0123456-789a-4bcd-8def-0123456789ab';
const otherReceipt='b0123456-789a-4bcd-8def-0123456789ab';
const invitation='fixture-alpha.'+'x'.repeat(43);
const authorizeUrl='https://accounts.google.com/o/oauth2/v2/auth?state=synthetic';

async function fixture({verifiedScope={},code=invitation,change=packet=>packet,expiryMs=30000,
 google=authorizeUrl,overrideEnvelope,overrideStart}={}){
 const origin='https://nextflowss.example.invalid';
 const scope={origin,company:'fixture-alpha',identity:'staff-a',reviewRef:'x'.repeat(24),channelRef:'f'.repeat(43)};
 let tick=initial,packet;
 const now=()=>tick;
 const calls=[],assignments=[],cryptoCalls=[];
 const browser={isSecureContext:true,location:{origin,assign:u=>assignments.push(u)},crypto:{subtle:new Proxy(webcrypto.subtle,{
  get(t,p){
   if(p==='generateKey')return async(...a)=>{
    const k=await t.generateKey(...a);
    cryptoCalls.push({privateExtractable:k.privateKey.extractable,publicExtractable:k.publicKey.extractable});
    return k;
   };
   const v=t[p];return typeof v==='function'?v.bind(t):v;
  },
 })},async fetch(url,init){
  calls.push({url,init,data:init.body?new TextDecoder().decode(init.body):null});
  if(url.endsWith('/envelope'))return overrideEnvelope?await overrideEnvelope(init):Response.json(change(packet));
  if(url.endsWith('/google'))return overrideStart?await overrideStart(init):Response.json({authorizeUrl:google});
  throw Error('unexpected transport');
 }};
 browser.top=browser;
 const device=await createBrowserStaffRecipientSession({browser,reviewedScope:scope,now});
 const publicKey=createPublicKey({key:Buffer.from(device.device.publicKeySpki,'base64url'),format:'der',type:'spki'});
 const bound={...scope,...verifiedScope,recipientRef:device.device.recipientRef};
 const verifier=createStaffDevicePossessionChallenge({verifiedScope:bound,publicKey,now});
 const transport=createSealedPrivateStaffDelivery({now,recipientDirectory:{async findVerifiedKey(recipientRef){return {
  recipientRef,status:'verified',publicKeyPem:publicKey.export({format:'pem',type:'spki'}),
 };}},privateSink:{async putOnce(p){packet=p;return true;}}});
 assert.equal(await transport.deliverPrivate({recipientRef:bound.recipientRef,receipt,
  expiresAt:new Date(tick+expiryMs).toISOString(),code}),true);
 return {device,verifier,calls,assignments,cryptoCalls,scope,bound,advance:ms=>{tick+=ms;},
  async prove(){const proof=await device.answerOnce(verifier.challenge);return verifier.verifyOnce(proof,bound);}};
}

test('browser WebCrypto keys stay non-exportable, prove Node challenge, open authenticated packet and POST bytes once',async()=>{
 const f=await fixture();
 assert.equal(await f.device.takeAndStart(receipt),false);
 assert.equal(await f.prove(),true);
 assert.deepEqual(f.cryptoCalls,[{privateExtractable:false,publicExtractable:true}]);
 assert.deepEqual(Object.keys(f.device.device),['recipientRef','publicKeySpki']);
 const [started,duplicate]=await Promise.all([f.device.takeAndStart(receipt),f.device.takeAndStart(receipt)]);
 assert.deepEqual([started,duplicate],[true,false]);
 assert.deepEqual(f.calls.map(x=>x.url),[f.scope.origin+'/auth/first-access/envelope',f.scope.origin+'/auth/first-access/google']);
 for(const {init} of f.calls){
  assert.equal(init.method,'POST');assert.equal(init.mode,'same-origin');
  assert.equal(init.cache,'no-store');assert.equal(init.redirect,'error');
  assert.equal(init.credentials,'same-origin');assert.equal(init.referrerPolicy,'no-referrer');
 }
 assert.equal(f.calls[0].data,null,'receipt not sent in URL or body');
 assert.deepEqual(JSON.parse(f.calls[1].data),{invitation});
 assert.ok(f.calls[1].init.body.every(b=>b===0),'adapter-managed plaintext request buffer is cleared');
 assert.deepEqual(f.assignments,[]);
 assert.equal(f.device.continueToGoogle(),true);
 assert.equal(f.device.continueToGoogle(),false);
 assert.deepEqual(f.assignments,[authorizeUrl]);
});

test('alternate company/review/device challenge and expired challenges never fetch an envelope',async()=>{
 for(const change of [{company:'fixture-beta'},{reviewRef:'r'.repeat(24)},{channelRef:'r'.repeat(43)}]){
  const f=await fixture({verifiedScope:change});
  assert.equal(await f.device.answerOnce(f.verifier.challenge),null);
  assert.equal(await f.device.takeAndStart(receipt),false);
  assert.equal(f.calls.length,0);f.verifier.cancel();
 }
 const f=await fixture();
 f.advance(120000);
 assert.equal(await f.device.answerOnce(f.verifier.challenge),null);
 assert.equal(f.calls.length,0);f.verifier.cancel();
});

test('stale, malformed, tampered, or wrong-tenant envelopes never POST a secret',async()=>{
 for(const opts of [{expiryMs:1},{change:p=>({...p,tag:'A'.repeat(22)})},{change:p=>({...p,receipt:otherReceipt})},
  {code:'fixture-beta.'+'x'.repeat(43)},{change:p=>({...p,extra:'x'.repeat(2000)})},
  {overrideEnvelope:()=>Response.json({}, {status:404})}]){
  const f=await fixture(opts);
  assert.equal(await f.prove(),true);f.advance(2);
  assert.equal(await f.device.takeAndStart(receipt),false);
  assert.equal(f.calls.length,1);
  assert.equal(f.device.continueToGoogle(),false);
 }
});

test('wrong origin responses, expired navigation, and mid-download cancellation do not navigate or retry',async()=>{
 for(const google of ['https://malicious.example.invalid/o/oauth2/v2/auth','https://accounts.google.com/o/oauth2/v2/auth#injected',
  'https://someone@accounts.google.com/o/oauth2/v2/auth']){
  const f=await fixture({google});assert.equal(await f.prove(),true);
  assert.equal(await f.device.takeAndStart(receipt),false);assert.equal(f.device.continueToGoogle(),false);
  assert.deepEqual(f.assignments,[]);
 }
 const timely=await fixture();assert.equal(await timely.prove(),true);
 assert.equal(await timely.device.takeAndStart(receipt),true);timely.advance(30000);
 assert.equal(timely.device.continueToGoogle(),false);
 let finish;
 const f=await fixture({overrideEnvelope:()=>new Promise(resolve=>{finish=resolve;})});
 assert.equal(await f.prove(),true);
 const flight=f.device.takeAndStart(receipt);
 f.device.cancel();finish(Response.json({}));
 assert.equal(await flight,false);
 assert.equal(await f.device.takeAndStart(receipt),false);assert.equal(f.calls.length,1);
});

test('insecure, embedded, or unexpected browser origin cannot create a recipient session',async()=>{
 const scope={origin:'https://nextflowss.example.invalid',company:'fixture-alpha',identity:'staff-a',
  reviewRef:'x'.repeat(24),channelRef:'f'.repeat(43)};
 const browser={crypto:webcrypto,isSecureContext:false,fetch,location:{origin:scope.origin,assign(){}}};browser.top=browser;
 for(const [secure,embedded,origin] of [[false,false,scope.origin],[true,true,scope.origin],[true,false,'https://other.example.invalid']]){
  browser.isSecureContext=secure;browser.top=embedded?{}:browser;browser.location.origin=origin;
  await assert.rejects(createBrowserStaffRecipientSession({browser,reviewedScope:scope}),/SECURE_SCOPE_REQUIRED/);
 }
});
