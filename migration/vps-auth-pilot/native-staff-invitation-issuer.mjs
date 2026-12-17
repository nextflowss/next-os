import {createHash,randomBytes,randomUUID} from 'node:crypto';

const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const validReceipt=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);

// Offline/operator adapter; no public HTTP route, default transport, stdout or
// stored plaintext. The deployment must provide a protected recipient delivery.
export function createGoogleStaffInvitationIssuer({pool,deliver,stagedApprovalRef}){
 if(typeof pool?.query!=='function'||typeof deliver!=='function'||
  (stagedApprovalRef!==undefined&&(typeof stagedApprovalRef!=='string'||!/^[A-Za-z0-9_-]{22,160}$/.test(stagedApprovalRef))))throw TypeError('Dedicated issuance and delivery capabilities required');
 async function revoke({company,receipt}){
  if(!validId(company)||!validReceipt(receipt))return false;
  const r=await pool.query(stagedApprovalRef===undefined
   ?'SELECT nextos_auth.revoke_google_staff_invitation($1,$2) AS revoked'
   :'SELECT nextos_auth.revoke_staged_google_staff_invitation($1,$2) AS revoked',[company,receipt]);
  return r.rows.length===1&&r.rows[0].revoked===true;
 }
 return {revoke,async issue({identity,company}){
  if(!validId(identity)||!validId(company))return {status:'denied'};
  const receipt=randomUUID();
  const secret=randomBytes(32).toString('base64url');
  const tokenHash=createHash('sha256').update(secret).digest('hex');
  let result;
  try{result=stagedApprovalRef===undefined
   ?await pool.query('SELECT nextos_auth.issue_google_staff_invitation($1,$2,$3,$4) AS expiry',[identity,company,tokenHash,receipt])
   :await pool.query('SELECT nextos_auth.issue_staged_google_staff_invitation($1,$2,$3,$4,$5) AS expiry',[identity,company,tokenHash,receipt,stagedApprovalRef]);}
  catch{
   // The DB response may be lost after commit; never deliver in that state.
   try{if(await revoke({company,receipt}))return {status:'issuance_unconfirmed_revoked',receipt};}
   catch{/* The opaque receipt is safe for private reconciliation. */}
   return {status:'issuance_unconfirmed_review',receipt};
  }
  if(result.rows.length!==1||result.rows[0].expiry==null)return {status:'denied'};
  const expiry=new Date(result.rows[0].expiry);
  try{
   if(!Number.isFinite(expiry.valueOf())||await deliver({identity,company,receipt,expiresAt:expiry.toISOString(),code:company+'.'+secret})!==true)throw Error('Delivery unconfirmed');
  }catch{
   try{if(await revoke({company,receipt}))return {status:'delivery_unconfirmed_revoked',receipt};}
   catch{/* Receipt lets the supervising operator reconcile the uncertain state. */}
   return {status:'delivery_unconfirmed_review',receipt};
  }
  return {status:'delivered',receipt,expiresAt:expiry.toISOString()};
 }};
}
