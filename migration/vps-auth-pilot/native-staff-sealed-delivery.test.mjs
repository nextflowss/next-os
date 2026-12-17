import assert from 'node:assert/strict';
import test from 'node:test';
import {createDecipheriv,createHash,createPublicKey,diffieHellman,generateKeyPairSync,hkdfSync} from 'node:crypto';
import {createSealedPrivateStaffDelivery,openIsolatedSealedStaffEnrollment} from './native-staff-sealed-delivery.mjs';

const tick=1_798_000_000_000;
const expiresAt=new Date(tick+30000).toISOString();
const receipt='a0123456-789a-4bcd-8def-0123456789ab';
const code='fixture-org.'+'x'.repeat(43);
const identity='fixture-owner',company='fixture-org',approvalRef='a'.repeat(24);
const database='nextos_migration_sealed_staff_qa';
function owner(){
 const own=generateKeyPairSync('x25519');
 return {...own,recipientRef:createHash('sha256').update(own.publicKey.export({type:'spki',format:'der'})).digest('base64url'),
  publicKeyPem:own.publicKey.export({type:'spki',format:'pem'})};
}
const decode=x=>Buffer.from(x,'base64url');
function open(packet,recipient){
 const {format,recipientRef,receipt,expiresAt,ephemeralSpki,salt,iv,ciphertext,tag}=packet;
 const aad=Buffer.from(JSON.stringify([format,recipientRef,receipt,expiresAt,ephemeralSpki,salt,iv]));
 const key=diffieHellman({privateKey:recipient.privateKey,publicKey:createPublicKey({key:decode(ephemeralSpki),format:'der',type:'spki'})});
 const decipher=createDecipheriv('aes-256-gcm',Buffer.from(hkdfSync('sha256',key,decode(salt),aad,32)),decode(iv));
 decipher.setAAD(aad);
 decipher.setAuthTag(decode(tag));
 return Buffer.concat([decipher.update(decode(ciphertext)),decipher.final()]).toString();
}
function fixture(recipient,{directoryKey=recipient.publicKeyPem,sinkResult=true}={}){
 const packets=[];
 const recipientDirectory={async findVerifiedKey(ref){return {status:'verified',recipientRef:ref,publicKeyPem:directoryKey};}};
 const receipts=new Set();
 const privateSink={async putOnce(packet){
  if(receipts.has(packet.receipt))return false;
  receipts.add(packet.receipt); packets.push(packet); return sinkResult;
 }};
 return {recipientDirectory,privateSink,packets,now:()=>tick};
}
test('only the exact bound key can open the sealed code; content and header tampering fail',async()=>{
 const a=owner(),b=owner(),f=fixture(a);
 const transport=createSealedPrivateStaffDelivery(f);
 assert.equal(await transport.deliverPrivate({recipientRef:a.recipientRef,receipt,expiresAt,code}),true);
 assert.equal(f.packets.length,1);
 const packet=f.packets[0];
 assert.ok(!JSON.stringify(packet).includes(code));
 assert.equal(open(packet,a),code);
 assert.throws(()=>open(packet,b));
 for(const changes of [{expiresAt:new Date(tick+60000).toISOString()},{receipt:receipt.replace(/^a/,'b')},{recipientRef:b.recipientRef}])
  assert.throws(()=>open({...packet,...changes},a));
 assert.equal(await transport.deliverPrivate({recipientRef:a.recipientRef,receipt,expiresAt,code}),false);
});
test('key substitution, expired approval delivery and unconfirmed persistence fail closed',async()=>{
 const a=owner(),b=owner(),base={recipientRef:a.recipientRef,receipt,expiresAt,code};
 const mismatch=fixture(a,{directoryKey:b.publicKeyPem});
 assert.equal(await createSealedPrivateStaffDelivery(mismatch).deliverPrivate(base),false);
 assert.equal(mismatch.packets.length,0);
 const fresh=fixture(a);
 assert.equal(await createSealedPrivateStaffDelivery(fresh).deliverPrivate({...base,expiresAt:new Date(tick).toISOString()}),false);
 assert.equal(fresh.packets.length,0);
 assert.equal(await createSealedPrivateStaffDelivery(fixture(a,{sinkResult:false})).deliverPrivate(base),false);
});
test('composition requires isolated separate pools and delivers only after a scope-bound claim',async()=>{
 const a=owner(),f=fixture(a);
 let approvalUsed=false,issuances=0;
 const approvalPool={async query(q,args){
  if(!args)return {rows:[{role:'nextos_app_staff_approval',database,permitted:true}]};
  const scope=args.slice(0,3).join(':')===[approvalRef,identity,company].join(':');
  if(q.includes('find_verified'))return {rows:scope&&!approvalUsed?[{approval_ref:approvalRef,identity_id:identity,
   company_id:company,recipient_ref:a.recipientRef,expires_ms:String(tick+10000)}]:[]};
  assert.equal(args[3],a.recipientRef);
  assert.equal(args[4],tick+10000);
  const claimed=scope&&!approvalUsed;approvalUsed=approvalUsed||claimed;
  return {rows:[{claimed}]};
 }};
 const issuerPool={async query(q,args){
  if(!args)return {rows:[{role:'nextos_app_staff_invitation_issuer',database,permitted:true}]};
  assert.match(q,/issue_google_staff_invitation/);
  assert.deepEqual(args.slice(0,2),[identity,company]);
  assert.match(args[2],/^[a-f0-9]{64}$/);
  issuances++;return {rows:[{expiry:expiresAt}]};
 }};
 const opts={database,issuerPool,approvalPool,...f};
 await assert.rejects(openIsolatedSealedStaffEnrollment({...opts,database:'production'}),/ISOLATED_REQUIRED/);
 await assert.rejects(openIsolatedSealedStaffEnrollment({...opts,issuerPool:approvalPool}),/ISOLATED_REQUIRED/);
 const e=await openIsolatedSealedStaffEnrollment(opts);
 assert.deepEqual(await e.issue({identity,company:'other',approvalRef}),{status:'denied'});
 assert.equal(issuances,0);
 const result=await e.issue({identity,company,approvalRef});
 assert.equal(result.status,'delivered');
 assert.equal(issuances,1);
 assert.match(open(f.packets[0],a),/^fixture-org\.[A-Za-z0-9_-]{43}$/);
 assert.ok(!JSON.stringify(result).includes('fixture-org.'));
 assert.deepEqual(await e.issue({identity,company,approvalRef}),{status:'denied'});
 assert.equal(issuances,1);
});
