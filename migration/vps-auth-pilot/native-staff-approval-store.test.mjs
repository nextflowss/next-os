import assert from 'node:assert/strict';
import test from 'node:test';
import {openPrivateStaffApprovalStore} from './native-staff-approval-store.mjs';

const database='nextos_migration_approval_qa';
const scope={identity:'fixture-owner',company:'fixture-company'};
const approvalRef='r'.repeat(24),recipientRef='d'.repeat(24),expiresAtMs=1_790_000_000_000;
const receipt='a0123456-789a-4bcd-8def-0123456789ab';
function fixture({role='nextos_app_staff_approval',permitted=true,actual=database,recipient=recipientRef}={}){
 const calls=[];
 const pool={async query(sql,args){
  calls.push({sql,args});
  if(!args)return {rows:[{database:actual,role,permitted}]};
  if(sql.includes('find_verified'))return {rows:[{
   approval_ref:approvalRef,identity_id:scope.identity,company_id:scope.company,recipient_ref:recipient,expires_ms:String(expiresAtMs)
  }]};
  return {rows:[{claimed:true}]};
 }};
 return {pool,calls};
}
test('refuses a production, mismatched, or privileged role binding before exposing capabilities',async()=>{
 for(const f of [fixture({role:'superuser'}),fixture({actual:'nextos_migration_other'}),fixture({permitted:false})])
  await assert.rejects(openPrivateStaffApprovalStore({pool:f.pool,database}),/STAFF_APPROVAL_ISOLATED_STORE_REQUIRED/);
 const f=fixture();
 await assert.rejects(openPrivateStaffApprovalStore({pool:f.pool,database:'nextos'}),/STAFF_APPROVAL_ISOLATED_STORE_REQUIRED/);
 assert.equal(f.calls.length,0);
});
test('reads only exact scope; rejects changed scope or invalid metadata and preserves millisecond comparison',async()=>{
 const f=fixture(),s=await openPrivateStaffApprovalStore({pool:f.pool,database});
 assert.equal(await s.findVerified(approvalRef),null);
 assert.equal(await s.findVerified(approvalRef,{...scope,company:'other'}),null);
 assert.deepEqual(await s.findVerified(approvalRef,scope),{
  status:'verified',approvalRef,...scope,recipientRef,channel:'private_verified',expiresAtMs
 });
 assert.deepEqual(f.calls.at(-1).args,[approvalRef,scope.identity,scope.company]);
 const bad=fixture({recipient:'external!'});
 assert.equal(await (await openPrivateStaffApprovalStore({pool:bad.pool,database})).findVerified(approvalRef,scope),null);
});
test('claim calls only the strict positional contract and requires an explicit successful singleton result',async()=>{
 const f=fixture(),s=await openPrivateStaffApprovalStore({pool:f.pool,database});
 assert.equal(await s.claimDelivery({approvalRef,...scope,recipientRef,expiresAtMs,receipt:'bad'}),false);
 assert.equal(f.calls.length,1);
 assert.equal(await s.claimDelivery({approvalRef,...scope,recipientRef,expiresAtMs,receipt}),true);
 assert.deepEqual(f.calls.at(-1).args,[approvalRef,scope.identity,scope.company,recipientRef,expiresAtMs,receipt]);
});
