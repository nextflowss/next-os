import {createGoogleStaffInvitationIssuer} from './native-staff-invitation-issuer.mjs';

const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const reference=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{22,160}$/.test(x);
const maxReviewMs=5*60*1000;

// No route or default transport. Only wire this in an operator context after
// trusted receipt storage and authenticated, access-controlled delivery exist.
// The proof resolver cannot be supplied by the recipient or a public request.
export function createProtectedStaffEnrollment({pool,approvalStore,transport,stagedProduction=false,now=Date.now}={}){
 if(typeof pool?.query!=='function'||typeof approvalStore?.findVerified!=='function'||
  typeof approvalStore?.claimDelivery!=='function'||typeof transport?.deliverPrivate!=='function'||typeof stagedProduction!=='boolean'||typeof now!=='function')
  throw Error('STAFF_ENROLLMENT_NOT_CONFIGURED');
 const lookup=async({identity,company,approvalRef})=>{
  try{
   const a=await approvalStore.findVerified(approvalRef,{identity,company});
   const clock=now();
   if(!a||a.status!=='verified'||a.approvalRef!==approvalRef||a.identity!==identity||a.company!==company||
    !reference(a.recipientRef)||a.channel!=='private_verified'||!Number.isSafeInteger(clock)||
    !Number.isSafeInteger(a.expiresAtMs)||a.expiresAtMs<=clock||a.expiresAtMs-clock>maxReviewMs)return null;
   return {recipientRef:a.recipientRef,expiresAtMs:a.expiresAtMs};
  }catch{return null;}
 };
 return {
  async issue({identity,company,approvalRef}={}){
   if(!validId(identity)||!validId(company)||!reference(approvalRef))return {status:'denied'};
   const checked=await lookup({identity,company,approvalRef});
   if(!checked)return {status:'denied'};
   const issuer=createGoogleStaffInvitationIssuer({pool,...(stagedProduction?{stagedApprovalRef:approvalRef}:{}),deliver:async({identity,company,receipt,expiresAt,code})=>{
    const verified=await lookup({identity,company,approvalRef});
    if(!verified||verified.recipientRef!==checked.recipientRef||verified.expiresAtMs!==checked.expiresAtMs)
     return false;
    // The trusted protected store atomically burns this approval for this
    // receipt if its full scope/destination/version still match. A lost reply
    // is not confirmation. The issuer will revoke instead of sending.
    if(await approvalStore.claimDelivery({approvalRef,identity,company,recipientRef:checked.recipientRef,
      expiresAtMs:checked.expiresAtMs,receipt})!==true)return false;
    // Only the bound verified destination and the existing one-time code;
    // no e-mail lookup, URL, generic provider fallback or public response.
    return await transport.deliverPrivate({recipientRef:checked.recipientRef,receipt,expiresAt,code})===true;
   }});
   return issuer.issue({identity,company});
  },
 };
}
