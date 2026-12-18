import {createHash,timingSafeEqual} from 'node:crypto';

export const privateGoogleProofSeconds=15*60;
const channelCookie='__Host-nextos_private_proof';
const symbol=/^[A-Za-z0-9_-]{43}$/;
const sha256=/^[a-f0-9]{64}$/;
const subjectId=/^[A-Za-z0-9_-]{1,255}$/;
const knownIssuer='https://accounts.google.com';
const digest=value=>createHash('sha256').update(value).digest('hex');
const is=(value,pattern)=>typeof value==='string'&&pattern.test(value);

function readChannelCookie(req){
 const raw=req?.headers?.cookie;
 if(typeof raw!=='string'||raw.length>8192||req.headers.authorization!==undefined)return null;
 const found=raw.split(';').map(part=>part.trim()).filter(part=>part.startsWith(channelCookie+'='));
 const value=found.length===1?found[0].slice(channelCookie.length+1):null;
 return is(value,symbol)?value:null;
}

// This validates a private session issued elsewhere. It cannot generate or
// attach a cookie, select a holder/profile, insert grants, or open Next OS.
export function createPrivateGoogleProofChannel({sessions,receiptWriter,now=Date.now}={}){
 if(typeof sessions?.resolveIssuedSession!=='function'||typeof receiptWriter?.recordOnce!=='function'||typeof now!=='function')
  throw Error('PRIVATE_GOOGLE_PROOF_CHANNEL_UNAVAILABLE');
 return Object.freeze({
  async resolvePrivateChannel(req){
   const token=readChannelCookie(req);
   if(!token)return null;
   const presented=digest(token);
   const row=await sessions.resolveIssuedSession(presented);
   const tick=now();
   if(!row||row.purpose!=='google_identity_only'||row.revoked!==false||
     !is(row.channelRef,symbol)||!is(row.bearerDigest,sha256)||
     !Number.isSafeInteger(row.issuedAtMs)||!Number.isSafeInteger(row.expiresAtMs)||!Number.isSafeInteger(tick)||
     row.issuedAtMs>tick||row.expiresAtMs<=tick||row.expiresAtMs-row.issuedAtMs>privateGoogleProofSeconds*1000||
     !timingSafeEqual(Buffer.from(row.bearerDigest,'hex'),Buffer.from(presented,'hex')))return null;
   return row.channelRef;
  },
  async recordVerifiedSubjectOnce({channelRef,issuer,subject}={}){
   if(!is(channelRef,symbol)||issuer!==knownIssuer||!is(subject,subjectId))return false;
   // Store only a digest with the fixed issuer. The operator-controlled writer
   // must commit once against the same, still-live reviewed channel reference.
   // Compare again to verified Google evidence before any later binding.
   return await receiptWriter.recordOnce({channelRef,issuer,subjectDigest:digest(subject)})===true;
  },
 });
}
