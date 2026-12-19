import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash,generateKeyPairSync} from 'node:crypto';
import {answerStaffDevicePossessionChallenge,createStaffDevicePossessionChallenge} from './native-staff-device-possession.mjs';

const time=1_798_000_000_000;
function fixture(){
 let tick=time;
 const now=()=>tick,advance=ms=>{tick+=ms;};
 const device=generateKeyPairSync('x25519');
 const recipientRef=createHash('sha256').update(device.publicKey.export({type:'spki',format:'der'})).digest('base64url');
 const scope={origin:'https://nextflowss.example.invalid',company:'test-co',identity:'person-1',reviewRef:'r'.repeat(24),
  channelRef:'h'.repeat(43),recipientRef};
 const make=(opts={})=>createStaffDevicePossessionChallenge({verifiedScope:scope,publicKey:device.publicKey,now,...opts});
 const answer=(challenge,opts={})=>answerStaffDevicePossessionChallenge({challenge,expectedScope:scope,privateKey:device.privateKey,now,...opts});
 return {scope,now,advance,make,answer};
}

test('the bound device answers, the operator verifies once and all JSON contains only challenge metadata or proof',()=>{
 const f=fixture(),h=f.make();
 assert.equal(Object.isFrozen(h.challenge),true);
 assert.doesNotMatch(JSON.stringify(h.challenge),/PRIVATE KEY|password|code/);
 const proof=f.answer(JSON.parse(JSON.stringify(h.challenge)));
 assert.deepEqual(Object.keys(proof),['challengeId','tag']);
 assert.match(proof.tag,/^[A-Za-z0-9_-]{43}$/);
 assert.equal(h.verifyOnce(proof,{...f.scope}),true);
 assert.equal(h.verifyOnce(proof,f.scope),false);
});

test('wrong key, mismatched channel or tenant, malformed point and unexpected scope fields fail closed',()=>{
 const f=fixture(),g=fixture(),h=f.make();
 assert.throws(()=>f.make({publicKey:generateKeyPairSync('x25519').publicKey}),/VERIFIED_SCOPE/);
 assert.throws(()=>f.make({verifiedScope:{...f.scope,origin:'https://example.invalid/other'}}),/VERIFIED_SCOPE/);
 assert.throws(()=>f.make({verifiedScope:{...f.scope,unsafe:'unexpected'}}),/VERIFIED_SCOPE/);
 assert.equal(g.answer(h.challenge),null);
 assert.equal(f.answer(h.challenge,{privateKey:generateKeyPairSync('x25519').privateKey}),null);
 assert.equal(f.answer(h.challenge,{expectedScope:{...f.scope,channelRef:'i'.repeat(43)}}),null);
 assert.equal(f.answer({...h.challenge,company:'other-co'}),null);
 assert.equal(f.answer({...h.challenge,ephemeralSpki:'A'.repeat(59)}),null);
 assert.equal(f.answer({...h.challenge,nonce:'A'.repeat(44)}),null);
 assert.equal(f.answer({...h.challenge,expiresAtMs:h.challenge.expiresAtMs+1000}),null);
 const proof=f.answer(h.challenge);
 assert.equal(h.verifyOnce(proof,{...f.scope,identity:'other-person'}),false);
 assert.equal(h.verifyOnce(proof,f.scope),false,'rejected attempt also consumes the challenge');
});

test('challenge substitution, altered proof, expiry and operator cancellation are not replayable',()=>{
 const f=fixture(),a=f.make(),b=f.make(),c=f.make(),d=f.make(),e=f.make();
 const proof=f.answer(a.challenge);
 assert.equal(b.verifyOnce(proof,f.scope),false);
 assert.equal(c.verifyOnce({...proof,challengeId:c.challenge.challengeId},f.scope),false);
 const old=f.answer(d.challenge);
 f.advance(120_000);
 assert.equal(f.answer(d.challenge),null);
 assert.equal(d.verifyOnce(old,f.scope),false);
 e.cancel();
 assert.equal(e.verifyOnce(proof,f.scope),false);
 a.cancel();
});
