import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomBytes} from 'node:crypto';
import {test} from 'node:test';
import {createProtectedStaffRecipientEnrollment} from './native-staff-recipient-enrollment.mjs';
import {answerStaffDevicePossessionChallenge} from './native-staff-device-possession.mjs';

const origin='https://next-os.example.invalid';
const aud='reviewed-test-client.apps.googleusercontent.com';
const google='https://accounts.google.com';
const oneHandle=randomBytes(32).toString('base64url');
const otherHandle=randomBytes(32).toString('base64url');
const opaque=()=>randomBytes(32).toString('base64url');
const keySet=()=>generateKeyPairSync('x25519');
const fingerprint=key=>createHash('sha256').update(key.export({format:'der',type:'spki'})).digest('base64url');

function fixture(){
 let tick=1_800_010_000_000;
 const keys=keySet(),calls=[],records=new Map();
 const review={reviewRef:opaque(),reviewVersion:opaque(),status:'approved_pending_device',role:'producao',
  company:'tenant-A',identity:'imported-person',profile:'reviewed-profile',issuer:google,subject:'green-signed-subject',
  recipientRole:'nextos_staff_recipient_fixture',recipientRef:fingerprint(keys.publicKey),expiresAtMs:tick+170_000,
  publicKey:keys.publicKey};
 const auth={provider:'google',issuer:google,subject:'green-signed-subject',audience:aud,
  purpose:'private_recipient_enrollment',channelRef:opaque(),authenticatedAtMs:tick-5000,expiresAtMs:tick+150_000};
 const checks={reviewReads:0,sessionReads:0};
 const deps={origin,reviewedGoogleAudience:aud,now:()=>tick,
  authenticatedSessions:{async resolveVerifiedGoogle(handle){
   checks.sessionReads++;return handle===oneHandle?auth:null;
  }},
  operatorReviews:{async getApprovedRecipient(ref){
   checks.reviewReads++;return ref===review.reviewRef?review:null;
  }},
  approvals:{async recordDeviceVerifiedOnce(binding){
   calls.push(binding);
   if(records.has(binding.approvalRef))return false;
   records.set(binding.approvalRef,binding);
   return true;
  }}};
 const args={reviewRef:review.reviewRef,authenticatedHandle:oneHandle};
 // Only test data; expected scope is assembled independently from the
 // fixture's authenticated channel and operator record, not the challenge.
 function prove(request,privateKey=keys.privateKey){
  return answerStaffDevicePossessionChallenge({challenge:request.challenge,
   expectedScope:{origin,company:review.company,identity:review.identity,reviewRef:review.reviewRef,
    channelRef:auth.channelRef,recipientRef:review.recipientRef},privateKey,now:()=>tick});
 }
 return {deps,args,review,auth,keys,checks,calls,records,prove,advance(ms){tick+=ms;}};
}
const approvalFields=['approvalRef','reviewVersion','identity','company','profile','role','recipientRef','recipientRole','channelRef','challengeId','expiresAtMs'];
test('only verified independently bound Google subject and device may produce a scoped durable approval',async()=>{
 const f=fixture(),starter=createProtectedStaffRecipientEnrollment(f.deps);
 const enrollment=await starter.begin(f.args);
 assert.ok(enrollment);
 assert.equal(f.calls.length,0);
 const proof=f.prove(enrollment);
 assert.ok(proof);
 assert.deepEqual(await enrollment.complete(proof),{status:'approval_recorded',approvalRef:f.review.reviewRef});
 assert.deepEqual(f.checks,{reviewReads:2,sessionReads:2});
 assert.equal(f.calls.length,1);
 const [record]=f.calls;
 assert.deepEqual(Object.keys(record).sort(),approvalFields.sort());
 assert.equal(record.role,'producao');
 assert.equal(record.company,f.review.company);
 assert.equal(record.profile,f.review.profile);
 assert.equal(record.identity,f.review.identity);
 assert.equal(record.recipientRole,f.review.recipientRole);
 assert.equal(record.channelRef,f.auth.channelRef);
 assert.equal(record.expiresAtMs,f.auth.expiresAtMs);
 assert.ok(!JSON.stringify(record).includes(f.auth.subject));
 assert.ok(!JSON.stringify(record).includes(f.args.authenticatedHandle));
 assert.deepEqual(await enrollment.complete(proof),{status:'denied'});
});

