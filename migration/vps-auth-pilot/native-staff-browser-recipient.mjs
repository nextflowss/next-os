// Optional, unmounted browser recipient client. No persistence, DOM fields,
// clipboard, logs, public route, or fallback to a displayed invitation.
const encoder=new TextEncoder();
const decoder=new TextDecoder('utf-8',{fatal:true});
const challengeFormat='nextos-staff-device-possession-v1';
const purpose='independent-key-possession';
const envelopeFormat='nextos-staff-enrollment-sealed-v1';
const ttl=120000;
const ids=/^[A-Za-z0-9_-]{1,120}$/;
const references=/^[A-Za-z0-9_-]{22,160}$/;
const fingerprint=/^[A-Za-z0-9_-]{43}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const localScopeFields=['origin','company','identity','reviewRef','channelRef'];
const scopeFields=[...localScopeFields,'recipientRef'];
const challengeFields=['protocol','purpose',...scopeFields,'challengeId','issuedAtMs','expiresAtMs','ephemeralSpki','nonce'];
const envelopeHeader=['format','recipientRef','receipt','expiresAt','ephemeralSpki','salt','iv'];
const envelopeFields=[...envelopeHeader,'ciphertext','tag'];
const googleTarget='https://accounts.google.com/o/oauth2/v2/auth';
const field=(s,re)=>typeof s==='string'&&re.test(s);
const shape=(x,fields)=>x&&Object.getPrototypeOf(x)===Object.prototype&&
 Object.keys(x).length===fields.length&&fields.every(name=>Object.hasOwn(x,name));
const transcript=(x,fields)=>encoder.encode(JSON.stringify(fields.map(name=>x[name])));
const safeTick=x=>Number.isSafeInteger(x)&&x>0&&x<Number.MAX_SAFE_INTEGER-ttl;
const current=(challenge,tick)=>safeTick(tick)&&safeTick(challenge.issuedAtMs)&&
 challenge.expiresAtMs===challenge.issuedAtMs+ttl&&tick>=challenge.issuedAtMs&&tick<challenge.expiresAtMs;
const sameBytes=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const bytesField=b=>(b>=65&&b<=90)||(b>=97&&b<=122)||(b>=48&&b<=57)||b===45||b===95;
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
function decode(value,min,max=min){
 if(typeof value!=='string'||value.length>Math.ceil(max*4/3)||!/^[A-Za-z0-9_-]+$/.test(value))throw Error('invalid');
 const raw=atob(value.replaceAll('-','+').replaceAll('_','/'));
 const out=Uint8Array.from(raw,c=>c.charCodeAt(0));
 if(out.length<min||out.length>max||b64(out)!==value)throw Error('invalid');
 return out;
}
function scopeValid(scope,origin){
 if(!shape(scope,localScopeFields)||scope.origin!==origin||
  !field(scope.company,ids)||!field(scope.identity,ids)||!field(scope.reviewRef,references)||!field(scope.channelRef,fingerprint))
  return false;
 try{const url=new URL(origin);return url.protocol==='https:'&&url.origin===origin;}catch{return false;}
}
async function importEphemeral(subtle,serialized){
 const der=decode(serialized,44);
 const key=await subtle.importKey('spki',der,{name:'X25519'},true,[]);
 if(!sameBytes(new Uint8Array(await subtle.exportKey('spki',key)),der))throw Error('invalid');
 return key;
}
async function derive(subtle,privateKey,publicKey,info,salt,algorithm,usage){
 const bits=new Uint8Array(await subtle.deriveBits({name:'X25519',public:publicKey},privateKey,256));
 try{
  const material=await subtle.importKey('raw',bits,'HKDF',false,['deriveKey']);
  return await subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt,info},material,algorithm,false,[usage]);
 }finally{bits.fill(0);}
}
async function jsonBounded(r,limit){
 const type=r.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
 if(type!=='application/json'||!r.body?.getReader)throw Error('invalid');
 const out=new Uint8Array(limit);
 const reader=r.body.getReader();
 let n=0;
 try{
  while(true){
   const {done,value}=await reader.read();
   if(done)break;
   if(value.length>limit-n)throw Error('invalid');
   out.set(value,n);n+=value.length;
  }
  return JSON.parse(decoder.decode(out.subarray(0,n)));
 }finally{try{await reader.cancel();}finally{reader.releaseLock();}}
}
function post(origin,path,transport,signal,options={}){
 return transport(origin+path,{method:'POST',mode:'same-origin',credentials:'same-origin',cache:'no-store',
  redirect:'error',referrerPolicy:'no-referrer',signal,...options});
}
function endOf(value,tick){
 if(typeof value!=='string'||value.length!==24||!safeTick(tick))throw Error('invalid');
 const t=Date.parse(value);
 if(!Number.isFinite(t)||new Date(t).toISOString()!==value||t<=tick||t-tick>30*60*1000+5000)throw Error('invalid');
 return t;
}
async function unwrap(subtle,packet,ref,receipt,privateKey,tick){
 if(!shape(packet,envelopeFields)||packet.format!==envelopeFormat||packet.recipientRef!==ref||
  packet.receipt!==receipt)throw Error('invalid');
 const expires=endOf(packet.expiresAt,tick);
 const publicKey=await importEphemeral(subtle,packet.ephemeralSpki);
 const info=transcript(packet,envelopeHeader);
 const key=await derive(subtle,privateKey,publicKey,info,decode(packet.salt,32),{name:'AES-GCM',length:256},'decrypt');
 const ciphertext=decode(packet.ciphertext,45,164),tag=decode(packet.tag,16);
 const combined=new Uint8Array(ciphertext.length+16);
 combined.set(ciphertext);combined.set(tag,ciphertext.length);
 const clear=new Uint8Array(await subtle.decrypt({name:'AES-GCM',iv:decode(packet.iv,12),additionalData:info,tagLength:128},key,combined));
 return {clear,expires};
}
function startBody(clear,company){
 const prefix=encoder.encode(company+'.');
 if(clear.length!==prefix.length+43||!sameBytes(clear.subarray(0,prefix.length),prefix)||
  !clear.subarray(prefix.length).every(bytesField))throw Error('invalid');
 const open=encoder.encode('{"invitation":"'),close=encoder.encode('"}');
 const body=new Uint8Array(open.length+clear.length+close.length);
 body.set(open);body.set(clear,open.length);body.set(close,open.length+clear.length);
 return body;
}

