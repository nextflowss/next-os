import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupReviewedPrivateGoogleProof,openPrivateGoogleProofStore} from './native-private-google-proof-store.mjs';

const database='nextos_proof_nominal_qa';
const role='nextos_app_private_proof';
const channelRef='C'.repeat(43),reviewRef='R'.repeat(43),subjectDigest='c'.repeat(64);
const expectedAddress='nominal-fixture@example.invalid';
const issuer='https://accounts.google.com';
const receipt={channelRef,reviewRef,issuer,subjectDigest,expectedAddressMatched:true};
function fixture(){
 let lookup=[{review_ref:reviewRef}],failCommit=false;
 const calls=[];
 const pool={async connect(){
  return {release(){},async query(sql,args){
   calls.push({sql,args});
   if(sql.startsWith('SELECT current_database()')){
    assert.match(sql,/AND NOT has_function_privilege.+record_subject_once/);
    assert.match(sql,/AND has_function_privilege.+record_nominal_subject_once/);
    return {rows:[{database,role,allowed:true}]};
   }
   if(sql.includes('resolve_nominal_review'))return {rows:lookup};
   if(sql.includes('record_nominal_subject_once'))return {rows:[{accepted:true}]};
   if(sql==='COMMIT'&&failCommit)throw Error('Simulated uncertain commit');
   return {rows:[]};
  }};
 }};
 return {pool,calls,hideReview:()=>{lookup=[];},uncertain:()=>{failCommit=true;}};
}
const resolver=async args=>({...args,expectedAddress});
test('nominal mode requires dedicated proof database and externally supplied, approved context',async()=>{
 const f=fixture();
 await assert.rejects(openPrivateGoogleProofStore({pool:f.pool,database}),/UNAVAILABLE/);
 await assert.rejects(openPrivateGoogleProofStore({pool:f.pool,database,resolveNominalAddress:true}),/UNAVAILABLE/);
 await assert.rejects(openPrivateGoogleProofStore({pool:f.pool,database:'nextos_proof_other',resolveNominalAddress:resolver}),/UNAVAILABLE/);
 assert.deepEqual(f.calls,[]);
});
test('resolved address is externally supplied, read-only, and bound to SQL-confirmed current scope',async()=>{
 const f=fixture(),requested=[];
 const caps=await setupReviewedPrivateGoogleProof({pool:f.pool,database,resolveNominalAddress:async args=>{
  requested.push(args);return resolver(args);
 }});
 const n=caps.privateNominalGoogleProof;
 assert.deepEqual(await n.resolveReviewedAddress({channelRef}),{channelRef,reviewRef,
  purpose:'google_nominal_identity_only',expectedAddress});
 assert.deepEqual(requested,[{channelRef,reviewRef}]);
 assert.ok(f.calls.some(x=>x.sql==='BEGIN READ ONLY'));
 assert.doesNotMatch(JSON.stringify(f.calls),/@example\.invalid/);
 f.hideReview();
 assert.equal(await n.resolveReviewedAddress({channelRef}),null);
 assert.equal(requested.length,1);
});
test('private context must select the same topic and scope, no fallback, no raw subject or address in write',async()=>{
 const f=fixture();
 const caps=await setupReviewedPrivateGoogleProof({pool:f.pool,database,
  resolveNominalAddress:async args=>({...args,reviewRef:'Z'.repeat(43),expectedAddress})});
 const n=caps.privateNominalGoogleProof;
 assert.equal(await n.resolveReviewedAddress({channelRef}),null);
 assert.equal(await caps.privateGoogleProof.recordVerifiedSubjectOnce({
  channelRef,issuer,subject:'old-recorder-must-not-be-used'}),false);
 assert.equal(await n.recordMatchedSubjectOnce({...receipt,expectedAddressMatched:false}),false);
 assert.equal(await n.recordMatchedSubjectOnce({...receipt,issuer:'https://incorrect.invalid'}),false);
 assert.equal(await n.recordMatchedSubjectOnce(receipt),true);
 const writes=f.calls.filter(x=>x.sql.includes('record_nominal_subject_once($'));
 assert.equal(writes.length,1);
 assert.deepEqual(writes[0].args,[channelRef,reviewRef,subjectDigest,true]);
 assert.doesNotMatch(JSON.stringify(f.calls),/@example\.invalid|old-recorder-must-not-be-used/);
});
test('nominal receipt adapter fails on uncertain commit without retry or fallback',async()=>{
 const f=fixture(),caps=await setupReviewedPrivateGoogleProof({pool:f.pool,database,resolveNominalAddress:resolver});
 f.uncertain();
 await assert.rejects(caps.privateNominalGoogleProof.recordMatchedSubjectOnce(receipt),/UNCONFIRMED/);
 assert.equal(f.calls.filter(x=>x.sql.includes('record_nominal_subject_once($')).length,1);
});
