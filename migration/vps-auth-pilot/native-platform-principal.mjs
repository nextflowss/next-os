import {createHash} from 'node:crypto';

const tokenPattern=/^[A-Za-z0-9_-]{43}$/;
const companyPattern=/^[A-Za-z0-9_-]{1,120}$/;

// Read-only internal boundary, not wired to the server or any route.
// Supply a future dedicated pool with EXECUTE on this one boolean function.
// Do not use this as independent approval for writes or HTTP side effects.
export function createPrincipalContextReader({pool}={}){
 if(typeof pool?.query!=='function')throw TypeError('Dedicated principal read pool required');
 return async function canReadPrincipalContext({sessionToken,companyId}={}){
  if(typeof sessionToken!=='string'||!tokenPattern.test(sessionToken)||
   typeof companyId!=='string'||!companyPattern.test(companyId))return false;
  try{
   const hash=createHash('sha256').update(sessionToken).digest('hex');
   const {rows}=await pool.query(
    'SELECT nextos_platform.can_read_principal_context($1,$2) AS allowed',[hash,companyId]);
   return Array.isArray(rows)&&rows.length===1&&rows[0]?.allowed===true;
  }catch{return false;}
 };
}

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const digest=/^[a-f0-9]{64}$/;
export const renewalPrincipalFunctions=Object.freeze({
 issuer:'nextos_platform.issue_renewal_google_principal_session',
 reservation:'nextos_platform.is_renewal_google_principal',
});

// Intentionally separate from the normal social issuer. Only call this from
// the verified Google callback using the server-selected private grant UUID.
export function createGooglePrincipalSessionIssuer({pool,grantId,renewalOnly=false}={}){
 if(typeof pool?.query!=='function'||typeof grantId!=='string'||!uuid.test(grantId)||typeof renewalOnly!=='boolean')
  throw TypeError('Dedicated principal issuer pool and private grant required');
 const issue=renewalOnly?renewalPrincipalFunctions.issuer:'nextos_platform.issue_google_principal_session';
 return async function issueGooglePrincipalSession({issuer,subject,tokenHash,expires}={}){
  if(issuer!=='https://accounts.google.com'||typeof subject!=='string'||subject.length<1||
   subject.length>255||typeof tokenHash!=='string'||!digest.test(tokenHash)||
   !Number.isSafeInteger(expires)||!Number.isFinite(new Date(expires).valueOf()))return false;
  const {rows}=await pool.query(
   'SELECT '+issue+'($1,$2,$3,$4,$5::timestamptz) AS granted',
   [grantId,issuer,subject,tokenHash,new Date(expires)]);
  return Array.isArray(rows)&&rows.length===1&&rows[0]?.granted===true;
 };
}

// Distinguish the explicitly reserved original principal from regular staff
// after the OIDC token is verified. Missing or broken reservation is not an
// "ordinary user" answer. No e-mail or caller-selected grant enters this call.
export function createGooglePrincipalReservationCheck({pool,grantId,renewalOnly=false}={}){
 if(typeof pool?.query!=='function'||typeof grantId!=='string'||!uuid.test(grantId)||typeof renewalOnly!=='boolean')
  throw TypeError('Dedicated principal issuer pool and private grant required');
 const reserve=renewalOnly?renewalPrincipalFunctions.reservation:'nextos_platform.is_configured_google_principal';
 return async function isReservedGooglePrincipal({issuer,subject}={}){
  if(issuer!=='https://accounts.google.com'||typeof subject!=='string'||subject.length<1||subject.length>255)
   throw Error('Principal reservation unavailable');
  const {rows}=await pool.query(
   'SELECT '+reserve+'($1,$2,$3) AS reserved',[grantId,issuer,subject]);
  if(!Array.isArray(rows)||rows.length!==1||typeof rows[0]?.reserved!=='boolean')
   throw Error('Principal reservation unavailable');
  return rows[0].reserved;
 };
}