// reviewedScope and the later receipt come from the protected operator session,
// not from the challenge, packet, URL, or user-entered fields.
export async function createBrowserStaffRecipientSession({reviewedScope,browser=globalThis.window,now=Date.now}={}){
 const origin=browser?.location?.origin,subtle=browser?.crypto?.subtle;
 if(!browser?.isSecureContext||browser.top!==browser||typeof browser.fetch!=='function'||
  typeof browser.location?.assign!=='function'||!subtle||typeof now!=='function'||!scopeValid(reviewedScope,origin))
  throw Error('STAFF_RECIPIENT_SECURE_SCOPE_REQUIRED');
 const transport=browser.fetch.bind(browser);
 const generated=await subtle.generateKey({name:'X25519'},false,['deriveBits']);
 let privateKey=generated.privateKey;
 if(privateKey.extractable||!privateKey.usages.includes('deriveBits'))throw Error('STAFF_RECIPIENT_PRIVATE_KEY_REQUIRED');
 const pub=new Uint8Array(await subtle.exportKey('spki',generated.publicKey));
 const recipientRef=b64(new Uint8Array(await subtle.digest('SHA-256',pub)));
 const scope=Object.freeze({...reviewedScope,recipientRef});
 const device=Object.freeze({recipientRef,publicKeySpki:b64(pub)});
 const stop=new AbortController();
 let state='created',proofWindow,google,googleUntil;
 function cancel(){
  state='closed';privateKey=null;proofWindow=null;google=null;stop.abort();
 }
 async function answerOnce(challenge){
  if(state!=='created')return null;
  state='answering';
  try{
   if(!shape(challenge,challengeFields)||challenge.protocol!==challengeFormat||challenge.purpose!==purpose||
     !scopeFields.every(x=>challenge[x]===scope[x])||!field(challenge.challengeId,uuid)||!current(challenge,now()))
    throw Error('invalid');
   // Snapshot the authenticated transcript before asynchronous WebCrypto.
   const checked=Object.freeze({...challenge});
   const info=transcript(checked,challengeFields);
   const ephemeral=await importEphemeral(subtle,checked.ephemeralSpki);
   const key=await derive(subtle,privateKey,ephemeral,info,decode(checked.nonce,32),
    {name:'HMAC',hash:'SHA-256',length:256},'sign');
   const tag=new Uint8Array(await subtle.sign('HMAC',key,info));
   try{
    if(state!=='answering'||!current(checked,now()))throw Error('invalid');
    proofWindow=checked;
    state='proved';
    return {challengeId:checked.challengeId,tag:b64(tag)};
   }finally{tag.fill(0);}
  }catch{cancel();return null;}
 }
 async function takeAndStart(expectedReceipt){
  if(state!=='proved')return false;
  state='opening';
  let clear,body;
  try{
   if(!field(expectedReceipt,uuid)||!current(proofWindow,now()))throw Error('invalid');
   const reply=await post(origin,'/auth/first-access/envelope',transport,stop.signal);
   if(reply.status!==200||state!=='opening')throw Error('invalid');
   const packet=await jsonBounded(reply,1536);
   const unwrapped=await unwrap(subtle,packet,recipientRef,expectedReceipt,privateKey,now());
   clear=unwrapped.clear;privateKey=null;
   if(state!=='opening'||!current(proofWindow,now())||now()>=unwrapped.expires)throw Error('invalid');
   body=startBody(clear,scope.company);clear.fill(0);
   const start=await post(origin,'/auth/first-access/google',transport,stop.signal,
    {headers:{'Content-Type':'application/json'},body});
   body.fill(0);
   if(start.status!==200||state!=='opening'||!current(proofWindow,now()))throw Error('invalid');
   const data=await jsonBounded(start,4800),target=data?.authorizeUrl;
   if(typeof target!=='string'||target.length>4096)throw Error('invalid');
   const url=new URL(target);
   if(url.username||url.password||url.hash||url.origin+url.pathname!==googleTarget||
    state!=='opening'||!current(proofWindow,now()))throw Error('invalid');
   google=url.href;googleUntil=Math.min(proofWindow.expiresAtMs,unwrapped.expires,now()+30000);proofWindow=null;
   state='ready';return true;
  }catch{cancel();return false;}
  finally{clear?.fill(0);body?.fill(0);privateKey=null;}
 }
 function continueToGoogle(){
  if(state!=='ready'||!safeTick(now())||now()>=googleUntil){cancel();return false;}
  const target=google;cancel();
  try{browser.location.assign(target);return true;}catch{return false;}
 }
 return Object.freeze({device,answerOnce,takeAndStart,continueToGoogle,cancel});
}
