import {
 allowedStaffRecipientBootstrapOrigin,exactBootstrapFields,staffRecipientBootstrapOrigin,staffRecipientBootstrapPath,staffRecipientBootstrapTtlMs,
 staffRecipientBootstrapVersion,validBootstrapTick,validStaffRecipientBootstrap,
} from './native-staff-recipient-bootstrap-contract.mjs';
import {createPrivateStaffEnvelopeHttp,staffEnvelopePath} from './native-staff-envelope-http.mjs';

const protectedHeaders={
 'Cache-Control':'private, no-store',
 'Content-Type':'application/json; charset=utf-8',
 'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
 'Cross-Origin-Resource-Policy':'same-origin',
 'Referrer-Policy':'no-referrer',
 'X-Content-Type-Options':'nosniff',
};
function reply(res,status,body){res.writeHead(status,protectedHeaders);res.end(JSON.stringify(body));}
const deny=res=>reply(res,404,{error:'not_found'});

// Unmounted and read-only. authorizeBootstrap must independently verify the
// server-side recipient session AND the current reviewed staff target. The
// same-origin headers are request isolation, not proof of human identity.
export function createPrivateStaffRecipientBootstrapHttp({authorizeBootstrap,origin=staffRecipientBootstrapOrigin,now=Date.now}={}){
 if(!allowedStaffRecipientBootstrapOrigin(origin)||typeof authorizeBootstrap!=='function'||typeof now!=='function')
  throw Error('STAFF_RECIPIENT_BOOTSTRAP_CAPABILITY_REQUIRED');
 const host=new URL(origin).host;
 return async (req,res)=>{
  const h=req.headers;
  if(req.method!=='POST'||req.url!==staffRecipientBootstrapPath||req.socket?.encrypted!==true||
    h?.host!==host||h.origin!==origin||h['sec-fetch-site']!=='same-origin'||
    typeof h.cookie!=='string'||!h.cookie.trim()||h.authorization!==undefined||h['transfer-encoding']!==undefined||
    (h['content-length']!==undefined&&h['content-length']!=='0'))return deny(res);
  try{
   const claim=await authorizeBootstrap(req);
   const tick=now();
   if(!exactBootstrapFields(claim,['verified','purpose','role','scope','authenticatedAtMs','expiresAtMs'])||
    claim.verified!==true||claim.purpose!=='private_recipient_enrollment'||claim.role!=='producao'||
    !validBootstrapTick(tick)||!validBootstrapTick(claim.authenticatedAtMs)||!validBootstrapTick(claim.expiresAtMs)||
    claim.authenticatedAtMs>tick||tick-claim.authenticatedAtMs>=staffRecipientBootstrapTtlMs)return deny(res);
   const body={version:staffRecipientBootstrapVersion,scope:claim.scope,
    expiresAtMs:Math.min(claim.expiresAtMs,claim.authenticatedAtMs+staffRecipientBootstrapTtlMs)};
   return validStaffRecipientBootstrap(body,tick,origin)?reply(res,200,body):deny(res);
  }catch{return deny(res);}
 };
}

// Optional candidate composition. The resolver is provided by a separately
// reviewed private ingress/session deployment, never inferred from headers.
export function withPrivateStaffRecipientBootstrap(fallback,{authorizeBootstrap,authorizeEnvelopeRecipient,origin=staffRecipientBootstrapOrigin,now=Date.now}={}){
 if(typeof fallback!=='function'||!allowedStaffRecipientBootstrapOrigin(origin)||typeof now!=='function'||
    (authorizeEnvelopeRecipient!==undefined&&typeof authorizeBootstrap!=='function'))
  throw Error('STAFF_RECIPIENT_BOOTSTRAP_CAPABILITY_REQUIRED');
 const bootstrap=authorizeBootstrap===undefined?undefined:createPrivateStaffRecipientBootstrapHttp({authorizeBootstrap,origin,now});
 const envelope=authorizeEnvelopeRecipient===undefined?undefined:
  createPrivateStaffEnvelopeHttp({authorizeRecipient:authorizeEnvelopeRecipient,origin,now});
 return (req,res)=>{
  const path=typeof req.url==='string'?req.url.split('?',1)[0]:null;
  if(path===staffRecipientBootstrapPath)return bootstrap?bootstrap(req,res):deny(res);
  if(path===staffEnvelopePath)return envelope?envelope(req,res):deny(res);
  return fallback(req,res);
 };
}
