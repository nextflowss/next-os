import {createHash,timingSafeEqual,X509Certificate} from 'node:crypto';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const fingerprint=/^[a-f0-9]{64}$/;
const forwardHeaders=['forwarded','x-forwarded-for','x-forwarded-host','x-forwarded-proto'];
export const privatePlatformOrigins=Object.freeze(['https://nextflowss.com','https://www.nextflowss.com']);
const blocked=()=>Error('PRIVATE_PLATFORM_ACTIVATION_CONFIG_INVALID');

export const privatePlatformApprovalSignature='nextos_platform.is_principal_digest_nomination_armed(uuid,uuid)';

// A distinct, direct TLS listener authenticates a single independently reviewed
// browser certificate. The database approval and verified Google subject are
// still required; this certificate cannot issue or activate an account.
export function createPrivatePlatformMtls({origin,authorization,issuerPool,grantId}={}){
 const keys=Object.keys(authorization??{});
 if(!privatePlatformOrigins.includes(origin)||keys.length!==3||
    typeof authorization.clientCa!=='string'||authorization.clientCa.length>32768||
    typeof authorization.approvalRef!=='string'||!uuid.test(authorization.approvalRef)||
    typeof grantId!=='string'||!uuid.test(grantId)||
    typeof authorization.clientFingerprint!=='string'||!fingerprint.test(authorization.clientFingerprint)||typeof issuerPool?.query!=='function')throw blocked();
 const host=new URL(origin).host;
 const ca=new X509Certificate(authorization.clientCa);
 if(!ca.ca||ca.toString().trim()!==authorization.clientCa.trim()||
    Date.parse(ca.validFrom)>Date.now()||Date.parse(ca.validTo)<=Date.now())throw blocked();
 const {approvalRef,clientFingerprint}=authorization;
 const expected=Buffer.from(clientFingerprint,'hex');
 const ref=createHash('sha256').update('nextos-private-reviewed-browser\0')
  .update(origin+'\0').update(grantId).update(approvalRef).update(expected).digest('base64url');
 return Object.freeze({
  tls:Object.freeze({ca:ca.toString(),requestCert:true,rejectUnauthorized:true}),
  capability:Object.freeze({
   resolveReviewedBrowser(req){
    const socket=req?.socket,headers=req?.headers;
    if(!headers||headers.host!==host||headers.authorization!==undefined||
       forwardHeaders.some(header=>headers[header]!==undefined)||
       socket?.encrypted!==true||socket.authorized!==true||
       socket.remoteAddress!=='127.0.0.1'||socket.servername!==host)return null;
    const cert=socket.getPeerX509Certificate?.();
    if(!cert||cert.ca!==false||!Buffer.isBuffer(cert.raw)||!cert.raw.length)return null;
    const observed=createHash('sha256').update(cert.raw).digest();
    return timingSafeEqual(observed,expected)?ref:null;
   },
   async hasArmedApproval(value){
    if(value!==ref)return false;
    const {rows}=await issuerPool.query(
     'SELECT nextos_platform.is_principal_digest_nomination_armed($1::uuid,$2::uuid) AS armed',
     [grantId,approvalRef]);
    return rows?.length===1&&rows[0]?.armed===true;
   },
  }),
 });
}
