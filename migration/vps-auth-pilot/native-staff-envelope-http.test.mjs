import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash,generateKeyPairSync} from 'node:crypto';
import {createPrivateStaffEnvelopeHttp,staffEnvelopePath} from './native-staff-envelope-http.mjs';
import {createSealedPrivateStaffDelivery,openPrivateStaffDelivery} from './native-staff-sealed-delivery.mjs';

const origin='https://nextflowss.com';
const tick=1_798_000_000_000;
const receipt='a0123456-789a-4bcd-8def-0123456789ab';
const sample='fixture-org.'+'x'.repeat(43);

const request=(props={})=>({
 method:'POST',url:staffEnvelopePath,socket:{encrypted:true},
 headers:{host:'nextflowss.com',origin,'sec-fetch-site':'same-origin','content-length':'0',cookie:'fixture-unverified'},...props,
});
async function call(handler,req=request()){
 const response={};
 await handler(req,{
  writeHead(status,headers){Object.assign(response,{status,headers});},
  end(body){response.body=body;},
 });
 return response;
}
async function sealed(){
 const pair=generateKeyPairSync('x25519');
 const recipientRef=createHash('sha256').update(pair.publicKey.export({type:'spki',format:'der'})).digest('base64url');
 let packet;
 const writer=createSealedPrivateStaffDelivery({
  now:()=>tick,
  recipientDirectory:{async findVerifiedKey(){return {status:'verified',recipientRef,publicKeyPem:pair.publicKey.export({type:'spki',format:'pem'})};}},
  privateSink:{async putOnce(value){packet=value;return true;}},
 });
 assert.equal(await writer.deliverPrivate({recipientRef,receipt,expiresAt:new Date(tick+60_000).toISOString(),code:sample}),true);
 return {packet,recipientRef,...pair};
}
const claimFor=(recipientRef, takeOnce)=>({verified:true,receipt,recipientRef,sessionExpiresAt:tick+30000,takeOnce});

test('only the authenticated recipient gets ciphertext through exact HTTPS and can open it once',async()=>{
 const {packet,recipientRef,privateKey}=await sealed();
 let taken=false;
 const handler=createPrivateStaffEnvelopeHttp({origin,now:()=>tick,async authorizeRecipient(req){
  if(req.headers.cookie!=='fixture-cookie')return null;
  return claimFor(recipientRef,async exactReceipt=>{
   assert.equal(exactReceipt,receipt);
   if(taken)return null;
   taken=true;
   return JSON.stringify(packet);
  });
 }});
 assert.equal((await call(handler)).status,404);
 assert.equal(taken,false);
 const signedIn=request(); signedIn.headers.cookie='fixture-cookie';
 const first=await call(handler,signedIn);
 assert.equal(first.status,200);
 assert.match(first.headers['Cache-Control'],/no-store/);
 assert.equal(first.headers['Cross-Origin-Resource-Policy'],'same-origin');
 assert.equal(first.headers['Access-Control-Allow-Origin'],undefined);
 assert.ok(!first.body.includes(sample));
 assert.equal(await openPrivateStaffDelivery({packetJson:first.body,privateKey,expectedReceipt:receipt,now:()=>tick,
  consume(bytes){return bytes.equals(Buffer.from(sample));}}),true);
 assert.equal((await call(handler,signedIn)).status,404);
});

test('external origins, unencrypted requests, URL parameters and request bodies never reach authorization',async()=>{
 let called=0;
 const handler=createPrivateStaffEnvelopeHttp({origin,now:()=>tick,authorizeRecipient(){called++;return null;}});
 for(const bad of [
  request({method:'GET'}),request({url:staffEnvelopePath+'?receipt='+receipt}),
  request({socket:{encrypted:false}}),
  ...[{origin:'https://other.example.invalid'},{host:'other.example.invalid'},{'sec-fetch-site':'cross-site'},
   {'content-length':'1'},{'transfer-encoding':'chunked'},{cookie:undefined},{cookie:'  '},{authorization:'fixture-bearer'}].map(changes=>request({headers:{...request().headers,...changes}})),
 ]){
  assert.deepEqual(await call(handler,bad),await call(handler,request({method:'HEAD'})));
 }
 assert.equal(called,0);
 assert.throws(()=>createPrivateStaffEnvelopeHttp({origin:'https://example.invalid',authorizeRecipient(){}}));
});

test('wrong-scope packet, extra fields and expiry during retrieval never return data',async()=>{
 const {packet,recipientRef}=await sealed();
 const fixtures=[
  {raw:JSON.stringify({...packet,recipientRef:'A'.repeat(43)})},
  {raw:JSON.stringify({...packet,receipt:'b'+receipt.slice(1)})},
  {raw:JSON.stringify({...packet,invite:sample})},
  {raw:JSON.stringify({...packet,iv:packet.iv+'='})},
  {raw:JSON.stringify(packet),lapse:true},
 ];
 for(const {raw,lapse} of fixtures){
  let now=tick;
  const handler=createPrivateStaffEnvelopeHttp({origin,now:()=>now,authorizeRecipient:()=>claimFor(recipientRef,async()=>{
   if(lapse)now=tick+30001;
   return raw;
  })});
  const denied=await call(handler);
  assert.equal(denied.status,404);
  assert.equal(denied.body,'{"error":"not_found"}');
 }
});

test('allows the explicitly selected WWW origin without making apex and WWW interchangeable',async()=>{
 const www='https://www.nextflowss.com';
 const {packet,recipientRef}=await sealed();
 let claims=0;
 const handler=createPrivateStaffEnvelopeHttp({origin:www,now:()=>tick,authorizeRecipient(req){
  claims++;
  return req.headers.cookie==='fixture-verified'?claimFor(recipientRef,async()=>JSON.stringify(packet)):null;
 }});
 const strictHeaders={...request().headers,host:'www.nextflowss.com',origin:www,cookie:'fixture-verified'};
 for(const change of [{host:'nextflowss.com'},{origin},{origin:'https://www.nextflowss.com:444'}]){
  assert.equal((await call(handler,request({headers:{...strictHeaders,...change}}))).status,404);
 }
 assert.equal(claims,0);
 const response=await call(handler,request({headers:strictHeaders}));
 assert.equal(response.status,200);
 assert.equal(JSON.parse(response.body).receipt,receipt);
 assert.equal(claims,1);
 for(const unsafe of ['http://www.nextflowss.com','https://www.nextflowss.com:444','https://www.nextflowss.com/','https://other.nextflowss.com']){
  assert.throws(()=>createPrivateStaffEnvelopeHttp({origin:unsafe,authorizeRecipient(){}}),/STAFF_ENVELOPE_CHANNEL_REQUIRED/);
 }
});
