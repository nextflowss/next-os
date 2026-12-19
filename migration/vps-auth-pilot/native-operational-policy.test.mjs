import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {openNativeOperationalPolicy} from './native-operational-policy.mjs';
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const domain=Buffer.from('nextos.native-operational-policy.v1\0');
const verifyKey=publicKey.export({format:'pem',type:'spki'}).toString();
const origin='https://www.nextflowss.com',database='nextos_migration_p0_20261216',startsAt=1800000000;
const grant={companyId:'tenant-a',identityId:'actor',profileId:'profile',profileDigest:'1'.repeat(64),role:'producao',operation:'agenda.internal.create'};
const second={...grant,identityId:'admin',profileId:'admin-profile',role:'admin',operation:'contract.internal_note'};
const policy={version:1,origin,database,startsAt,expiresAt:startsAt+3600,grants:[grant,second]};
function envelope(value,context=domain){
 const payload=Buffer.from(typeof value==='string'?value:JSON.stringify(value));
 return {payload:payload.toString('base64url'),signature:sign(null,Buffer.concat([context,payload]),privateKey).toString('base64url')};
}
const open=(value=policy,now=()=>startsAt*1000)=>openNativeOperationalPolicy({envelope:envelope(value),verifyKey,origin,database,now});

test('signed lot binds same company, actor, profile, role and operation and expires without restart',()=>{
 let now=startsAt*1000;
 const verified=open(policy,()=>now);
 assert.deepEqual(verified.lookup(grant),grant);
 assert.deepEqual(verified.lookup(second),second);
 assert.equal(Object.isFrozen(verified.lookup(grant)),true);
 for(const patch of [{companyId:'tenant-b'},{identityId:'another'},{profileId:'another'},{role:'admin'},{operation:'contract.internal_note'}])
  assert.equal(verified.lookup({...grant,...patch}),null);
 now=(startsAt+3600)*1000;assert.equal(verified.lookup(grant),null);
 now=(startsAt-1)*1000;assert.equal(verified.lookup(grant),null);
});

test('unsigned, tampered, misbound, excessive, ambiguous and overbroad policies fail closed',()=>{
 const invalid=/NATIVE_OPERATIONAL_POLICY_INVALID/;
 for(const patch of [{origin:'https://example.invalid'},{database:'nextos'},{expiresAt:startsAt+2678400},
  {grants:[grant,grant]},{grants:[{...grant,identityId:'*'}]},{grants:[{...grant,projectId:'arbitrary'}]},
  {grants:[{...grant,operation:'contract.internal_note'}]},{grants:[{...grant,operation:'agenda.external.create'}]}])
  assert.throws(()=>open({...policy,...patch}),invalid);
 assert.throws(()=>open(JSON.stringify(policy).replace('"version":1','"version":1,"version":1')),invalid);
 const orig=envelope(policy),other=envelope({...policy,expiresAt:startsAt+3599});
 for(const bad of [{...orig,payload:other.payload},envelope(policy,Buffer.from('another-domain')),{},null])
  assert.throws(()=>openNativeOperationalPolicy({envelope:bad,verifyKey,origin,database}),invalid);
 const otherKey=generateKeyPairSync('ed25519').publicKey.export({format:'pem',type:'spki'}).toString();
 assert.throws(()=>openNativeOperationalPolicy({envelope:orig,verifyKey:otherKey,origin,database}),invalid);
});

test('standing approval requires both the new signature and exact deployment pin',()=>{
 const v2={...policy,version:2,expiresAt:null};
 const prefix=Buffer.from('nextos.native-operational-policy.v2\0');
 const pin=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
 let clock=startsAt-1;
 const args={envelope:envelope(v2,prefix),verifyKey,origin,database,approvedDigest:pin(v2),now:()=>clock*1000};
 const enabled=openNativeOperationalPolicy(args);
 assert.equal(enabled.lookup(grant),null);
 clock+=366*86400;
 assert.deepEqual(enabled.lookup(grant),grant);
 assert.deepEqual(enabled.lookup(second),second);
 for(const patch of [{role:'admin'},{companyId:'b'},{identityId:'other'},{profileId:'b'},{operation:'contract.internal_note'}])
  assert.equal(enabled.lookup({...grant,...patch}),null);
 const reject=patch=>assert.throws(()=>openNativeOperationalPolicy({...args,...patch}),/POLICY_INVALID/);
 reject({approvedDigest:undefined});
 reject({approvedDigest:pin(policy)});
 reject({envelope:envelope(v2)});
 reject({envelope:envelope(policy),approvedDigest:pin(policy)});
 reject({envelope:envelope({...v2,grants:[second]},prefix)});
 for(const value of [policy,{...v2,expiresAt:startsAt+10},{...v2,grants:[{...second,role:'producao'}]}])
  reject({envelope:envelope(value,prefix),approvedDigest:pin(value)});
});
