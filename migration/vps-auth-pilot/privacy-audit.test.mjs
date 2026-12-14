import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPrivacyAudit,postgresAuditAppend,appendStatement,previewRetention,auditStaffAuth} from './privacy-audit.mjs';
const key=Buffer.alloc(32,7), now=Date.parse('2026-12-14T00:00:00Z');
const fixture=()=>{const events=[];return {events,record:createPrivacyAudit({key,now:()=>now,append:async e=>events.push(e)})}};
test('allowlisted events exclude raw identifiers and domain-separate references',async()=>{
  const {record,events}=fixture();
  await record({action:'access',outcome:'allowed',actorId:'fixture@example.invalid',companyId:'fixture@example.invalid'});
  await record({action:'access',outcome:'allowed',actorId:'fixture@example.invalid',companyId:'fixture@example.invalid'});
  assert.match(events[0].actorRef,/^[a-f0-9]{64}$/);assert.notEqual(events[0].actorRef,events[0].companyRef);
  assert.equal(events[0].actorRef,events[1].actorRef);assert.notEqual(events[0].id,events[1].id);
  assert.ok(!JSON.stringify(events).includes('fixture@example.invalid'));
  assert.notEqual(events[0].actorRef,await (async()=>{let x;await createPrivacyAudit({key:Buffer.alloc(32,8),append:async e=>{x=e}})({action:'access',outcome:'allowed',actorId:'fixture@example.invalid',companyId:'fixture@example.invalid'});return x.actorRef})());
});
test('rejects secrets and free-form data rather than silently storing them',async()=>{
  const {record,events}=fixture();
  for(const e of [{action:'password',outcome:'ok',password:'secret'},{action:'password',outcome:'ok',email:'test@example.invalid'},{action:'password',outcome:'ok',token:'secret'},{action:'password',outcome:'ok',cpf:'123'},{action:'password',outcome:'ok',actorId:'unverified'},{action:'access',outcome:'denied',companyId:'unverified'},{action:'federation',outcome:'invalid',provider:'unknown'},{action:'__proto__',outcome:'ok'},{action:'access',outcome:'allowed',actorId:'x'}]) await assert.rejects(record(e));
  assert.equal(events.length,0);assert.throws(()=>createPrivacyAudit({key:Buffer.alloc(8),append:async()=>{}}));
});
test('password and federation audit excludes request payloads and tokens; tenant check stays in service',async()=>{
  const {record,events}=fixture();let revoked=false;
  const sessions={signIn:async()=>({outcome:'ok',token:'raw-session-secret'}),getAccess:async(t,c)=>c==='A'?{userId:'staff-a',companyId:'A',role:'admin'}:null,signOut:async()=>{revoked=true}};
  const auth=auditStaffAuth({sessions,federation:{complete:async()=>({outcome:'ok',token:'social-secret'})},record});
  await auth.signIn('secret@example.invalid','password-secret');await auth.completeFederation('google',{code:'oauth-secret'});
  assert.equal((await auth.getAccess('raw-session-secret','A')).role,'admin');assert.equal(await auth.getAccess('raw-session-secret','B'),null);
  await auth.signOut('raw-session-secret');assert.equal(revoked,true);
  assert.deepEqual(events.map(e=>e.outcome),['ok','ok','allowed','denied','ok']);
  for(const secret of ['secret@example.invalid','password-secret','raw-session-secret','social-secret','oauth-secret','staff-a'])assert.ok(!JSON.stringify(events).includes(secret));
  assert.equal(events[3].companyRef,null);
});
test('audit failure prevents returning a new session and denies an access grant',async()=>{
  const revoked=[];const sessions={signIn:async()=>({outcome:'ok',token:'new'}),getAccess:async()=>({userId:'a',companyId:'A'}),signOut:async t=>revoked.push(t)};
  const auth=auditStaffAuth({sessions,federation:{complete:async()=>({outcome:'ok',token:'social'})},record:async()=>{throw Error('db failure')}});
  await assert.rejects(auth.signIn('x','y'),/Audit unavailable/);await assert.rejects(auth.completeFederation('apple',{}),/Audit unavailable/);
  await assert.rejects(auth.getAccess('token','A'));await assert.rejects(auth.getAccess('token','B'),/scope mismatch/);
  assert.deepEqual(revoked,['new','social']);
});
test('audit insert is parameterized; retention review is read-only and excludes holds',async()=>{
  const calls=[];const pool={async query(...args){calls.push(args);return {rowCount:1,rows:[{candidates:'3'}]}}};
  const record=createPrivacyAudit({key,now:()=>now,append:postgresAuditAppend(pool)});await record({action:'password',outcome:'invalid'});
  assert.equal(calls[0][0],appendStatement);assert.equal(calls[0][1].length,7);
  await assert.rejects(previewRetention(pool,{}));const r=await previewRetention(pool,{auditDays:90,now});
  assert.equal(r.candidates,'3');assert.equal(r.cutoff,'2026-09-15T00:00:00.000Z');assert.match(calls[1][0],/^SELECT/);assert.match(calls[1][0],/NOT legal_hold/);
});
