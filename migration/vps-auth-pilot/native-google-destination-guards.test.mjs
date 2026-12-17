import assert from 'node:assert/strict';
import test from 'node:test';
import {createCalendarWorker} from './native-calendar-worker.mjs';
import {createCycleDriveWorker} from './native-cycle-drive-worker.mjs';
import {folderMime} from './native-drive-transport.mjs';

const success={rowCount:1,rows:[]};
const result=(...rows)=>({rowCount:rows.length,rows});
const instant=new Date('2026-11-03T13:05:00Z');

function calendar({calendarId='fixture-calendar@group.calendar.google.com',kind='calendar#events',role='owner'}={}){
 const companyId='tenant-a',credentialRef='calendar-ref',agendaId='agenda-a';
 const payload={id:agendaId,empresa_id:companyId,titulo:'Sintético',tipo:'reuniao',status:'agendado',
  data:'2026-11-03',hora_inicio:'09:00',hora_fim:'10:00',projeto_id:'project-a'};
 const state={calls:[],tokens:0,blocked:0,delivered:0};
 let event;
 const q=async(sql,args)=>{
  if(sql.includes('pg_try_advisory_lock'))return result({held:true});
  if(sql.includes('pg_advisory_unlock')||sql.includes('attempts>=5')||sql.includes('attempts=attempts+1'))return success;
  if(sql.includes('SELECT j.company_id'))return result({company_id:companyId,agenda_id:agendaId,
   revision:'1',attempts:0,provider_id:null,provider_calendar_id:null,last_confirmed_revision:null});
  if(sql.includes('SELECT g.calendar_id'))return result({calendar_id:calendarId,credential_ref:credentialRef,payload,revision:'1'});
  if(sql.includes('SET provider_id=$4'))return success;
  if(sql.includes("SET status='delivered'")){state.delivered++;return success;}
  if(sql.includes('SET status=$4,failure_code=$5')){if(args[3]==='blocked')state.blocked++;return success;}
  throw Error('unexpected synthetic calendar query');
 };
 const worker=createCalendarWorker({withConnection:fn=>fn({query:q}),now:()=>instant,
  getAccessToken:async a=>{assert.deepEqual(a,{companyId,credentialRef});state.tokens++;return {...a,accessToken:'fixture'};},
  fetchImpl:async (raw,{method,body})=>{
   const url=new URL(raw);state.calls.push(method);
   assert.equal(url.origin,'https://www.googleapis.com');
   if(method==='GET'&&url.pathname.endsWith('/events'))return Response.json({kind,accessRole:role,items:event?[event]:[]});
   if(method==='GET'&&event)return Response.json(event);
   if(method==='POST'){assert.equal(url.searchParams.get('sendUpdates'),'none');event={...JSON.parse(body),etag:'"fixture"',status:'confirmed'};return Response.json(event);}
   throw Error('unexpected synthetic calendar request');
  }
 });
 return {worker,state};
}

test('Calendar blocks a primary alias or account e-mail before first token refresh',async()=>{
 for(const calendarId of ['primary','person@example.invalid','not-a-calendar']){
  const {worker,state}=calendar({calendarId});
  assert.deepEqual(await worker.runOne(),{status:'blocked',code:'CALENDAR_REVIEW_REQUIRED'});
  assert.deepEqual(state,{calls:[],tokens:0,blocked:1,delivered:0});
 }
});

test('Calendar permits an owned secondary and rejects lost or unproven ownership before provider mutation',async()=>{
 for(const cfg of [{role:'writer'},{role:null},{kind:'other-collection'}]){
  const {worker,state}=calendar(cfg);
  assert.deepEqual(await worker.runOne(),{status:'blocked',code:'CALENDAR_REVIEW_REQUIRED'});
  assert.deepEqual(state,{calls:['GET'],tokens:1,blocked:1,delivered:0});
 }
 const {worker,state}=calendar();
 assert.deepEqual(await worker.runOne(),{status:'delivered'});
 assert.deepEqual(state,{calls:['GET','POST','GET','GET'],tokens:1,blocked:0,delivered:1});
});

function drive(marker){
 const company='tenant-a',client='client-a',cycle='cycle-a',root='folder-a',credential='drive-ref';
 const state={calls:[],blocked:0};
 const q=async(sql,args)=>{
  if(sql.includes('pg_try_advisory_lock'))return result({held:true});
  if(sql.includes('pg_advisory_unlock')||sql.includes('attempts>=5')||sql.includes('attempts=attempts+1'))return success;
  if(sql.includes('SELECT j.company_id'))return result({company_id:company,client_id:client,cycle_id:cycle,
   month_ref:'2026-11',business_date:'2026-11-03',attempts:0});
  if(sql.includes('SELECT g.root_folder_id'))return result({root_folder_id:root,credential_ref:credential,
   payload:{drive_root_folder_id:root},public_links_reviewed:true});
  if(sql.includes('FROM nextos_native.client'))return result({revision:'1',payload:{id:client,empresa_id:company,nome:'Sintético',status:'ativo',arquivado:false}});
  if(sql.includes("resource='CicloMensal'"))return result({revision:'1',payload:{id:cycle,empresa_id:company,
   cliente_id:client,contrato_id:'contract-a',mes_referencia:'2026-11',periodo_inicio:'2026-11-01',periodo_fim:'2026-11-30',
   status_do_ciclo:'planejamento',arquivado:false}});
  if(sql.includes("resource='Contrato'"))return result({payload:{cliente_id:client,tipo_valor:'mensal',
   status_contrato:'ativo',data_inicio:'2026-11-01',data_fim:'2026-11-30',arquivado:false}});
  if(sql.includes("resource='PecaConteudo'")||sql.includes("resource='RoteiroGeracao'")||sql.includes('FROM nextos_native.operational_profile'))return result();
  if(sql.includes('SET status=$3,failure_code=$4')){if(args[2]==='blocked')state.blocked++;return success;}
  throw Error('unexpected synthetic drive query');
 };
 const worker=createCycleDriveWorker({withConnection:fn=>fn({query:q}),now:()=>instant,
  getAccessToken:async arg=>{assert.deepEqual(arg,{companyId:company,credentialRef:credential});return {...arg,accessToken:'fixture'};},
  fetchImpl:async(raw,{method})=>{
   const url=new URL(raw);state.calls.push([method,url.pathname]);assert.equal(url.origin,'https://www.googleapis.com');
   if(method==='GET'&&url.pathname==='/drive/v3/files/'+root)return Response.json({id:root,
    mimeType:folderMime,trashed:false,appProperties:marker?{nextos_company_id:marker}:{}});
   // The valid root reaches the original ACL barrier, which still rejects a public root.
   if(method==='GET'&&url.pathname==='/drive/v3/files/'+root+'/permissions')return Response.json({permissions:[{type:'anyone',role:'reader'}]});
   throw Error('unexpected synthetic drive request');
  }
 });
 return {worker,state};
}

test('Drive stops at the first read for missing/foreign company markers; original ACL barrier remains',async()=>{
 for(const marker of [null,'tenant-b','tenant-a']){
  const {worker,state}=drive(marker);
  assert.deepEqual(await worker.runOne(),{status:'blocked',code:'DRIVE_REVIEW_REQUIRED'});
  assert.equal(state.blocked,1);
  assert.deepEqual(state.calls,marker==='tenant-a'?
   [['GET','/drive/v3/files/folder-a'],['GET','/drive/v3/files/folder-a/permissions']]:
   [['GET','/drive/v3/files/folder-a']]);
 }
});
