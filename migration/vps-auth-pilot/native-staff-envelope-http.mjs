// Private recipient delivery boundary. Deliberately not mounted by the
// runtime: callers must supply independently verified recipient sessions.
import {allowedStaffRecipientBootstrapOrigin} from './native-staff-recipient-bootstrap-contract.mjs';

export const staffEnvelopePath='/auth/first-access/envelope';
const receiptId=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const ref=/^[A-Za-z0-9_-]{43}$/;
const fieldLengths={
 ephemeralSpki:[59,59],salt:[43,43],iv:[16,16],ciphertext:[60,219],tag:[22,22],
};
const headers={
 'Cache-Control':'no-store, private',
 'Content-Type':'application/json; charset=utf-8',
 'X-Content-Type-Options':'nosniff',
 'Cross-Origin-Resource-Policy':'same-origin',
 'Referrer-Policy':'no-referrer',
 'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
};
const reply=(res,status,body)=>{res.writeHead(status,headers);res.end(JSON.stringify(body));};
const denied=res=>reply(res,404,{error:'not_found'});
const exactPath=req=>req.url===staffEnvelopePath;
function validPacket(raw,receipt,recipientRef,tick){
 if(typeof raw!=='string'||raw.length>1536)return null;
 const packet=JSON.parse(raw);
 if(!packet||Object.getPrototypeOf(packet)!==Object.prototype||Object.keys(packet).length!==9||
  packet.format!=='nextos-staff-enrollment-sealed-v1'||packet.receipt!==receipt||packet.recipientRef!==recipientRef||
  typeof packet.expiresAt!=='string')return null;
 const end=Date.parse(packet.expiresAt);
 if(!Number.isSafeInteger(tick)||!Number.isFinite(end)||end<=tick||end-tick>30*60*1000+5000||
  new Date(end).toISOString()!==packet.expiresAt)return null;
 for(const [key,[min,max]] of Object.entries(fieldLengths)){
  const v=packet[key];
  if(typeof v!=='string'||v.length<min||v.length>max||!/^[A-Za-z0-9_-]+$/.test(v)||
    Buffer.from(v,'base64url').toString('base64url')!==v)return null;
 }
 return packet;
}

// authorizeRecipient must authenticate the request over a separately approved
// channel, verify the current recipient/review/session, and return a capability
// backed by the recipient's own restricted DB role. It must not accept a
// recipient, role or receipt derived from caller-supplied parameters.
export function createPrivateStaffEnvelopeHttp({origin,authorizeRecipient,now=Date.now}={}){
 if(!allowedStaffRecipientBootstrapOrigin(origin)||typeof authorizeRecipient!=='function'||typeof now!=='function')
  throw TypeError('STAFF_ENVELOPE_CHANNEL_REQUIRED');
 const host=new URL(origin).host;
 return async(req,res)=>{
  const h=req.headers;
  if(!exactPath(req)||req.method!=='POST'||req.socket?.encrypted!==true||
   h?.host!==host||h.origin!==origin||h['sec-fetch-site']!=='same-origin'||
   typeof h.cookie!=='string'||!h.cookie.trim()||h.authorization!==undefined||h['transfer-encoding']!==undefined||(h['content-length']!==undefined&&h['content-length']!=='0'))return denied(res);
  try{
   const claim=await authorizeRecipient(req);
   const tick=now();
   if(claim?.verified!==true||typeof claim.receipt!=='string'||!receiptId.test(claim.receipt)||
     typeof claim.recipientRef!=='string'||!ref.test(claim.recipientRef)||
     !Number.isSafeInteger(tick)||!Number.isSafeInteger(claim.sessionExpiresAt)||
     claim.sessionExpiresAt<=tick||typeof claim.takeOnce!=='function')return denied(res);
   const {receipt,recipientRef,sessionExpiresAt}=claim;
   const raw=await claim.takeOnce(receipt);
   const receivedAt=now();
   if(!Number.isSafeInteger(receivedAt)||receivedAt>=sessionExpiresAt)return denied(res);
   const packet=validPacket(raw,receipt,recipientRef,receivedAt);
   return packet?reply(res,200,packet):denied(res);
  }catch{return denied(res);}
 };
}
