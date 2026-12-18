import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {createPrivateGoogleProofChannel} from './native-private-google-proof-channel.mjs';

const at=1750000000000;
const ref='A'.repeat(43);
const bearer='Z'.repeat(43);
const sha=v=>createHash('sha256').update(v).digest('hex');
const cookie='__Host-nextos_private_proof='+bearer;
const valid={purpose:'google_identity_only',revoked:false,channelRef:ref,bearerDigest:sha(bearer),issuedAtMs:at-1000,expiresAtMs:at+1000};

test('proof channel requires one specific issued, current, unrevoked HttpOnly session credential',async()=>{
 let active=valid,queries=0;
 const channel=createPrivateGoogleProofChannel({now:()=>at,sessions:{async resolveIssuedSession(key){queries++;assert.equal(key,sha(bearer));return active;}},
  receiptWriter:{async recordOnce(){throw Error('unexpected write');}}});
 for(const headers of [{},{cookie,authorization:'Bearer untrusted'},{cookie:cookie+'; '+cookie},{cookie:'other=1'}]){
  assert.equal(await channel.resolvePrivateChannel({headers}),null);
 }
 assert.equal(queries,0);
 assert.equal(await channel.resolvePrivateChannel({headers:{cookie}}),ref);
 for(const changed of [{revoked:true},{purpose:'staff_login'},{bearerDigest:'a'.repeat(64)},{expiresAtMs:at},{issuedAtMs:at+1},{expiresAtMs:at+900_000}]){
  active={...valid,...changed};
  assert.equal(await channel.resolvePrivateChannel({headers:{cookie}}),null);
 }
});

test('receipt writer receives no raw Google subject, browser cookie or administrative scope',async()=>{
 const seen=[];
 const channel=createPrivateGoogleProofChannel({sessions:{async resolveIssuedSession(){throw Error('unexpected read');}},
  receiptWriter:{async recordOnce(row){seen.push(row);return seen.length===1;}}});
 const identity={channelRef:ref,issuer:'https://accounts.google.com',subject:'opaque-Google-fixture-id'};
 assert.equal(await channel.recordVerifiedSubjectOnce({...identity,issuer:'https://untrusted.invalid'}),false);
 assert.equal(await channel.recordVerifiedSubjectOnce(identity),true);
 assert.equal(await channel.recordVerifiedSubjectOnce(identity),false);
 assert.deepEqual(seen[0],{channelRef:ref,issuer:identity.issuer,subjectDigest:sha(identity.subject)});
});

test('a private session is usable after ten minutes and expires at fifteen, without renewal',async()=>{
 let tick=at+600_000;
 const row={...valid,issuedAtMs:at,expiresAtMs:at+900_000};
 const channel=createPrivateGoogleProofChannel({now:()=>tick,
  sessions:{async resolveIssuedSession(){return row;}},receiptWriter:{async recordOnce(){return false;}}});
 assert.equal(await channel.resolvePrivateChannel({headers:{cookie}}),ref);
 tick=at+900_000;
 assert.equal(await channel.resolvePrivateChannel({headers:{cookie}}),null);
});
