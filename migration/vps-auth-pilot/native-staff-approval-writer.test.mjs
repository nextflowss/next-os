import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {openPrivateStaffApprovalWriter} from './native-staff-approval-writer.mjs';

const database='nextos_migration_writer_fixtures';
const role='nextos_app_staff_approval_writer';
const opaque=()=>randomBytes(32).toString('base64url');
const record=Object.freeze({approvalRef:opaque(),reviewVersion:opaque(),identity:'fixture-id',
 company:'fixture-company',profile:'fixture-profile',role:'producao',recipientRef:opaque(),
 recipientRole:'nextos_staff_recipient_fixture',channelRef:opaque(),challengeId:randomUUID(),expiresAtMs:1_800_020_000_000});

function fake({checked={database,role,permitted:true},saved=true,commitLost=false}={}){
 const calls=[],released=[];
 const pool={async connect(){return {release(value){released.push(value);},async query(sql,args){
  calls.push([sql,args]);
  if(sql.startsWith('SELECT current_database'))return {rows:[checked]};
  if(sql.startsWith('SELECT nextos_staff_approval.record'))return {rows:[{saved}]};
  if(sql==='COMMIT'&&commitLost)throw Error('provider detail must not be returned');
  return {rows:[]};
 }};}};
 return {writer:openPrivateStaffApprovalWriter({database,pool}),calls,released};
}
test('writes only an exact scoped approval and waits for synchronously confirmed commit',async()=>{
 const {writer,calls,released}=fake();
 assert.equal(await writer.recordDeviceVerifiedOnce(record),true);
 assert.equal(calls[0][0],'BEGIN');
 assert.equal(calls[1][0],'SET LOCAL synchronous_commit=on');
 assert.match(calls[2][0],/session_user=current_user/);
 assert.match(calls[2][0],/record_device_verified_once/);
 assert.deepEqual(JSON.parse(calls[3][1][0]),record);
 assert.equal(calls[4][0],'COMMIT');
 assert.deepEqual(released,[false]);
});
test('wrong config/scope fails closed before writing; invalid shape never gets a database connection',async()=>{
 assert.throws(()=>openPrivateStaffApprovalWriter({database:'live',pool:{connect(){}}}),/ISOLATED_REQUIRED/);
 let f=fake();
 assert.equal(await f.writer.recordDeviceVerifiedOnce({...record,subject:'caller-controlled'}),false);
 assert.equal(await f.writer.recordDeviceVerifiedOnce({...record,role:'admin'}),false);
 assert.equal(await f.writer.recordDeviceVerifiedOnce({...record,receiver:'wrong'}),false);
 assert.equal(f.calls.length,0);
 for(const checked of [{database:'other',role,permitted:true},{database,role:'operator',permitted:true},{database,role,permitted:false}]){
  f=fake({checked});
  assert.equal(await f.writer.recordDeviceVerifiedOnce(record),false);
  assert.equal(f.calls.length,4);
  assert.equal(f.calls[3][0],'ROLLBACK');
  assert.deepEqual(f.released,[true]);
 }
});
test('a lost result is distinct from definitive denial and does not retry or expose error contents',async()=>{
 const lost=fake({commitLost:true});
 await assert.rejects(lost.writer.recordDeviceVerifiedOnce(record),{message:'STAFF_APPROVAL_WRITER_UNCONFIRMED'});
 assert.equal(lost.calls.filter(([sql])=>sql.startsWith('SELECT nextos_staff_approval.record')).length,1);
 assert.deepEqual(lost.released,[true]);
 assert.equal(await fake({saved:false}).writer.recordDeviceVerifiedOnce(record),false);
 await assert.rejects(fake({saved:1}).writer.recordDeviceVerifiedOnce(record),{message:'STAFF_APPROVAL_WRITER_UNCONFIRMED'});
});
