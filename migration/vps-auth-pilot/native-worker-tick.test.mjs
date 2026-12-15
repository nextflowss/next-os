import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createGoogleDriveCredentialResolver,createGoogleCalendarCredentialResolver,runWorkerTick} from './native-worker-tick.mjs';
test('tenant credential resolver uses fixed OAuth endpoint and refuses cross-tenant/rotated credentials',async()=>{
 const row={companyId:'tenant-a',credentialRef:'ref-a',clientId:'client',clientSecret:'fixture-secret',refreshToken:'fixture-refresh'};
 let calls=0;
 const resolver=createGoogleDriveCredentialResolver([row],{fetchImpl:async(url,init)=>{
  calls++;assert.equal(url,'https://oauth2.googleapis.com/token');assert.equal(init.redirect,'error');
  assert.equal(init.body.get('grant_type'),'refresh_token');assert.equal(init.body.get('refresh_token'),'fixture-refresh');
  return Response.json({access_token:'fixture-access',token_type:'Bearer',expires_in:3600,scope:'https://www.googleapis.com/auth/drive'});
 }});
 await assert.rejects(resolver({companyId:'tenant-b',credentialRef:'ref-a'}),{code:'DRIVE_CREDENTIAL_UNAVAILABLE'});
 await assert.rejects(resolver({companyId:'tenant-a',credentialRef:'wrong'}),{code:'DRIVE_CREDENTIAL_UNAVAILABLE'});
 assert.equal(calls,0);
 assert.deepEqual(await resolver({companyId:'tenant-a',credentialRef:'ref-a'}),{companyId:'tenant-a',credentialRef:'ref-a',accessToken:'fixture-access'});
 assert.equal(calls,1);
 assert.throws(()=>createGoogleDriveCredentialResolver([row,{...row,companyId:'tenant-b'}]),{code:'DRIVE_CREDENTIAL_UNAVAILABLE'});
 const rotated=createGoogleDriveCredentialResolver([row],{fetchImpl:async()=>Response.json({access_token:'fixture-access',refresh_token:'new-secret',token_type:'Bearer',expires_in:3600})});
 await assert.rejects(rotated({companyId:'tenant-a',credentialRef:'ref-a'}),{code:'DRIVE_CREDENTIAL_UNAVAILABLE'});
});
test('bounded tick counts only confirmed outcomes, continues other jobs and refuses unavailable handlers',async()=>{
 const states=['succeeded','retry_scheduled','blocked','idle'];
 const worker={enqueueDue:async()=>({status:'ok',queued:3}),runOne:async()=>({status:states.shift()})};
 assert.deepEqual(await runWorkerTick({kind:'maintenance',worker}),{kind:'maintenance',queued:3,completed:1,retries:1,blocked:1,stopped:'idle'});
 let count=0;
 assert.deepEqual(await runWorkerTick({kind:'drive',worker:{runOne:async()=>{count++;return {status:'delivered'};}}}),{kind:'drive',queued:0,completed:2,retries:0,blocked:0,stopped:'limit'});assert.equal(count,2);
 await assert.rejects(runWorkerTick({kind:'maintenance',worker:{enqueueDue:async()=>({status:'handler_not_configured'}),runOne:async()=>{throw Error('must not run');}}}),/WORKER_NOT_READY/);
});

test('Calendar credentials isolate tenants and enforce Calendar event scopes when supplied',async()=>{
 const row={companyId:'tenant-a',credentialRef:'cal-ref',clientId:'client',clientSecret:'fixture-secret',refreshToken:'fixture-refresh'};
 const payload={access_token:'fixture-cal-access',token_type:'Bearer',expires_in:3600};
 const scope='https://www.googleapis.com/auth/calendar.events';
 let calls=0;
 const resolver=createGoogleCalendarCredentialResolver([row],{fetchImpl:async(url,init)=>{
  calls++;assert.equal(url,'https://oauth2.googleapis.com/token');assert.equal(init.redirect,'error');
  assert.equal(init.body.get('refresh_token'),'fixture-refresh');
  return Response.json({...payload,scope});
 }});
 await assert.rejects(resolver({companyId:'tenant-b',credentialRef:'cal-ref'}),{code:'CALENDAR_CREDENTIAL_UNAVAILABLE'});
 assert.equal(calls,0);
 assert.deepEqual(await resolver({companyId:'tenant-a',credentialRef:'cal-ref'}),{companyId:'tenant-a',credentialRef:'cal-ref',accessToken:'fixture-cal-access'});
 for(const invalid of [{scope:'https://www.googleapis.com/auth/drive'},{scope:scope+' https://www.googleapis.com/auth/calendar'},{scope,refresh_token:'unexpected-rotation'}]){
  const rejected=createGoogleCalendarCredentialResolver([row],{fetchImpl:async()=>Response.json({...payload,...invalid})});
  await assert.rejects(rejected({companyId:'tenant-a',credentialRef:'cal-ref'}),{code:'CALENDAR_CREDENTIAL_UNAVAILABLE'});
 }
 assert.throws(()=>createGoogleCalendarCredentialResolver([row,{...row,companyId:'tenant-b'}]),{code:'CALENDAR_CREDENTIAL_UNAVAILABLE'});
});
test('Calendar tick handles superseded revisions and counts confirmed deliveries only',async()=>{
 const states=['superseded','delivered','retry_scheduled','blocked','idle'];
 const worker={runOne:async()=>({status:states.shift()})};
 assert.deepEqual(await runWorkerTick({kind:'calendar',worker,maxJobs:5}),{kind:'calendar',queued:0,completed:1,retries:1,blocked:1,superseded:1,stopped:'idle'});
 let calls=0;
 assert.deepEqual(await runWorkerTick({kind:'calendar',worker:{runOne:async()=>{calls++;return {status:'delivered'};}}}),{kind:'calendar',queued:0,completed:2,retries:0,blocked:0,superseded:0,stopped:'limit'});
 assert.equal(calls,2);
 await assert.rejects(runWorkerTick({kind:'calendar',worker:{runOne:async()=>({status:'unverified'})}}),/WORKER_UNCONFIRMED/);
});
