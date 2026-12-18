import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {test} from 'node:test';
import {createNativeSocialHttp} from './native-social-http.mjs';
import {createSocialProtocol} from './native-social-protocol.mjs';
import {privateProofPair,privateProofStart} from './native-private-google-proof-page.mjs';

const origin='https://nextflowss.com', bearer='B'.repeat(43), ref='A'.repeat(43);
const notUsed=()=>{throw Error('unexpected capability call');};

test('15-minute cookies are issued by the standalone proof only; public login stays five minutes',async()=>{
 async function post(path,{proofOnly,body,cookie}){
  const handler=createNativeSocialHttp({origin,proofOnly,
   protocol:{availableProviders:['google'],authorize:()=> 'https://accounts.google.com/',exchange:notUsed},
   state:{start:async()=>true,consume:notUsed},store:{grantFederatedSession:notUsed},revokeSessionHash:notUsed,record:notUsed,
   privateGoogleProof:{resolvePrivateChannel:async()=>ref,recordVerifiedSubjectOnce:notUsed,claimReviewedPair:async()=>bearer}});
  const headers={host:'nextflowss.com',origin,...(body?{'content-type':'application/json','content-length':String(Buffer.byteLength(body))}:{}),...(cookie?{cookie}:{})};
  const req=Object.assign(Readable.from(body?[Buffer.from(body)]:[]),{url:path,method:'POST',socket:{encrypted:true},headers});
  const res={writeHead(status,h){this.status=status;this.headers=h;},end(){}};
  await handler(req,res); assert.equal(res.status,200); return res.headers['Set-Cookie'];
 }
 const body=JSON.stringify({pairingCode:ref});
 assert.match(await post(privateProofPair,{proofOnly:true,body}),/HttpOnly.*Max-Age=900/i);
 assert.match(await post(privateProofStart,{proofOnly:true,cookie:'__Host-nextos_private_proof='+bearer}),/Max-Age=900$/);
 assert.match(await post('/auth/start/google',{proofOnly:false}),/Max-Age=300$/);
});

test('the private Google protocol still accepts a ten-minute state; the normal protocol and states beyond 15 minutes stop before Google',async()=>{
 const t=Date.now(); let called=0;
 const base={origin,providers:{google:{clientId:'fixture.apps.googleusercontent.com',clientSecret:'fixture-secret'}},
  now:()=>t,fetcher:async()=>{called++;throw Error('synthetic upstream');}};
 const exchange=(standaloneGoogleProof,age)=>createSocialProtocol({...base,standaloneGoogleProof}).exchange('google',{
  code:'fixture',flow:{provider:'google',createdAt:t-age,verifier:'V'.repeat(43)}});
 await assert.rejects(exchange(false,600_000)); assert.equal(called,0);
 await assert.rejects(exchange(true,600_000)); assert.equal(called,1);
 await assert.rejects(exchange(true,900_001)); assert.equal(called,1);
});
