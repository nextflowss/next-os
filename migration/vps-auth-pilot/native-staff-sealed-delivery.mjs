import {createCipheriv,createHash,createPublicKey,diffieHellman,generateKeyPairSync,hkdfSync,randomBytes} from 'node:crypto';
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

export async function openIsolatedSealedStaffEnrollment({database,issuerPool,approvalPool,recipientDirectory,privateSink,now=Date.now}={}){
 if(typeof database!=='string'||!isolated.test(database)||!issuerPool||issuerPool===approvalPool||
  typeof issuerPool.query!=='function')throw Error('STAFF_SEALED_ENROLLMENT_ISOLATED_REQUIRED');
 const approvalStore=await openPrivateStaffApprovalStore({pool:approvalPool,database});
 // The dedicated issuer connection is still independently reviewed and
 // function-only in QA. Confine this composition to the same isolated DB.
 try{
  const check=await issuerPool.query("SELECT current_database() AS database,current_user AS role, session_user=current_user AND NOT (r.rolsuper OR r.rolinherit OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls) AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=r.oid) AND NOT has_database_privilege(current_user,current_database(),'CREATE,TEMP') AND has_schema_privilege(current_user,'nextos_auth','USAGE') AND NOT has_any_column_privilege(current_user,'nextos_auth.google_staff_invitation','SELECT,INSERT,UPDATE,REFERENCES') AND NOT has_table_privilege(current_user,'nextos_auth.google_staff_invitation','DELETE,TRUNCATE,TRIGGER') AND has_function_privilege(current_user,'nextos_auth.issue_google_staff_invitation(text,text,text,uuid)','EXECUTE') AND has_function_privilege(current_user,'nextos_auth.revoke_google_staff_invitation(text,uuid)','EXECUTE') AS permitted FROM pg_roles r WHERE r.rolname=current_user");
  if(check.rows.length!==1||check.rows[0]?.database!==database||check.rows[0]?.role!=='nextos_app_staff_invitation_issuer'||
   check.rows[0]?.permitted!==true)throw Error('role_mismatch');
 }catch{throw Error('STAFF_SEALED_ENROLLMENT_ISOLATED_REQUIRED');}
 const transport=createSealedPrivateStaffDelivery({recipientDirectory,privateSink,now});
 return createProtectedStaffEnrollment({pool:issuerPool,approvalStore,transport,now});
}
