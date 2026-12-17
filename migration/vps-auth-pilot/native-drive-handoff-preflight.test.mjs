import test from 'node:test';
import assert from 'node:assert/strict';
import {createCipheriv,randomBytes} from 'node:crypto';
import {createDriveConsentVault} from './native-drive-consent-vault.mjs';
import {checkPendingDriveHandoff} from './native-drive-handoff-preflight.mjs';

const database='nextos_migration_drivehandoff';
const reviewedTarget={companyId:'org-a',credentialRef:'binding-a',actorId:'owner-a',
 expectedPermissionId:'permission-a',rootFolderId:'root-a',clientId:'fixture.apps.googleusercontent.com'};
async function pending(){
 const key=randomBytes(32);
 let row;
 const vault=createDriveConsentVault({key,pool:{query:async(sql,args)=>{
  assert.match(sql,/^SELECT nextos_drive_consent\.stage_pending/);
  const [company_id,,actor_id,credential_ref,permission,root,nonce,auth_tag,cipher]=args;
  assert.equal(permission,reviewedTarget.expectedPermissionId);
  assert.equal(root,reviewedTarget.rootFolderId);
  row={company_id,actor_id,credential_ref,version:1,nonce,auth_tag,cipher};
  return {rows:[{staged:true}]};
 }}});
 const {companyId,credentialRef,actorId,clientId,expectedPermissionId,rootFolderId}=reviewedTarget;
 assert.equal(await vault.stageCredential({companyId,credentialRef,actorId,clientId,
  sessionRef:'a'.repeat(64),target:{companyId,credentialRef,expectedPermissionId,rootFolderId},
  refreshToken:'synthetic-refresh-token'}),true);
 return {database,reviewedTarget,row,key};
}

test('real vault deposit binds reviewed destination and returns no credential',async()=>{
 const p=await pending();
 assert.deepEqual(checkPendingDriveHandoff(p),{status:'target_bound',providerVerified:false,promoted:false,activated:false});
 assert.doesNotMatch(p.row.cipher.toString('utf8'),/synthetic-refresh-token/);
});
test('wrong root, permission or OAuth application fails even when tenant, reference and actor are unchanged',async()=>{
 const p=await pending();
 for(const change of [{expectedPermissionId:'permission-b'},{rootFolderId:'root-b'},{clientId:'b.apps.googleusercontent.com'}]){
  assert.throws(()=>checkPendingDriveHandoff({...p,reviewedTarget:{...reviewedTarget,...change}}),/DRIVE_HANDOFF_BINDING_INVALID/);
 }
});
test('copied or changed row identifiers and altered authentication tag are refused',async()=>{
 const p=await pending();
 for(const [name,column] of [['companyId','company_id'],['credentialRef','credential_ref'],['actorId','actor_id']]){
  assert.throws(()=>checkPendingDriveHandoff({...p,reviewedTarget:{...reviewedTarget,[name]:'replacement'},
   row:{...p.row,[column]:'replacement'}}),/DRIVE_HANDOFF_BINDING_INVALID/);
 }
 const tag=Buffer.from(p.row.auth_tag); tag[0]^=1;
 assert.throws(()=>checkPendingDriveHandoff({...p,row:{...p.row,auth_tag:tag}}),/DRIVE_HANDOFF_BINDING_INVALID/);
});
test('unbound legacy envelopes, actual database names and unexpected fields fail closed',async()=>{
 const p=await pending();
 const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',p.key,nonce);
 cipher.setAAD(Buffer.from(JSON.stringify(['nextos-drive-pending-v1',reviewedTarget.companyId,reviewedTarget.credentialRef,reviewedTarget.actorId])));
 const previous=Buffer.concat([cipher.update('fixture'),cipher.final()]);
 assert.throws(()=>checkPendingDriveHandoff({...p,row:{...p.row,nonce,cipher:previous,auth_tag:cipher.getAuthTag()}}),/DRIVE_HANDOFF_BINDING_INVALID/);
 assert.throws(()=>checkPendingDriveHandoff({...p,database:'nextos'}),/DRIVE_HANDOFF_BINDING_INVALID/);
 assert.throws(()=>checkPendingDriveHandoff({...p,row:{...p.row,extra:true}}),/DRIVE_HANDOFF_BINDING_INVALID/);
 assert.throws(()=>checkPendingDriveHandoff({...p,key:randomBytes(32)}),/DRIVE_HANDOFF_BINDING_INVALID/);
});
