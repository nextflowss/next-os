// Check-only isolated operator capability. Not a route, worker or promotion.
import {createDecipheriv} from 'node:crypto';

const id=(v,n=200)=>typeof v==='string'&&v.length<=n&&/^[A-Za-z0-9_-]+$/.test(v);
const oauthClient=v=>typeof v==='string'&&v.length<=255&&/^[-._A-Za-z0-9]+$/.test(v);
const migrationDb=/^nextos_migration_[a-z0-9_]{3,60}$/;
const hasShape=(value,keys)=>value!==null&&typeof value==='object'&&
 Object.keys(value).sort().join(',')===keys;
const approvedKeys='actorId,clientId,companyId,credentialRef,expectedPermissionId,rootFolderId';
const rowKeys='actor_id,auth_tag,cipher,company_id,credential_ref,nonce,version';

export function driveHandoffAad({companyId,credentialRef,actorId,expectedPermissionId,rootFolderId,clientId}){
 if(!id(companyId,120)||!id(credentialRef,120)||!id(actorId)||!id(expectedPermissionId)||!id(rootFolderId)||!oauthClient(clientId))
  throw Error('DRIVE_HANDOFF_BINDING_INVALID');
 return Buffer.from(JSON.stringify(['nextos-drive-pending-handoff-v1',companyId,credentialRef,actorId,expectedPermissionId,rootFolderId,clientId]));
}

// The isolated operator supplies observed current_database() and an
// independently verified, current tenant/admin/Drive target and OAuth client.
// No database connection, provider call, filesystem access, plaintext output,
// activation or promotion occurs in this helper.
export function checkPendingDriveHandoff({database,reviewedTarget,row,key}={}){
 if(typeof database!=='string'||!migrationDb.test(database)||!hasShape(reviewedTarget,approvedKeys)||
  !hasShape(row,rowKeys)||row.version!==1||row.company_id!==reviewedTarget.companyId||
  row.credential_ref!==reviewedTarget.credentialRef||row.actor_id!==reviewedTarget.actorId||
  !Buffer.isBuffer(key)||key.length!==32||!Buffer.isBuffer(row.nonce)||row.nonce.length!==12||
  !Buffer.isBuffer(row.auth_tag)||row.auth_tag.length!==16||!Buffer.isBuffer(row.cipher)||
  row.cipher.length<1||row.cipher.length>10000)throw Error('DRIVE_HANDOFF_BINDING_INVALID');
 let plain,tail;
 try{
  const decipher=createDecipheriv('aes-256-gcm',key,row.nonce);
  decipher.setAAD(driveHandoffAad(reviewedTarget));
  decipher.setAuthTag(row.auth_tag);
  plain=decipher.update(row.cipher);
  tail=decipher.final();
  return {status:'target_bound',providerVerified:false,promoted:false,activated:false};
 }catch{throw Error('DRIVE_HANDOFF_BINDING_INVALID');}
 finally{plain?.fill(0);tail?.fill(0);}
}
