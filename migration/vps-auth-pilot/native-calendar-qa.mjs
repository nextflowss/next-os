import assert from 'node:assert/strict';
import {createCalendarWorker} from './native-calendar-worker.mjs';
export async function exerciseCalendarQueue({query:q,withConnection}){
 const company='CAL-QA',agenda='cal-event',calendar='fixture-calendar@group.calendar.google.com';
 let clock=new Date('2026-12-14T13:05:00Z'),posts=0,patches=0,deletes=0,tokenCalls=0,serial=0,failCreate=true;
 const events=new Map();
 const base='https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(calendar)+'/events';
 const fetchImpl=async(url,init)=>{
  const u=new URL(url);assert.ok(url.startsWith(base+'?')||url.startsWith(base+'/'));
  assert.equal(init.headers.Authorization,'Bearer fixture-calendar-token');
  const suffix=u.pathname.split('/events')[1],rid=suffix?decodeURIComponent(suffix.slice(1)):'';
  const reply=(value,status=200)=>Response.json(value,{status});
  if(init.method==='GET'&&!rid)return reply({kind:'calendar#events',accessRole:'owner',items:[...events.values()].filter(e=>e.status!=='cancelled'&&'nextos_agenda_id='+e.extendedProperties.private.nextos_agenda_id===u.searchParams.get('privateExtendedProperty'))});
  if(init.method==='GET')return events.has(rid)?reply(events.get(rid)):reply({},404);
  assert.equal(u.searchParams.get('sendUpdates'),'none');
  if(init.method==='POST'){
   posts++;const body=JSON.parse(init.body);assert.match(body.id,/^[0-9a-v]{5,1024}$/);assert.equal(body.attendees,undefined);
   if(events.has(body.id))return reply({},409);
   const saved={...body,etag:'"'+(++serial)+'"',status:'confirmed'};events.set(saved.id,saved);
   if(failCreate){failCreate=false;throw Error('lost response');}return reply(saved);
  }
  const current=events.get(rid);
  assert.ok(current);assert.equal(init.headers['If-Match'],current.etag);
  if(init.method==='PATCH'){
   patches++;const saved={...current,...JSON.parse(init.body),etag:'"'+(++serial)+'"'};events.set(rid,saved);return reply(saved);
  }
  if(init.method==='DELETE'){
   deletes++;events.set(rid,{...current,status:'cancelled',etag:'"'+(++serial)+'"'});return new Response(null,{status:204});
  }
  throw Error('Unexpected synthetic Calendar call');
 };
 const worker=createCalendarWorker({withConnection,fetchImpl,now:()=>clock,getAccessToken:async({companyId,credentialRef})=>{
  tokenCalls++;assert.equal(companyId,company);assert.equal(credentialRef,'calendar-ref');return {companyId,credentialRef,accessToken:'fixture-calendar-token'};
 }});
 await q('INSERT INTO nextos_native.operational_company(company_id,payload,read_ready) VALUES($1,$2::jsonb,true)',[company,JSON.stringify({id:company,plano:'business',status:'ativa',arquivado:false})]);
 await q('INSERT INTO nextos_native.agenda_gate VALUES($1,true)',[company]);
 await q('INSERT INTO nextos_native.calendar_sync_gate(company_id,calendar_id,credential_ref,destination_reviewed) VALUES($1,$2,$3,true)',[company,calendar,'calendar-ref']);
 let row={id:agenda,empresa_id:company,titulo:'Agenda teste',tipo:'reuniao',data:'2026-12-20',hora_inicio:'09:00',hora_fim:'10:00',projeto_id:'fixture-project',status:'agendado',arquivado:false,observacoes:'fixture'};
 await q("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,'Agenda',$2,$3::jsonb)",[company,agenda,JSON.stringify(row)]);
 await q('INSERT INTO nextos_native.calendar_sync_job(company_id,agenda_id,revision,next_attempt_at) VALUES($1,$2,1,$3)',[company,agenda,clock.toISOString()]);
 assert.equal((await worker.runOne()).status,'idle');assert.equal(tokenCalls,0);
 await q('UPDATE nextos_native.calendar_sync_gate SET enabled=true WHERE company_id=$1',[company]);
 assert.deepEqual(await worker.runOne(),{status:'retry_scheduled',code:'CALENDAR_PROVIDER_UNAVAILABLE'});
 const binding=(await q('SELECT provider_id,status FROM nextos_native.calendar_sync_job WHERE company_id=$1',[company])).rows[0];
 assert.ok(binding.provider_id);assert.equal(posts,1);assert.equal(events.size,1);
 assert.equal((await worker.runOne()).status,'idle');
 clock=new Date(clock.getTime()+300000);
 assert.equal((await worker.runOne()).status,'delivered');assert.equal(posts,1);assert.equal(patches,1);
 const mutate=async(patch,rev)=>{
  row={...row,...patch};
  await q("UPDATE nextos_native.operational_record SET payload=$3::jsonb,revision=$4 WHERE company_id=$1 AND record_id=$2 AND resource='Agenda'",[company,agenda,JSON.stringify(row),rev]);
  await q("UPDATE nextos_native.calendar_sync_job SET revision=$3,status='pending',attempts=0,next_attempt_at=$4,failure_code=NULL WHERE company_id=$1 AND agenda_id=$2",[company,agenda,rev,clock.toISOString()]);
 };
 await mutate({hora_inicio:'11:00',hora_fim:'12:00'},2);
 assert.equal((await worker.runOne()).status,'delivered');assert.equal(posts,1);assert.equal(events.get(binding.provider_id).start.dateTime,'2026-12-20T11:00:00');
 await mutate({arquivado:true},3);
 assert.equal((await worker.runOne()).status,'delivered');assert.equal(deletes,1);assert.equal(events.get(binding.provider_id).status,'cancelled');
 assert.equal((await q('SELECT provider_id FROM nextos_native.calendar_sync_job WHERE company_id=$1',[company])).rows[0].provider_id,null);
 await mutate({arquivado:false},4);
 assert.equal((await worker.runOne()).status,'delivered');assert.equal(posts,2);assert.equal(events.size,2);
 const active=[...events.values()].find(e=>e.status==='confirmed');assert.ok(active.id!==binding.provider_id);
 assert.equal((await q('SELECT last_confirmed_revision::int AS rev FROM nextos_native.calendar_sync_job WHERE company_id=$1',[company])).rows[0].rev,4);
 // An externally added participant makes changes a manual review case.
 active.attendees=[{email:'fixture@example.invalid'}];await mutate({titulo:'Reagendar'},5);
 assert.deepEqual(await worker.runOne(),{status:'blocked',code:'CALENDAR_REVIEW_REQUIRED'});
 assert.equal(deletes,1);assert.equal(posts,2);assert.equal(patches,2);
}
