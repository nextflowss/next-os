import {
 createHash,createHmac,createPublicKey,diffieHellman,generateKeyPairSync,hkdfSync,
 KeyObject,randomBytes,randomUUID,timingSafeEqual,
} from 'node:crypto';

const protocol='nextos-staff-device-possession-v1';
const purpose='independent-key-possession';
const ttlMs=120_000;
const id=/^[A-Za-z0-9_-]{1,120}$/;
const review=/^[A-Za-z0-9_-]{22,160}$/;
const fingerprint=/^[A-Za-z0-9_-]{43}$/;
const challengeFormat=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const scopeFields=['origin','company','identity','reviewRef','channelRef','recipientRef'];
const challengeFields=['protocol','purpose',...scopeFields,'challengeId','issuedAtMs','expiresAtMs','ephemeralSpki','nonce'];
const proofFields=['challengeId','tag'];
const valid=(x,p)=>typeof x==='string'&&p.test(x);
const fixedFields=(x,fields)=>x&&Object.getPrototypeOf(x)===Object.prototype&&
 Object.keys(x).length===fields.length&&fields.every(field=>Object.hasOwn(x,field));
const exact=(a,b,fields)=>fields.every(field=>a[field]===b[field]);
const keyIs=(key,type)=>key instanceof KeyObject&&key.type===type&&key.asymmetricKeyType==='x25519';
const keySPKI=key=>key.export({format:'der',type:'spki'});
const keyRef=key=>createHash('sha256').update(keySPKI(key)).digest('base64url');

function scopeValid(scope){
 if(!scope||typeof scope.origin!=='string'||scope.origin.length>255||
    !valid(scope.company,id)||!valid(scope.identity,id)||!valid(scope.reviewRef,review)||
    !valid(scope.channelRef,fingerprint)||!valid(scope.recipientRef,fingerprint))return false;
 try{
  const u=new URL(scope.origin);
  return u.protocol==='https:'&&scope.origin===u.origin;
 }catch{return false;}
}

function safeTick(tick){return Number.isSafeInteger(tick)&&tick>0&&tick<Number.MAX_SAFE_INTEGER-ttlMs;}
function alive(challenge,tick){
 return safeTick(tick)&&safeTick(challenge.issuedAtMs)&&
  challenge.expiresAtMs===challenge.issuedAtMs+ttlMs&&
  tick>=challenge.issuedAtMs&&tick<challenge.expiresAtMs;
}
function decode(x,length){
 if(typeof x!=='string'||x.length!==Math.ceil(length*4/3)||!/^[A-Za-z0-9_-]+$/.test(x))throw Error('invalid');
 const bytes=Buffer.from(x,'base64url');
 if(bytes.length!==length||bytes.toString('base64url')!==x)throw Error('invalid');
 return bytes;
}
function tagFor(challenge,privateKey,publicKey){
 let secret,key,material;
 try{
  secret=diffieHellman({privateKey,publicKey});
  const nonce=decode(challenge.nonce,32);
  const transcript=Buffer.from(JSON.stringify(challengeFields.map(field=>challenge[field])));
  material=hkdfSync('sha256',secret,nonce,transcript,32);
  key=Buffer.from(material);
  return createHmac('sha256',key).update(transcript).digest();
 }finally{
  secret?.fill(0);key?.fill(0);
  if(material)new Uint8Array(material).fill(0);
 }
}

// An authenticated operator service constructs both initial and active scope
// from its own reviewed record and protected channel, never from a request.
export function createStaffDevicePossessionChallenge({verifiedScope,publicKey,now=Date.now}={}){
 if(!fixedFields(verifiedScope,scopeFields)||!scopeValid(verifiedScope)||
    !keyIs(publicKey,'public')||keyRef(publicKey)!==verifiedScope.recipientRef||typeof now!=='function')
  throw Error('STAFF_DEVICE_VERIFIED_SCOPE_REQUIRED');
 const tick=now();
 if(!safeTick(tick))throw Error('STAFF_DEVICE_CLOCK_REQUIRED');
 const ephemeral=generateKeyPairSync('x25519');
 const challenge=Object.freeze({protocol,purpose,...verifiedScope,challengeId:randomUUID(),issuedAtMs:tick,expiresAtMs:tick+ttlMs,
  ephemeralSpki:keySPKI(ephemeral.publicKey).toString('base64url'),nonce:randomBytes(32).toString('base64url')});
 let expected=tagFor(challenge,ephemeral.privateKey,publicKey);
 const cancel=()=>{expected?.fill(0);expected=null;};
 const expiry=setTimeout(cancel,ttlMs);
 expiry.unref();
 function dispose(){clearTimeout(expiry);cancel();}
 return {challenge,cancel:dispose,verifyOnce(proof,activeScope){
  if(expected===null)return false;
  try{
   return alive(challenge,now())&&fixedFields(activeScope,scopeFields)&&exact(challenge,activeScope,scopeFields)&&
     fixedFields(proof,proofFields)&&proof.challengeId===challenge.challengeId&&
     timingSafeEqual(expected,decode(proof.tag,32));
  }catch{return false;}
  finally{dispose();}
 }};
}

// The recipient device must get expectedScope from its independently
// authenticated channel, not by copying fields out of an untrusted challenge.
export function answerStaffDevicePossessionChallenge({challenge,expectedScope,privateKey,now=Date.now}={}){
 let proof;
 try{
  if(!fixedFields(challenge,challengeFields)||!fixedFields(expectedScope,scopeFields)||!scopeValid(expectedScope)||
    challenge.protocol!==protocol||challenge.purpose!==purpose||!exact(challenge,expectedScope,scopeFields)||
    !valid(challenge.challengeId,challengeFormat)||!alive(challenge,now())||
    !keyIs(privateKey,'private')||keyRef(createPublicKey(privateKey))!==expectedScope.recipientRef)
   return null;
  const spki=decode(challenge.ephemeralSpki,44);
  const publicKey=createPublicKey({key:spki,type:'spki',format:'der'});
  if(!keyIs(publicKey,'public')||!keySPKI(publicKey).equals(spki))return null;
  proof=tagFor(challenge,privateKey,publicKey);
  return {challengeId:challenge.challengeId,tag:proof.toString('base64url')};
 }catch{return null;}
 finally{proof?.fill(0);}
}
