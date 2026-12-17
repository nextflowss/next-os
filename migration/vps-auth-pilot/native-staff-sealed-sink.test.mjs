import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync} from 'node:crypto';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {createSealedPrivateStaffDelivery,openPrivateStaffDelivery} from './native-staff-sealed-delivery.mjs';
import {openPrivateStaffPacketRecipient,openPrivateStaffPacketWriter} from './native-staff-sealed-sink.mjs';

const database='nextos_migration_sealed_packet_qa';
const writer='nextos_app_staff_packet_writer';
const alice='nextos_staff_recipient_alice_qa',bob='nextos_staff_recipient_bob_qa';
const guest='nextos_staff_recipient_guest_qa';
const device=generateKeyPairSync('x25519');
const recipientRef=createHash('sha256').update(device.publicKey.export({type:'spki',format:'der'})).digest('base64url');
const otherRef='b'.repeat(43);
const sql=name=>readFile(new URL(name,import.meta.url),'utf8');
const schemas=['schema.sql','staff-federated-schema.sql','native-staff-enrollment-schema.sql',
 'native-staff-invitation-issuer-schema.sql','native-staff-approval-store.sql','native-staff-sealed-sink.sql'];
const receipt=(id='1')=>id.padStart(8,'0')+'-0000-4000-8000-000000000000';

function isolatedPool(pg,role,{failCommit=false}={}){
 return {async connect(){
  assert.ok([writer,alice,bob,guest].includes(role));
  await pg.exec('SET SESSION AUTHORIZATION '+role);
  return {async query(statement,args){
   const result=await pg.query(statement,args);
   if(failCommit&&statement==='COMMIT')throw Error('fixture connection lost after commit');
   return result;
  },release(){/* each call restores role in its harness */}};
 }};
}

test('migration guard rejects a database outside private migration naming',async t=>{
 const pg=new PGlite();t.after(()=>pg.close());
 await assert.rejects(pg.exec(await sql(schemas.at(-1))),/staff_packet_isolated_database_required/);
});

