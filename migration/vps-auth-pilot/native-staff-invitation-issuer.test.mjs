import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {createGoogleStaffInvitationIssuer} from './native-staff-invitation-issuer.mjs';

const target={identity:'fixture',company:'QA-A'};
test('issuance stores only a hash and hands the code only to protected delivery',async()=>{
 let bound,delivery;
 const issuer=createGoogleStaffInvitationIssuer({pool:{async query(sql,args){assert.match(sql,/issue_google_staff_invitation/);bound=args;return {rows:[{expiry:new Date(Date.now()+1800000)}]};}},
  async deliver(data){delivery=data;return true;}});
 const result=await issuer.issue(target);
 assert.equal(result.status,'delivered');
 assert.equal(result.receipt,delivery.receipt);
 assert.equal(result.expiresAt,delivery.expiresAt);
 assert.equal(result.code,undefined);
 assert.deepEqual(bound.slice(0,2),[target.identity,target.company]);
 assert.equal(bound[2],createHash('sha256').update(delivery.code.split('.')[1]).digest('hex'));
 assert.match(delivery.code,/^QA-A\.[A-Za-z0-9_-]{43}$/);
});
test('invalid or unauthorized profiles get no code or delivery',async()=>{
 const issuer=createGoogleStaffInvitationIssuer({pool:{async query(){return {rows:[{expiry:null}]};}},
  async deliver(){assert.fail('must not deliver');}});
 assert.deepEqual(await issuer.issue(target),{status:'denied'});
 assert.deepEqual(await issuer.issue({...target,company:'../'}),{status:'denied'});
});
test('unconfirmed delivery revokes the same scoped receipt and calls out uncertain revocation',async()=>{
 for(const success of [true,false]){
  let issuedReceipt;
  const issuer=createGoogleStaffInvitationIssuer({pool:{async query(sql,args){
    if(sql.includes('issue_google')){issuedReceipt=args[3];return {rows:[{expiry:new Date()}]};}
    assert.match(sql,/revoke_google/);assert.deepEqual(args,[target.company,issuedReceipt]);return {rows:[{revoked:success}]};
   }},async deliver(){throw Error('Do not return private transport errors');}});
  assert.deepEqual(await issuer.issue(target),{status:success?'delivery_unconfirmed_revoked':'delivery_unconfirmed_review',receipt:issuedReceipt});
 }
});
test('lost issuance reply cannot deliver a code and attempts revocation by receipt',async()=>{
 let captured;
 const issuer=createGoogleStaffInvitationIssuer({pool:{async query(sql,args){
  if(sql.includes('issue_google')){captured=args[3];throw Error('connection dropped');}
  assert.deepEqual(args,[target.company,captured]);return {rows:[{revoked:true}]};
 }},async deliver(){assert.fail('do not deliver with uncertain commit');}});
 assert.deepEqual(await issuer.issue(target),{status:'issuance_unconfirmed_revoked',receipt:captured});
});
test('an unconfirmed staged delivery invokes only staged revocation, for its exact receipt',async()=>{
 const stagedApprovalRef='A'.repeat(22);
 let checkReceipt;
 const pool={async query(sql,args){
  if(sql.includes('issue_staged_google')){
   assert.equal(args.length,5);
   assert.equal(args[4],stagedApprovalRef);
   checkReceipt=args[3];
   return {rows:[{expiry:new Date(Date.now()+60000)}]};
  }
  assert.match(sql,/revoke_staged_google_staff_invitation/);
  assert.deepEqual(args,[target.company,checkReceipt]);
  return {rows:[{revoked:true}]};
 }};
 const issuer=createGoogleStaffInvitationIssuer({pool,stagedApprovalRef,deliver:async()=>false});
 assert.deepEqual(await issuer.issue(target),{status:'delivery_unconfirmed_revoked',receipt:checkReceipt});
});
