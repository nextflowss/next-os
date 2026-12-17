// Server-only Calendar delivery. No arbitrary URLs, invites or credentials in SQL.
// Uses immutable event IDs per active lifecycle; ETags protect against concurrent edits.
import {createHash} from 'node:crypto';
import {validateAgenda} from './native-agenda-command.mjs';
import {isCalendarSecondaryDestination} from './native-calendar-provider-preflight.mjs';
const root='https://www.googleapis.com/calendar/v3/calendars/';
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
const eventId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{5,1024}$/.test(v);
const issue=code=>Object.assign(Error(code),{code});
const review=()=>issue('CALENDAR_REVIEW_REQUIRED'),retry=()=>issue('CALENDAR_PROVIDER_UNAVAILABLE'),changed=()=>issue('CALENDAR_SOURCE_CHANGED');
const text=(v,max)=>String(v??'').trim().slice(0,max);
function desired(row){
 validateAgenda(row);
 const [hours,minutes]=row.hora_inicio.split(':').map(Number);
 const end=row.hora_fim||String(hours+1).padStart(2,'0')+':'+String(minutes).padStart(2,'0');
 return {summary:row.titulo,description:[text(row.observacoes,1500),'Next OS · '+row.tipo].filter(Boolean).join('\n\n'),location:text(row.local,500),
  start:{dateTime:row.data+'T'+row.hora_inicio+':00',timeZone:'America/Fortaleza'},
  end:{dateTime:row.data+'T'+end+':00',timeZone:'America/Fortaleza'},
  reminders:{useDefault:true},extendedProperties:{private:{nextos_agenda_id:row.id,nextos_empresa_id:row.empresa_id}}};
}
function owned(e,company,agenda){
 return e&&eventId(e.id)&&e.extendedProperties?.private?.nextos_agenda_id===agenda&&e.extendedProperties.private.nextos_empresa_id===company;
}
function safeEvent(e,company,agenda){
 if(!owned(e,company,agenda)||e.recurringEventId||e.recurrence?.length||e.attendees?.length||e.conferenceData||
    e.eventType&&e.eventType!=='default'||typeof e.etag!=='string'||!e.etag||e.etag.length>500||/[\r\n]/.test(e.etag))throw review();
 return e;
}
function transport({calendar,accessToken,fetchImpl,beforeWrite}){
 if(!isCalendarSecondaryDestination(calendar)||typeof accessToken!=='string'||!accessToken||accessToken.length>10000||/[\r\n]/.test(accessToken))throw review();
 const base=root+encodeURIComponent(calendar)+'/events';
 async function request(method,suffix='',params={},body,etag,accepted=[]){
  if(method!=='GET')await beforeWrite();
  let r;
  try{r=await fetchImpl(base+suffix+'?'+new URLSearchParams(params),{method,redirect:'error',signal:AbortSignal.timeout(12000),headers:{Authorization:'Bearer '+accessToken,...(body?{'Content-Type':'application/json'}:{}),...(etag?{'If-Match':etag}:{})},...(body?{body:JSON.stringify(body)}:{})});}catch{throw retry();}
  if(accepted.includes(r.status))return {httpStatus:r.status};
  if(!r.ok){if([400,401,403,404,410,412].includes(r.status))throw review();throw retry();}
  if(r.status===204)return {};
  try{const raw=await r.text();if(raw.length>2000000)throw retry();return JSON.parse(raw);}catch{throw retry();}
 }
 async function find(agenda){
  // Search by agenda ID alone to detect a foreign/missing company tag.
  const all=[],seen=new Set();let page;
  for(let i=0;i<10;i++){
   const r=await request('GET','',{privateExtendedProperty:'nextos_agenda_id='+agenda,showDeleted:'false',maxResults:'100',...(page?{pageToken:page}:{})});
   // The review flag does not prove the provider still grants owner access.
   if(r?.kind!=='calendar#events'||r.accessRole!=='owner')throw review();
   if(!Array.isArray(r.items))throw retry();
   all.push(...r.items.filter(e=>e.status!=='cancelled'));
   if(all.length>1)throw review();
   if(!r.nextPageToken)return all;
   if(typeof r.nextPageToken!=='string'||seen.has(r.nextPageToken))throw review();page=r.nextPageToken;seen.add(page);
  }
  throw review();
 }
 const path=e=>{if(!eventId(e))throw review();return '/'+encodeURIComponent(e);};
 const get=async e=>{const r=await request('GET',path(e),{},undefined,undefined,[404,410]);return r.httpStatus?null:r;};
 return {find,get,create:body=>request('POST','',{sendUpdates:'none'},body,undefined,[409]),
  update:(e,body)=>request('PATCH',path(e.id),{sendUpdates:'none'},body,e.etag),
  remove:e=>request('DELETE',path(e.id),{sendUpdates:'none'},undefined,e.etag,[404,410])};
}
export function createCalendarWorker({withConnection,getAccessToken,fetchImpl=globalThis.fetch,now=()=>new Date()}){
 if(typeof withConnection!=='function'||typeof getAccessToken!=='function'||typeof fetchImpl!=='function')throw TypeError('Calendar runtime configuration required');
 return {runOne:()=>withConnection(async db=>{
  const lock=(await db.query("SELECT pg_try_advisory_lock(hashtextextended('nextos-calendar-worker-v1',0)) AS held")).rows[0]?.held;
  if(lock!==true)return {status:'busy'};
  try{
   await db.query("UPDATE nextos_native.calendar_sync_job SET status='blocked',failure_code=COALESCE(failure_code,'CALENDAR_PROVIDER_UNAVAILABLE') WHERE status='pending' AND attempts>=5");
   const at=now().toISOString();
   const job=(await db.query(`SELECT j.company_id,j.agenda_id,j.revision::text,j.attempts,j.provider_id,j.provider_calendar_id,j.last_confirmed_revision::text
    FROM nextos_native.calendar_sync_job j JOIN nextos_native.calendar_sync_gate g USING(company_id)
    WHERE j.status='pending' AND j.attempts<5 AND j.next_attempt_at<=$1::timestamptz AND g.enabled AND g.destination_reviewed
    ORDER BY j.next_attempt_at,j.company_id,j.agenda_id LIMIT 1`,[at])).rows[0];
   if(!job)return {status:'idle'};
   const keys=[job.company_id,job.agenda_id,job.revision];
   const a=await db.query("UPDATE nextos_native.calendar_sync_job SET attempts=attempts+1 WHERE company_id=$1 AND agenda_id=$2 AND revision=$3::bigint AND attempts=$4 AND status='pending'",[...keys,job.attempts]);
   if(a.rowCount!==1)return {status:'superseded'};
   async function load(){
    const rows=(await db.query(`SELECT g.calendar_id,g.credential_ref,r.payload,r.revision::text
     FROM nextos_native.calendar_sync_gate g JOIN nextos_native.agenda_gate a USING(company_id)
     JOIN nextos_native.calendar_company_source c USING(company_id)
     JOIN nextos_native.calendar_agenda_source r USING(company_id)
     JOIN nextos_native.calendar_sync_job j ON j.company_id=r.company_id AND j.agenda_id=r.record_id
     WHERE g.company_id=$1 AND r.record_id=$2 AND r.resource='Agenda' AND r.revision=$3::bigint AND j.revision=r.revision
     AND j.status='pending' AND g.enabled AND g.destination_reviewed AND a.write_ready AND c.read_ready
     AND c.active`,keys)).rows;
    if(rows.length!==1)throw changed();
    const s=rows[0];
    if(s.payload.id!==job.agenda_id||s.payload.empresa_id!==job.company_id||!id(job.agenda_id)||!id(job.company_id))throw review();
    return s;
   }
   try{
    const snap=await load(),fingerprint=JSON.stringify(snap);
    if(!isCalendarSecondaryDestination(snap.calendar_id)||
     (job.provider_calendar_id&&job.provider_calendar_id!==snap.calendar_id))throw review();
    const beforeWrite=async()=>{if(JSON.stringify(await load())!==fingerprint)throw changed();};
    let credentials;
    try{credentials=await getAccessToken({companyId:job.company_id,credentialRef:snap.credential_ref});}catch{throw issue('CALENDAR_CREDENTIAL_UNAVAILABLE');}
    if(credentials?.companyId!==job.company_id||credentials?.credentialRef!==snap.credential_ref)throw issue('CALENDAR_CREDENTIAL_UNAVAILABLE');
    const cal=transport({calendar:snap.calendar_id,accessToken:credentials.accessToken,fetchImpl,beforeWrite});
    const candidates=await cal.find(job.agenda_id);
    let existing=candidates[0]??null;
    if(existing)safeEvent(existing,job.company_id,job.agenda_id);
    if(job.provider_id){
     const known=await cal.get(job.provider_id);
     if(known&&known.status!=='cancelled'){
      safeEvent(known,job.company_id,job.agenda_id);
      if(existing&&existing.id!==known.id)throw review();
      existing=known;
     }else if(existing&&existing.id!==job.provider_id)throw review();
    }
    const cancelled=snap.payload.arquivado===true||snap.payload.status==='cancelado';
    // Persist the provider binding before a create. After a confirmed cancel,
    // provider_id is cleared; restoration gets a fresh deterministic ID.
    let providerId=existing?.id||job.provider_id||null;
    if(cancelled){
     if(existing){await cal.remove(existing);const checked=await cal.get(existing.id);if(checked&&checked.status!=='cancelled')throw retry();}
     if((await cal.find(job.agenda_id)).length)throw retry();
     providerId=null;
    }else{
     const event=desired(snap.payload);
     if(!providerId)providerId='n'+createHash('sha256').update(JSON.stringify([job.company_id,job.agenda_id,job.revision])).digest('hex');
     // A missing formerly confirmed event is a manual-provider change, not
     // permission to fabricate a new event or blindly replace a tombstone.
     if(job.provider_id&&!existing&&job.last_confirmed_revision!==null)throw review();
     await beforeWrite();
     const bound=await db.query('UPDATE nextos_native.calendar_sync_job SET provider_id=$4,provider_calendar_id=$5 WHERE company_id=$1 AND agenda_id=$2 AND revision=$3::bigint AND status=\'pending\'',[...keys,providerId,snap.calendar_id]);
     if(bound.rowCount!==1)throw changed();
     if(existing){
      // Merge private properties so unrelated application metadata is kept.
      await cal.update(existing,{...event,extendedProperties:{private:{...existing.extendedProperties.private,...event.extendedProperties.private}}});
     }else await cal.create({...event,id:providerId});
     const confirmed=await cal.get(providerId);
     safeEvent(confirmed,job.company_id,job.agenda_id);
     // Google can return RFC3339 timestamps with offset instead of local strings.
     const sameTime=(actual,wanted)=>actual?.timeZone==='America/Fortaleza'&&typeof actual.dateTime==='string'&&actual.dateTime.slice(0,19)===wanted.dateTime;
     if(confirmed.status==='cancelled'||confirmed.summary!==event.summary||String(confirmed.description||'')!==event.description||String(confirmed.location||'')!==event.location||
       !sameTime(confirmed.start,event.start)||!sameTime(confirmed.end,event.end))throw review();
     const found=await cal.find(job.agenda_id);if(found.length!==1||found[0].id!==providerId)throw review();
    }
    await beforeWrite();
    const done=await db.query("UPDATE nextos_native.calendar_sync_job SET status='delivered',provider_id=$4,provider_calendar_id=$5,last_confirmed_revision=$3::bigint,failure_code=NULL WHERE company_id=$1 AND agenda_id=$2 AND revision=$3::bigint AND status='pending'",[...keys,providerId,snap.calendar_id]);
    return {status:done.rowCount===1?'delivered':'superseded'};
   }catch(e){
    const code=['CALENDAR_REVIEW_REQUIRED','CALENDAR_PROVIDER_UNAVAILABLE','CALENDAR_SOURCE_CHANGED','CALENDAR_CREDENTIAL_UNAVAILABLE'].includes(e?.code)?e.code:'CALENDAR_PROVIDER_UNAVAILABLE';
    const blocked=code==='CALENDAR_REVIEW_REQUIRED'||job.attempts+1>=5;
    const r=await db.query("UPDATE nextos_native.calendar_sync_job SET status=$4,failure_code=$5,next_attempt_at=$6::timestamptz+make_interval(secs=>$7) WHERE company_id=$1 AND agenda_id=$2 AND revision=$3::bigint AND status='pending'",[...keys,blocked?'blocked':'pending',code,at,Math.min(300*2**job.attempts,3600)]);
    return r.rowCount!==1?{status:'superseded'}:{status:blocked?'blocked':'retry_scheduled',code};
   }
  }finally{await db.query("SELECT pg_advisory_unlock(hashtextextended('nextos-calendar-worker-v1',0))");}
 })};
}
