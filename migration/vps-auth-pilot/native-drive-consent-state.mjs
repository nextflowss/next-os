import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';

export function postgresDriveConsentState(pool,key){
 if(typeof pool?.query!=='function'||!Buffer.isBuffer(key)||key.length!==32)
  throw TypeError('Dedicated Drive OAuth store and 256-bit key required');
 const cipherKey=Buffer.from(key);
 function encrypt(value,kind,flowHash,browserHash){
  const nonce=randomBytes(12), cipher=createCipheriv('aes-256-gcm',cipherKey,nonce);
  cipher.setAAD(Buffer.from(JSON.stringify(['nextos-drive-consent-v1',kind,flowHash,browserHash])));
  const payload=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
  return Buffer.concat([nonce,cipher.getAuthTag(),payload]).toString('base64url');
 }
 function decrypt(raw,kind,flowHash,browserHash){
  const bytes=Buffer.from(raw,'base64url'), decipher=createDecipheriv('aes-256-gcm',cipherKey,bytes.subarray(0,12));
  decipher.setAAD(Buffer.from(JSON.stringify(['nextos-drive-consent-v1',kind,flowHash,browserHash])));
  decipher.setAuthTag(bytes.subarray(12,28));
  return Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString('utf8');
 }
 return {
  async begin({flowHash,browserHash,companyId,actorId,sessionRef,target,verifier}){
   const r=await pool.query(`INSERT INTO nextos_drive_consent.flow AS old
    (flow_hash,browser_hash,company_id,actor_id,session_ref,expires_at,verifier_cipher,target)
    VALUES($1,$2,$3,$4,$5,clock_timestamp()+interval '5 minutes',$6,$7::jsonb)
    ON CONFLICT (company_id,actor_id) DO UPDATE SET
      flow_hash=excluded.flow_hash,browser_hash=excluded.browser_hash,session_ref=excluded.session_ref,
      expires_at=excluded.expires_at,verifier_cipher=excluded.verifier_cipher,target=excluded.target,code_cipher=NULL
    WHERE old.expires_at<=clock_timestamp() RETURNING flow_hash`,
    [flowHash,browserHash,companyId,actorId,sessionRef,encrypt(verifier,'verifier',flowHash,browserHash),JSON.stringify(target)]);
   return r.rows.length===1;
  },
  async prepare({flowHash,browserHash,code}){
   const r=await pool.query(`UPDATE nextos_drive_consent.flow SET code_cipher=$3
    WHERE flow_hash=$1 AND browser_hash=$2 AND expires_at>clock_timestamp() AND code_cipher IS NULL RETURNING flow_hash`,
    [flowHash,browserHash,encrypt(code,'code',flowHash,browserHash)]);
   return r.rows.length===1;
  },
  async readPending({browserHash}){
   const r=await pool.query(`SELECT flow_hash AS "flowHash",company_id AS "companyId",actor_id AS "actorId",session_ref AS "sessionRef",target
    FROM nextos_drive_consent.flow WHERE browser_hash=$1 AND expires_at>clock_timestamp() AND code_cipher IS NOT NULL`,[browserHash]);
   return r.rows[0]??null;
  },
  async consume({browserHash,flowHash}){
   const r=await pool.query(`DELETE FROM nextos_drive_consent.flow
    WHERE browser_hash=$1 AND flow_hash=$2 AND expires_at>clock_timestamp() AND code_cipher IS NOT NULL
    RETURNING actor_id AS "actorId",session_ref AS "sessionRef",verifier_cipher,code_cipher`,[browserHash,flowHash]);
   const row=r.rows[0];
   return row?{actorId:row.actorId,sessionRef:row.sessionRef,
    verifier:decrypt(row.verifier_cipher,'verifier',flowHash,browserHash),code:decrypt(row.code_cipher,'code',flowHash,browserHash)}:null;
  },
 };
}
