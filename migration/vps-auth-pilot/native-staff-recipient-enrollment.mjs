import {createHash,KeyObject} from 'node:crypto';
import {createStaffDevicePossessionChallenge} from './native-staff-device-possession.mjs';

const googleIssuer='https://accounts.google.com';
const subject=/^[A-Za-z0-9_-]{1,255}$/;
const audience=/^[A-Za-z0-9_-]{1,170}\.apps\.googleusercontent\.com$/;
const id=/^[A-Za-z0-9_-]{1,120}$/;
const ref=/^[A-Za-z0-9_-]{22,160}$/;
const channel=/^[A-Za-z0-9_-]{43}$/;
const recipientRole=/^nextos_staff_recipient_[a-z0-9_]{1,30}$/;
const positiveMs=value=>Number.isSafeInteger(value)&&value>0&&value<Number.MAX_SAFE_INTEGER-300_000;
const x25519Public=key=>key instanceof KeyObject&&key.type==='public'&&key.asymmetricKeyType==='x25519';
const same=(a,b,fields)=>fields.every(key=>a[key]===b[key]);
const exact=(value,fields)=>value&&Object.getPrototypeOf(value)===Object.prototype&&
 Reflect.ownKeys(value).length===fields.length&&fields.every(key=>{
  const property=Object.getOwnPropertyDescriptor(value,key);
  return property&&Object.hasOwn(property,'value');
 });
const match=(value,pattern)=>typeof value==='string'&&pattern.test(value);
const reviewFields=['reviewRef','reviewVersion','status','role','company','identity','profile','issuer','subject',
 'recipientRole','recipientRef','expiresAtMs','publicKey'];
const authFields=['provider','issuer','subject','audience','purpose','channelRef','authenticatedAtMs','expiresAtMs'];
const boundFields=['reviewRef','reviewVersion','role','company','identity','profile','issuer','subject',
 'recipientRole','recipientRef','expiresAtMs'];
const sessionFreshnessMs=300_000;

function getOrigin(value){
 if(typeof value!=='string'||value.length>255)return null;
 try{
  const u=new URL(value);
  return u.protocol==='https:'&&u.origin===value?u.origin:null;
 }catch{return null;}
}

function verifiedReview(row,reviewRef,tick){
 if(!exact(row,reviewFields)||row.reviewRef!==reviewRef||!match(row.reviewVersion,ref)||
  row.status!=='approved_pending_device'||row.role!=='producao'||!match(row.company,id)||
  !match(row.identity,id)||!match(row.profile,id)||row.issuer!==googleIssuer||!match(row.subject,subject)||
  !match(row.recipientRole,recipientRole)||!match(row.recipientRef,channel)||
  !positiveMs(row.expiresAtMs)||tick>=row.expiresAtMs||!x25519Public(row.publicKey))return null;
 const keyFingerprint=createHash('sha256').update(row.publicKey.export({format:'der',type:'spki'})).digest('base64url');
 return keyFingerprint===row.recipientRef?row:null;
}

function verifiedChannel(row,reviewedGoogleAudience,tick){
 if(!exact(row,authFields)||row.provider!=='google'||row.issuer!==googleIssuer||!match(row.subject,subject)||
  row.audience!==reviewedGoogleAudience||row.purpose!=='private_recipient_enrollment'||!match(row.channelRef,channel)||
  !positiveMs(row.authenticatedAtMs)||!positiveMs(row.expiresAtMs)||
  row.authenticatedAtMs>tick||tick>=row.expiresAtMs||tick-row.authenticatedAtMs>=sessionFreshnessMs)return null;
 return row;
}

