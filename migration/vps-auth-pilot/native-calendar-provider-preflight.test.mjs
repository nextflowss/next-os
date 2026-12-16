import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {checkCalendarProvider} from './native-calendar-provider-preflight.mjs';

const target={companyId:'fixture-company',credentialRef:'calendar-ref',calendarId:'fixture-calendar@group.calendar.google.com'};
const scope={companyId:target.companyId,credentialRef:target.credentialRef};
const credential={...scope,accessToken:'synthetic-token'};
const getAccessToken=async req=>{assert.deepEqual(req,scope);return credential;};
const provider=(accessRole='owner')=>Response.json({kind:'calendar#events',accessRole});

test('manual Calendar check reads only scalar destination metadata with scoped OAuth',async()=>{
 let requests=0;
 const actual=await checkCalendarProvider({target,getAccessToken,fetchImpl:async(raw,opts)=>{
  requests++;
  const url=new URL(raw);
  assert.equal(url.origin,'https://www.googleapis.com');
  assert.equal(url.pathname,'/calendar/v3/calendars/fixture-calendar%40group.calendar.google.com/events');
  assert.deepEqual([...url.searchParams.entries()],[['fields','kind,accessRole'],['maxResults','1']]);
  assert.equal(opts.method,'GET');
  assert.equal(opts.redirect,'error');
  assert.equal(opts.headers.Authorization,'Bearer synthetic-token');
  assert.ok(opts.signal instanceof AbortSignal);
  assert.equal(opts.body,undefined);
  return provider();
 }});
 assert.equal(requests,1);
 assert.deepEqual(actual,{kind:'calendar',status:'provider_checked',secondaryDestinationVerified:true,
  ownerRoleVerified:true,identityVerified:false,writeVerified:false,activated:false});
});

test('primary, personal, URL and extra fields fail before obtaining OAuth',async()=>{
 const noTraffic=async()=>assert.fail('no OAuth or provider requests');
 for(const input of [
  {...target,calendarId:'primary'},{...target,calendarId:'user@example.com'},
  {...target,calendarId:'https://example.com/calendar'},{...target,other:true}
 ])await assert.rejects(checkCalendarProvider({target:input,getAccessToken:noTraffic,fetchImpl:noTraffic}),{code:'CALENDAR_PREFLIGHT_CONFIG'});
});

test('wrong company/token reference or malformed credential never reaches provider',async()=>{
 for(const candidate of [
  {...credential,companyId:'another-company'},{...credential,credentialRef:'another-ref'},{...credential,accessToken:'fixture\ninvalid'},null
 ])await assert.rejects(checkCalendarProvider({target,getAccessToken:async()=>candidate,fetchImpl:async()=>assert.fail('no provider traffic')}),{code:'CALENDAR_PREFLIGHT_OAUTH'});
});

test('reader, writer or no-access grants cannot pass the owner gate',async()=>{
 for(const role of ['none','freeBusyReader','reader','writerWithoutPrivateAccess','writer'])await assert.rejects(
  checkCalendarProvider({target,getAccessToken,fetchImpl:async()=>provider(role)}),{code:'CALENDAR_PREFLIGHT_ACCESS'});
});

test('non-success, wrong collection or unexpected event payload are not logged or accepted',async()=>{
 for(const response of [new Response('synthetic-private-response',{status:403}),Response.json({kind:'not-events',accessRole:'owner'}),
  Response.json({kind:'calendar#events',accessRole:'owner',items:[{summary:'synthetic-private-event'}]})])await assert.rejects(
  checkCalendarProvider({target,getAccessToken,fetchImpl:async()=>response}),{code:'CALENDAR_PREFLIGHT_PROVIDER',message:'CALENDAR_PREFLIGHT_PROVIDER'});
});

test('the secondary-destination manual unit has no database or worker activation',async()=>{
 const unit=await readFile(new URL('./systemd/nextos-calendar-provider-check.service',import.meta.url),'utf8');
 assert.match(unit,/ calendar --provider-check$/m);
 assert.match(unit,/^User=nextos-calendar$/m);
 assert.match(unit,/^LoadCredential=google-credentials:.*calendar-google-credentials\.json$/m);
 assert.match(unit,/^LoadCredential=calendar-target:.*calendar-target\.json$/m);
 assert.doesNotMatch(unit,/db-uri|--run|\[Install\]|SupplementaryGroups|^WantedBy=/m);
});
