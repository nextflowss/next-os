import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {createNativeSocialHttp} from './native-social-http.mjs';
import {privateProofPage,privateProofPair} from './native-private-google-proof-page.mjs';

const origin='https://nextflowss.com',code='B'.repeat(43);
const notUsed=()=>{throw Error('unexpected capability call');};
function service({proofOnly=true,pairing=true}={}){
 const claims=[];
 const proof={resolvePrivateChannel:notUsed,recordVerifiedSubjectOnce:notUsed,
  ...(pairing?{async claimReviewedPair(value){claims.push(value);return null;}}:{})};
 const handler=createNativeSocialHttp({origin,protocol:{availableProviders:['google'],authorize:notUsed,exchange:notUsed},
  state:{start:notUsed,consume:notUsed},store:{grantFederatedSession:notUsed},revokeSessionHash:notUsed,record:notUsed,
  privateGoogleProof:proof,proofOnly});
 async function request({url=privateProofPair,headers={},encrypted=true}={}){
  const req=Object.assign(Readable.from([]),{url,method:'GET',socket:{encrypted},headers:{host:'nextflowss.com',...headers}});
  const res={writeHead(status,h){this.status=status;this.headers=h;},end(body){this.body=body;}};
  await handler(req,res);
  return res;
 }
 return {request,claims};
}

test('form GET is a no-store, CSP-hashed page only in standalone proof mode without a staff or pairing session',async()=>{
 const f=service();
 const page=await f.request();
 assert.equal(page.status,200);
 assert.equal(page.headers['Cache-Control'],'private, no-store');
 assert.equal(page.headers['Set-Cookie'],undefined);
 assert.match(page.body,/<form id="pair-form" method="post" autocomplete="off">/);
 assert.match(page.body,/<input id="pair-code" type="password" autocomplete="off"[^>]*>/);
 assert.doesNotMatch(page.body.match(/<input[^>]*>/)[0],/\sname=|\svalue=/);
 const script=page.body.match(/<script>([\s\S]+)<\/script>/)[1];
 const csp=page.headers['Content-Security-Policy'];
 assert.ok(csp.includes("script-src 'sha256-"+createHash('sha256').update(script).digest('base64')+"'"));
 assert.match(csp,/form-action 'none'; connect-src 'self'/);
 assert.doesNotMatch(script,/localStorage|sessionStorage|clipboard|console\.|location\.search/);
 for(const patch of [{url:privateProofPair+'?pairingCode='+code},
  {url:privateProofPair+'?'},{headers:{authorization:'Bearer fixture'}},
  {headers:{'content-length':'1'}},{headers:{'transfer-encoding':'chunked'}},
  {headers:{cookie:'__Host-nextos_staff='+code}},{headers:{cookie:'__Host-nextos_private_proof='+code}}])
  assert.equal((await f.request(patch)).status,404);
 assert.equal((await f.request({encrypted:false})).status,403);
 assert.equal((await service({proofOnly:false}).request()).status,404);
 assert.equal((await service({pairing:false}).request()).status,404);
 assert.deepEqual(f.claims,[]);
});

test('browser clears the code, sends one scoped JSON POST and only navigates to the fixed confirmation page',async()=>{
 const page=await service().request(),script=page.body.match(/<script>([\s\S]+)<\/script>/)[1];
 let submit,prevented=0,response,resolveFetch;
 const calls=[],navigations=[];
 const input={value:''},button={disabled:false},status={textContent:''};
 const form={addEventListener(name,fn){assert.equal(name,'submit');submit=fn;}};
 const elements={'pair-form':form,'pair-code':input,'pair-submit':button,'pair-status':status};
 runInNewContext(script,{document:{getElementById:id=>elements[id]},
  async fetch(path,options){
   assert.equal(input.value,'','code is removed from the form before request');
   calls.push({path,options});
   if(response===null)return new Promise(resolve=>{resolveFetch=resolve;});
   return response;
  },location:{replace:path=>navigations.push(path)}});
 const act=()=>submit({preventDefault(){prevented++;}});
 input.value='invalid';await act();assert.equal(input.value,'');assert.deepEqual(calls,[]);
 for(const body of [{confirmationPath:'https://elsewhere.invalid'}, {confirmationPath:privateProofPage,token:'unexpected'},
  {confirmationPath:privateProofPage+'?code=fixture'}]){
  response={status:200,redirected:false,json:async()=>body};input.value=code;
  await act();assert.equal(button.disabled,false);assert.deepEqual(navigations,[]);
 }
 response=null;input.value=code;
 const p=act();await act();
 assert.equal(calls.length,4,'disabled form ignores concurrent duplicate submission');
 resolveFetch({status:200,redirected:false,json:async()=>({confirmationPath:privateProofPage})});
 await p;assert.equal(input.value,'');assert.deepEqual(navigations,[privateProofPage]);assert.equal(prevented,6);
 const last=calls.at(-1);
 assert.equal(last.path,privateProofPair);
 assert.equal(last.options.method,'POST');
 assert.equal(last.options.mode,'same-origin');
 assert.equal(last.options.credentials,'same-origin');
 assert.equal(last.options.redirect,'error');
 assert.equal(last.options.cache,'no-store');
 assert.equal(last.options.referrerPolicy,'no-referrer');
 assert.equal(last.options.headers['Content-Type'],'application/json');
 assert.deepEqual(JSON.parse(last.options.body),{pairingCode:code});
});