// No HTTP surface, OIDC token parser, credentials or default adapters.
// These are server-side capability objects, not request data:
// - authenticatedSessions: retrieves an existing session verified by the
//   authorized Google OIDC provider flow and bound to the protected channel.
// - operatorReviews: independently reviewed exact subject/tenant/profile,
//   approved recipient-role/key binding; not an e-mail lookup.
// - approvals: owner-only atomic compare-and-record; see the exact contract
//   in NATIVE-STAFF-RECIPIENT-ENROLLMENT.md (no direct table writer here).
export function createProtectedStaffRecipientEnrollment({
 origin,reviewedGoogleAudience,authenticatedSessions,operatorReviews,approvals,now=Date.now,
}={}){
 const canonicalOrigin=getOrigin(origin);
 if(!canonicalOrigin||!match(reviewedGoogleAudience,audience)||typeof now!=='function'||
    typeof authenticatedSessions?.resolveVerifiedGoogle!=='function'||
    typeof operatorReviews?.getApprovedRecipient!=='function'||
    typeof approvals?.recordDeviceVerifiedOnce!=='function')
  throw Error('STAFF_RECIPIENT_PROTECTED_OPERATOR_REQUIRED');

 async function resolve(reviewRef,authenticatedHandle){
  const [reviewed,session]=await Promise.all([operatorReviews.getApprovedRecipient(reviewRef),
   authenticatedSessions.resolveVerifiedGoogle(authenticatedHandle)]);
  const tick=now();
  if(!positiveMs(tick))return null;
  const review=verifiedReview(reviewed,reviewRef,tick);
  const auth=verifiedChannel(session,reviewedGoogleAudience,tick);
  if(!review||!auth||review.issuer!==auth.issuer||review.subject!==auth.subject)return null;
  return {review,auth,tick,
   scope:{origin:canonicalOrigin,company:review.company,identity:review.identity,
    reviewRef,channelRef:auth.channelRef,recipientRef:review.recipientRef}};
 }

 return Object.freeze({
  async begin(input){
   if(!exact(input,['reviewRef','authenticatedHandle'])||!match(input.reviewRef,ref)||!match(input.authenticatedHandle,channel))return null;
   const {reviewRef,authenticatedHandle}=input;
   try{
    const initial=await resolve(reviewRef,authenticatedHandle);
    if(!initial)return null;
    const possession=createStaffDevicePossessionChallenge({verifiedScope:initial.scope,publicKey:initial.review.publicKey,now});
    // Snapshot data only, never retain mutable store rows returned by adapters.
    const reviewed=Object.freeze({...initial.review});
    const verified=Object.freeze({...initial.auth});
    let pending=true;
    function cancel(){pending=false;possession.cancel();}
    return Object.freeze({challenge:possession.challenge,cancel,async complete(proof){
     if(!pending)return {status:'denied'};
     pending=false;
     try{
      const current=await resolve(reviewRef,authenticatedHandle);
      if(!current||!same(reviewed,current.review,boundFields)||!same(verified,current.auth,authFields)||
         !possession.verifyOnce(proof,current.scope))return {status:'denied'};
      const expiresAtMs=Math.min(current.tick+300_000,current.review.expiresAtMs,
       current.auth.expiresAtMs,current.auth.authenticatedAtMs+sessionFreshnessMs);
      const tick=now();
      if(!positiveMs(tick)||tick<current.tick||tick>=expiresAtMs)return {status:'denied'};
      // This is an approval to issue later, not an invite or login credential.
      // The atomic writer must independently compare every referenced scope,
      // revision and active channel at commit; a flag alone cannot be stored.
      const binding=Object.freeze({approvalRef:reviewRef,reviewVersion:reviewed.reviewVersion,
       identity:reviewed.identity,company:reviewed.company,profile:reviewed.profile,role:reviewed.role,
       recipientRef:reviewed.recipientRef,recipientRole:reviewed.recipientRole,
       channelRef:verified.channelRef,challengeId:possession.challenge.challengeId,expiresAtMs});
      try{
       const written=await approvals.recordDeviceVerifiedOnce(binding);
       if(written===true)return {status:'approval_recorded',approvalRef:reviewRef};
       if(written===false)return {status:'denied'};
       return {status:'approval_unconfirmed',approvalRef:reviewRef};
      }catch{return {status:'approval_unconfirmed',approvalRef:reviewRef};}
     }catch{return {status:'denied'};}
     finally{cancel();}
    }});
   }catch{return null;}
  },
 });
}