test('rejects untrusted handles, wrong signed Google subject/audience/issuer/purpose and e-mail-only records',async()=>{
 const f=fixture(),starter=createProtectedStaffRecipientEnrollment(f.deps);
 assert.equal(await starter.begin({...f.args,authenticatedHandle:otherHandle}),null);
 assert.equal(await starter.begin({...f.args,verifiedEmail:'same@example.invalid'}),null);
 for(const [field,invalid] of [
  ['subject','not-the-approved-identity'],['audience','different-test-client.apps.googleusercontent.com'],
  ['issuer','https://issuer.example.invalid'],['provider','apple'],['purpose','ordinary_login'],
  ['authenticatedAtMs',f.auth.authenticatedAtMs-360_000],['expiresAtMs',f.auth.authenticatedAtMs],
  ['channelRef','user-provided'],
 ]){
  const original=f.auth[field];
  f.auth[field]=invalid;
  assert.equal(await starter.begin(f.args),null,field);
  f.auth[field]=original;
 }
 delete f.auth.subject;
 f.auth.email='same@example.invalid';
 assert.equal(await starter.begin(f.args),null);
 assert.equal(f.calls.length,0);
});

test('rejects wrong role, status, tenant/profile binding drift, role rebind, key swaps and channel changes before completion',async()=>{
 for(const scenario of ['principal','revoke','tenant','identity','profile','revision','recipient-role','public-key','channel','new-session','recipient']){
  const f=fixture(),enrollment=await createProtectedStaffRecipientEnrollment(f.deps).begin(f.args);
  const proof=f.prove(enrollment);
  switch(scenario){
   case 'principal':f.review.role='admin';break;
   case 'revoke':f.review.status='revoked';break;
   case 'tenant':f.review.company='tenant-other';break;
   case 'identity':f.review.identity='another-person';break;
   case 'profile':f.review.profile='changed-profile';break;
   case 'revision':f.review.reviewVersion=opaque();break;
   case 'recipient-role':f.review.recipientRole='nextos_staff_recipient_other';break;
   case 'public-key':f.review.publicKey=keySet().publicKey;break;
   case 'channel':f.auth.channelRef=opaque();break;
   case 'new-session':f.auth.authenticatedAtMs+=1000;break;
   case 'recipient':{
    f.review.publicKey=keySet().publicKey;
    f.review.recipientRef=fingerprint(f.review.publicKey);break;
   }
  }
  assert.deepEqual(await enrollment.complete(proof),{status:'denied'},scenario);
  assert.equal(f.calls.length,0,scenario);
 }
});

test('same ceremony rejects expired, cancelled or forged proof and consumes on failed attempt',async()=>{
 for(const scenario of ['expired-device','expired-channel','cancelled','forged','stale-auth']){
  const f=fixture();
  if(scenario==='stale-auth')f.auth.authenticatedAtMs-=290_000;
  const enrollment=await createProtectedStaffRecipientEnrollment(f.deps).begin(f.args);
  const proof=f.prove(enrollment);
  if(scenario==='expired-device')f.advance(120_000);
  if(scenario==='expired-channel')f.auth.expiresAtMs=f.auth.authenticatedAtMs;
  if(scenario==='cancelled')enrollment.cancel();
  if(scenario==='forged')proof.tag=opaque();
  if(scenario==='stale-auth')f.advance(10_001);
  assert.deepEqual(await enrollment.complete(proof),{status:'denied'},scenario);
  assert.deepEqual(await enrollment.complete(proof),{status:'denied'},scenario);
  assert.equal(f.calls.length,0,scenario);
 }
});

test('duplicate submissions cannot record two approvals; unknown durable result is not retried',async()=>{
 const f=fixture(),operator=createProtectedStaffRecipientEnrollment(f.deps);
 const [a,b]=await Promise.all([operator.begin(f.args),operator.begin(f.args)]);
 const results=await Promise.all([a.complete(f.prove(a)),b.complete(f.prove(b)),a.complete(f.prove(a))]);
 assert.deepEqual(results.map(x=>x.status).sort(),['approval_recorded','denied','denied']);
 assert.equal(f.records.size,1);

 const lost=fixture();
 let writes=0;
 lost.deps.approvals.recordDeviceVerifiedOnce=async()=>{writes++;throw Error('uncertain commit');};
 const c=await createProtectedStaffRecipientEnrollment(lost.deps).begin(lost.args);
 const proof=lost.prove(c);
 assert.deepEqual(await c.complete(proof),{status:'approval_unconfirmed',approvalRef:lost.review.reviewRef});
 assert.deepEqual(await c.complete(proof),{status:'denied'});
 assert.equal(writes,1);
});

test('explicit failure with no configured protected dependencies or correct HTTPS origin',()=>{
 const f=fixture();
 assert.throws(()=>createProtectedStaffRecipientEnrollment({}),/PROTECTED_OPERATOR_REQUIRED/);
 assert.throws(()=>createProtectedStaffRecipientEnrollment({...f.deps,origin:'http://host.example.invalid'}),/PROTECTED_OPERATOR_REQUIRED/);
 assert.throws(()=>createProtectedStaffRecipientEnrollment({...f.deps,reviewedGoogleAudience:'fake'}),/PROTECTED_OPERATOR_REQUIRED/);
});
