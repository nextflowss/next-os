import {createCipheriv,createHash,randomBytes} from 'node:crypto';
import {driveHandoffAad} from './native-drive-handoff-preflight.mjs';
const sessionCookie='__Host-nextos_staff=';
const id=(v,n=200)=>typeof v==='string'&&v.length<=n&&/^[A-Za-z0-9_-]+$/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function staffDigest(req){
 const matches=String(req.headers.cookie??'').split(';').map(c=>c.trim()).filter(c=>c.startsWith(sessionCookie));
 const raw=matches.length===1?matches[0].slice(sessionCookie.length):'';
 return typeof raw==='string'&&id(raw,43)&&raw.length===43?createHash('sha256').update(raw).digest('hex'):null;
}
export function createDriveConsentVault({pool,key}){
 if(typeof pool?.query!=='function'||!Buffer.isBuffer(key)||key.length!==32)throw TypeError('Dedicated Drive vault capability required');
 const workingKey=Buffer.from(key);
 async function status(companyId,sessionRef){
  if(!id(companyId,120)||!digest(sessionRef))return null;
  const r=await pool.query('SELECT * FROM nextos_drive_consent.authorized_target($1,$2)',[companyId,sessionRef]);
  return r.rows.length===1?r.rows[0]:null;
 }
 return {
  async authorize(req,companyId){
   const sessionRef=staffDigest(req); const row=await status(companyId,sessionRef);
   return row?{actorId:row.actor_id,sessionRef}:null;
  },
  async lookupTarget(companyId,admin){
   const row=await status(companyId,admin?.sessionRef);
   return row?.actor_id&&row.actor_id===admin?.actorId?{companyId,credentialRef:row.credential_ref,
    expectedPermissionId:row.google_permission_id,rootFolderId:row.root_folder_id}:null;
  },
  async stageCredential({companyId,credentialRef,actorId,sessionRef,target,clientId,refreshToken}){
   if(!id(companyId,120)||!id(credentialRef,120)||!id(actorId)||!digest(sessionRef)||target?.companyId!==companyId||
     target.credentialRef!==credentialRef||!id(target.expectedPermissionId)||!id(target.rootFolderId)||
     typeof clientId!=='string'||clientId.length===0||clientId.length>255||!/^[-._A-Za-z0-9]+$/.test(clientId)||
     typeof refreshToken!=='string'||!refreshToken||refreshToken.length>8192||/[\x00-\x20\x7f]/.test(refreshToken))return false;
   const nonce=randomBytes(12), enc=createCipheriv('aes-256-gcm',workingKey,nonce);
   enc.setAAD(driveHandoffAad({companyId,credentialRef,actorId,clientId,
    expectedPermissionId:target.expectedPermissionId,rootFolderId:target.rootFolderId}));
   const cipher=Buffer.concat([enc.update(JSON.stringify({clientId,refreshToken}),'utf8'),enc.final()]);
   if(cipher.length>10000)return false;
   const {rows}=await pool.query('SELECT nextos_drive_consent.stage_pending($1,$2,$3,$4,$5,$6,$7,$8,$9) AS staged',
    [companyId,sessionRef,actorId,credentialRef,target.expectedPermissionId,target.rootFolderId,nonce,enc.getAuthTag(),cipher]);
   return rows.length===1&&rows[0].staged===true;
  },
 };
}