test('real PostgreSQL engine: durable scope, write-once, take-once, expiry, revocation and lost commit acknowledgement',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'nextos-packet-pg-'));
 const init=new PGlite(dir);
 await init.exec('CREATE DATABASE '+database);
 await init.close();
 let pg=new PGlite(dir,{database});
 t.after(async()=>{if(!pg.closed)await pg.close();await rm(dir,{recursive:true,force:true});});
 for(const name of schemas)await pg.exec(await sql(name));
 await pg.exec(`
   REVOKE CREATE,TEMP ON DATABASE ${database} FROM PUBLIC;
   CREATE ROLE ${writer} LOGIN NOINHERIT;
   CREATE ROLE ${alice} LOGIN NOINHERIT;
   CREATE ROLE ${bob} LOGIN NOINHERIT;
   CREATE ROLE ${guest} LOGIN NOINHERIT;
   GRANT USAGE ON SCHEMA nextos_staff_packet TO ${writer},${alice},${bob},${guest};
   GRANT EXECUTE ON FUNCTION nextos_staff_packet.put_once(jsonb) TO ${writer};
   GRANT EXECUTE ON FUNCTION nextos_staff_packet.take_once(uuid) TO ${alice},${bob};
   INSERT INTO nextos_staff_packet.recipient_scope(recipient_ref,login_oid,login_name,enabled)
   SELECT CASE WHEN rolname='${alice}' THEN '${recipientRef}' ELSE '${otherRef}' END,oid,rolname,true
   FROM pg_roles WHERE rolname IN ('${alice}','${bob}');
   INSERT INTO nextos_auth.identity (id,email,enabled) VALUES
     ('alice','alice@example.invalid',true),('bob','bob@example.invalid',true);
   INSERT INTO nextos_auth.membership (identity_id,company_id,role,enabled) VALUES
     ('alice','alpha','operations',true),('bob','beta','operations',true);
 `);
 const scope=(role,fn)=>async(...args)=>{try{return await fn(role,...args);}finally{await pg.exec('SET SESSION AUTHORIZATION postgres');}};
 const put=scope(writer,(role,p,opts)=>openPrivateStaffPacketWriter({pool:isolatedPool(pg,role,opts),database}).putOnce(p));
 const take=(role,id)=>scope(role,(r,ref)=>openPrivateStaffPacketRecipient({pool:isolatedPool(pg,r),database,role:r}).takeOnce(ref))(id);
 async function prepare(id,{claimed=true,otherCompany=false,otherRecipient=false,invalidUntil=false,revoked=false}={}){
  const {rows:[{expiry}]}=await pg.query(`INSERT INTO nextos_auth.google_staff_invitation
    (token_hash,identity_id,company_id,credential_version,receipt_id,issued_at,expires_at)
    SELECT repeat($1,64),'alice','alpha',credential_version,$2,clock_timestamp()-interval '2 hours',
      date_trunc('milliseconds',clock_timestamp())+($3::int*interval '1 minute')
    FROM nextos_auth.identity WHERE id='alice' RETURNING expires_at AS expiry`,[id,receipt(id),invalidUntil?-1:20]);
  await pg.query(`INSERT INTO nextos_staff_approval.approval
    (approval_ref,identity_id,company_id,recipient_ref,expires_ms,receipt,claimed_at,revoked_at)
    VALUES(repeat($1,24),$2,$3,$4,floor(extract(epoch FROM clock_timestamp()+interval '4 minutes')*1000)::bigint,
      $5::uuid,CASE WHEN $5::uuid IS NULL THEN NULL ELSE clock_timestamp() END,
      CASE WHEN $6::boolean THEN clock_timestamp() ELSE NULL END)`,
   [id,otherCompany?'bob':'alice',otherCompany?'beta':'alpha',otherRecipient?otherRef:recipientRef,claimed?receipt(id):null,revoked]);
  return {format:'nextos-staff-enrollment-sealed-v1',recipientRef,receipt:receipt(id),
   expiresAt:new Date(expiry).toISOString(),ephemeralSpki:'X'.repeat(59),salt:'X'.repeat(43),
   iv:'X'.repeat(16),ciphertext:'X'.repeat(60),tag:'X'.repeat(22)};
 }
 const first=await prepare('1');
 assert.equal(await put({...first,plaintext:'bad'}),false);
 assert.equal(await put({...first,ciphertext:'plaintext.invite'}),false);
 assert.equal(await put({...first,expiresAt:'2027-99-99T00:00:00.000Z'}),false);
 assert.equal(await put({...first,expiresAt:new Date(Date.parse(first.expiresAt)+1000).toISOString()}),false);
 for(const [i,opts] of [['2',{claimed:false}],['3',{otherCompany:true}],['4',{otherRecipient:true}],
  ['5',{invalidUntil:true}],['6',{revoked:true}]])
  assert.equal(await put(await prepare(i,opts)),false);
 assert.equal(await put(first),true);
 assert.equal(await put(first),false);
 assert.equal(await take(bob,first.receipt),null);
 assert.equal(await take(guest,first.receipt),null);
 const realPacket=await prepare('a');
 const invite='alpha.'+'a'.repeat(43);
 const transport=createSealedPrivateStaffDelivery({
  recipientDirectory:{async findVerifiedKey(ref){return {status:'verified',recipientRef:ref,publicKeyPem:device.publicKey.export({type:'spki',format:'pem'})};}},
  privateSink:{putOnce:put},
 });
 assert.equal(await transport.deliverPrivate({recipientRef,receipt:realPacket.receipt,expiresAt:realPacket.expiresAt,code:invite}),true);
 await pg.close();
 pg=new PGlite(dir,{database});
 assert.equal(await take(bob,realPacket.receipt),null);
 const packetJson=await take(alice,realPacket.receipt);
 assert.equal(typeof packetJson,'string');
 assert.ok(!packetJson.includes(invite));
 assert.equal(await openPrivateStaffDelivery({packetJson,privateKey:device.privateKey,expectedReceipt:realPacket.receipt,
  consume(bytes){assert.deepEqual(bytes,Buffer.from(invite));return true;}}),true);
 assert.equal(await take(alice,realPacket.receipt),null);
 assert.deepEqual(JSON.parse(await take(alice,first.receipt)),first);
 assert.equal(await take(alice,first.receipt),null);
 assert.equal(await put(first),false);
 const {rows:[row]}=await pg.query(`SELECT packet IS NULL AS erased,taken_at IS NOT NULL AS taken
  FROM nextos_staff_packet.sealed_packet WHERE receipt=$1`,[first.receipt]);
 assert.deepEqual(row,{erased:true,taken:true});
 const later=await prepare('7');
 assert.equal(await put(later),true);
 await pg.query(`UPDATE nextos_auth.google_staff_invitation SET revoked_at=clock_timestamp() WHERE receipt_id=$1`,[later.receipt]);
 assert.equal(await take(alice,later.receipt),null);
 const pending=await prepare('8');
 assert.equal(await put(pending,{failCommit:true}),false);
 assert.equal(await put(pending),false);
 assert.deepEqual(JSON.parse(await take(alice,pending.receipt)),pending);
 const disabled=await prepare('9');
 assert.equal(await put(disabled),true);
 await pg.query('UPDATE nextos_staff_packet.recipient_scope SET enabled=false WHERE recipient_ref=$1',[recipientRef]);
 assert.equal(await take(alice,disabled.receipt),null);
 const withRole=(role,fn)=>scope(role,async r=>{await pg.exec('SET SESSION AUTHORIZATION '+r);return fn();})();
 await assert.rejects(withRole(alice,()=>pg.query('SELECT * FROM nextos_staff_packet.sealed_packet')),
  /permission denied/);
 await assert.rejects(withRole(writer,()=>pg.query('SELECT nextos_staff_packet.take_once($1)',[first.receipt])),
  /permission denied/);
 await pg.exec(`GRANT EXECUTE ON FUNCTION nextos_staff_packet.put_once(jsonb) TO ${alice}`);
 const {rows:[denied]}=await withRole(alice,()=>pg.query('SELECT nextos_staff_packet.put_once($1::jsonb) AS saved',[JSON.stringify(disabled)]));
 assert.equal(denied.saved,false,'SQL rejects role mixup even with accidental EXECUTE grant');
});
