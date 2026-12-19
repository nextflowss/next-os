import {createCipheriv,createDecipheriv,createHash,createPublicKey,diffieHellman,generateKeyPairSync,hkdfSync,KeyObject,randomBytes} from 'node:crypto';
import {openPrivateStaffApprovalStore} from './native-staff-approval-store.mjs';
import {createProtectedStaffEnrollment} from './native-staff-protected-enrollment.mjs';

const isolated=/^nextos_migration_[a-z0-9_]{1,42}$/;
const recipientHash=/^[A-Za-z0-9_-]{43}$/;
const receiptId=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const codePattern=/^[A-Za-z0-9_-]{1,120}\.[A-Za-z0-9_-]{43}$/;
const format='nextos-staff-enrollment-sealed-v1';
const encode=b=>b.toString('base64url');
const fingerprint=der=>createHash('sha256').update(der).digest('base64url');
const headerBytes=h=>Buffer.from(JSON.stringify([h.format,h.recipientRef,h.receipt,h.expiresAt,h.ephemeralSpki,h.salt,h.iv]),'utf8');

const sealedFields=['format','recipientRef','receipt','expiresAt','ephemeralSpki','salt','iv','ciphertext','tag'];
function decodeCanonical(value,min,max=min){
 if(typeof value!=='string'||value.length>Math.ceil(max*4/3)||!/^[A-Za-z0-9_-]+$/.test(value))throw Error('invalid');
 const decoded=Buffer.from(value,'base64url');
 if(decoded.length<min||decoded.length>max||encode(decoded)!==value)throw Error('invalid');
 return decoded;
}
const base64urlByte=b=>(b>=65&&b<=90)||(b>=97&&b<=122)||(b>=48&&b<=57)||b===45||b===95;
function validInvitationBytes(bytes){
 const separator=bytes.length-44;
 if(separator<1||separator>120||bytes[separator]!==46)return false;
 for(let i=0;i<bytes.length;i++)if(i!==separator&&!base64urlByte(bytes[i]))return false;
 return true;
}
function validWindow(expiration,tick){return Number.isSafeInteger(tick)&&expiration>tick&&expiration-tick<=30*60*1000+5000;}

// Recipient-side only: use with a packet retrieved through the authenticated
// sink and separately confirmed receipt. A sealed packet alone does not prove
// the sender. No output, logging, credential persistence or replay store here;
// the invitation redemption remains one-time on the server.
export async function openPrivateStaffDelivery({packetJson,privateKey,expectedReceipt,consume,now=Date.now}={}){
 let shared,key,partial,tail,clear;
 try{
  if(typeof packetJson!=='string'||packetJson.length>1536||
    !(privateKey instanceof KeyObject)||privateKey.type!=='private'||privateKey.asymmetricKeyType!=='x25519'||
    typeof expectedReceipt!=='string'||!receiptId.test(expectedReceipt)||typeof consume!=='function'||typeof now!=='function')return false;
  const packet=JSON.parse(packetJson);
  if(!packet||typeof packet!=='object'||Object.keys(packet).length!==sealedFields.length||
    sealedFields.some(field=>!Object.hasOwn(packet,field))||packet.format!==format||
    packet.receipt!==expectedReceipt||packet.recipientRef!==fingerprint(createPublicKey(privateKey).export({type:'spki',format:'der'}))||
    typeof packet.expiresAt!=='string')return false;
  const end=Date.parse(packet.expiresAt);
  if(!validWindow(end,now())||new Date(end).toISOString()!==packet.expiresAt)return false;
  const ephemeralDer=decodeCanonical(packet.ephemeralSpki,44);
  const ephemeralKey=createPublicKey({key:ephemeralDer,type:'spki',format:'der'});
  if(ephemeralKey.asymmetricKeyType!=='x25519'||!ephemeralKey.export({type:'spki',format:'der'}).equals(ephemeralDer))return false;
  const salt=decodeCanonical(packet.salt,32),iv=decodeCanonical(packet.iv,12),tag=decodeCanonical(packet.tag,16);
  const ciphertext=decodeCanonical(packet.ciphertext,45,164),aad=headerBytes(packet);
  shared=diffieHellman({privateKey,publicKey:ephemeralKey});
  key=Buffer.from(hkdfSync('sha256',shared,salt,aad,32));
  const decipher=createDecipheriv('aes-256-gcm',key,iv,{authTagLength:16});
  decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  partial=decipher.update(ciphertext);
  tail=decipher.final(); // do not pass plaintext to the consumer before authentication
  clear=Buffer.concat([partial,tail]);
  if(!validInvitationBytes(clear)||!validWindow(end,now()))return false;
  return await consume(clear)===true;
 }catch{return false;}
 finally{clear?.fill(0);partial?.fill(0);tail?.fill(0);shared?.fill(0);key?.fill(0);}
}

// The operator must provision an authenticated private sink and verify
// possession of the recipient key independently before recording approval.
// There is deliberately no default sender, plaintext return, route or log.
export function createSealedPrivateStaffDelivery({recipientDirectory,privateSink,now=Date.now}={}){
 if(typeof recipientDirectory?.findVerifiedKey!=='function'||typeof privateSink?.putOnce!=='function'||typeof now!=='function')
  throw Error('STAFF_SEALED_DELIVERY_NOT_CONFIGURED');
 return {
  async deliverPrivate({recipientRef,receipt,expiresAt,code}={}){
   if(typeof recipientRef!=='string'||!recipientHash.test(recipientRef)||
    typeof receipt!=='string'||!receiptId.test(receipt)||
    typeof code!=='string'||!codePattern.test(code)||typeof expiresAt!=='string')return false;
   let message,shared,key;
   try{
    const end=Date.parse(expiresAt),tick=now();
    if(!Number.isSafeInteger(tick)||!Number.isFinite(end)||new Date(end).toISOString()!==expiresAt||
     end<=tick||end-tick>30*60*1000+5000)return false;
    const record=await recipientDirectory.findVerifiedKey(recipientRef);
    if(record?.status!=='verified'||record.recipientRef!==recipientRef||
     typeof record.publicKeyPem!=='string'||record.publicKeyPem.length>512||
     !record.publicKeyPem.startsWith('-----BEGIN PUBLIC KEY-----\n'))return false;
    const recipientKey=createPublicKey(record.publicKeyPem);
    if(recipientKey.asymmetricKeyType!=='x25519'||
     fingerprint(recipientKey.export({type:'spki',format:'der'}))!==recipientRef)return false;
    const verifiedAt=now();
    if(!Number.isSafeInteger(verifiedAt)||end<=verifiedAt||end-verifiedAt>30*60*1000+5000)return false;
    const ephemeral=generateKeyPairSync('x25519'),salt=randomBytes(32),iv=randomBytes(12);
    const header={format,recipientRef,receipt,expiresAt,ephemeralSpki:encode(ephemeral.publicKey.export({type:'spki',format:'der'})),
     salt:encode(salt),iv:encode(iv)};
    const aad=headerBytes(header);
    shared=diffieHellman({privateKey:ephemeral.privateKey,publicKey:recipientKey});
    key=Buffer.from(hkdfSync('sha256',shared,salt,aad,32));
    const cipher=createCipheriv('aes-256-gcm',key,iv,{authTagLength:16});
    cipher.setAAD(aad);
    message=Buffer.from(code,'utf8');
    const packet=Object.freeze({...header,ciphertext:encode(Buffer.concat([cipher.update(message),cipher.final()])),
     tag:encode(cipher.getAuthTag())});
    // Contract: durable, idempotent write to the already-authenticated
    // recipient's private destination keyed by recipientRef and receipt.
    return await privateSink.putOnce(packet)===true;
   }catch{return false;}
   finally{message?.fill(0);shared?.fill(0);key?.fill(0);}
  },
 };
}

export async function openIsolatedSealedStaffEnrollment({database,issuerPool,approvalPool,recipientDirectory,privateSink,stagedProduction=false,now=Date.now}={}){
 if(typeof stagedProduction!=='boolean'||typeof database!=='string'||!isolated.test(database)||!issuerPool||issuerPool===approvalPool||
  typeof issuerPool.query!=='function')throw Error('STAFF_SEALED_ENROLLMENT_ISOLATED_REQUIRED');
 const approvalStore=await openPrivateStaffApprovalStore({pool:approvalPool,database});
 // The dedicated issuer connection is still independently reviewed and
 // function-only in QA. Confine this composition to the same isolated DB.
 try{
  const issuerRole=stagedProduction?'nextos_app_staged_staff_invitation_issuer':'nextos_app_staff_invitation_issuer';
  const issuerPermission=stagedProduction
   ?"has_function_privilege(current_user,'nextos_auth.issue_staged_google_staff_invitation(text,text,text,uuid,text)','EXECUTE') AND NOT has_function_privilege(current_user,'nextos_auth.issue_google_staff_invitation(text,text,text,uuid)','EXECUTE') AND has_function_privilege(current_user,'nextos_auth.revoke_staged_google_staff_invitation(text,uuid)','EXECUTE') AND NOT has_function_privilege(current_user,'nextos_auth.revoke_google_staff_invitation(text,uuid)','EXECUTE') AND NOT has_function_privilege(current_user,'nextos_auth.redeem_google_staff_invitation(text,text,text,text,text)','EXECUTE') AND NOT EXISTS (SELECT 1 FROM pg_namespace n WHERE left(n.nspname,7)='nextos_' AND (n.nspowner=r.oid OR has_schema_privilege(current_user,n.oid,'CREATE'))) AND NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE left(n.nspname,7)='nextos_' AND c.relkind IN ('r','p','v','m','f') AND (c.relowner=r.oid OR has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER')))"
   :"has_function_privilege(current_user,'nextos_auth.issue_google_staff_invitation(text,text,text,uuid)','EXECUTE') AND has_function_privilege(current_user,'nextos_auth.revoke_google_staff_invitation(text,uuid)','EXECUTE')";
  const check=await issuerPool.query("SELECT current_database() AS database,current_user AS role, session_user=current_user AND NOT (r.rolsuper OR r.rolinherit OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls) AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=r.oid) AND NOT has_database_privilege(current_user,current_database(),'CREATE,TEMP') AND has_schema_privilege(current_user,'nextos_auth','USAGE') AND NOT has_any_column_privilege(current_user,'nextos_auth.google_staff_invitation','SELECT,INSERT,UPDATE,REFERENCES') AND NOT has_table_privilege(current_user,'nextos_auth.google_staff_invitation','DELETE,TRUNCATE,TRIGGER') AND ("+issuerPermission+") AS permitted FROM pg_roles r WHERE r.rolname=current_user");
  if(check.rows.length!==1||check.rows[0]?.database!==database||check.rows[0]?.role!==issuerRole||
   check.rows[0]?.permitted!==true)throw Error('role_mismatch');
 }catch{throw Error('STAFF_SEALED_ENROLLMENT_ISOLATED_REQUIRED');}
 const transport=createSealedPrivateStaffDelivery({recipientDirectory,privateSink,now});
 return createProtectedStaffEnrollment({pool:issuerPool,approvalStore,transport,stagedProduction,now});
}
