// Disposable SQL and HTTP emulator. No Google network or actual user data.
import assert from 'node:assert/strict';
import {createCycleDriveWorker} from './native-cycle-drive-worker.mjs';
import {folderMime} from './native-drive-transport.mjs';
function fakeDrive(){
 const files=new Map(),perms=new Map();
 const root={id:'qa-drive-root',name:'QA root',mimeType:folderMime,trashed:false,parents:[],appProperties:{nextos_company_id:'DRIVE-QA'}};
 files.set(root.id,root);perms.set(root.id,[]);
 let serial=0,postCount=0,duplicateCount=0,failAfterCreate=true;
 const fetchImpl=async(url,options)=>{
  const u=new URL(url),path=u.pathname.replace('/drive/v3','');
  assert.equal(u.origin,'https://www.googleapis.com');
  assert.equal(options.headers.Authorization,'Bearer fixture-token');
  const reply=(data,status=200)=>Response.json(data,{status});
  if(options.method==='GET'&&path==='/files/generateIds')return reply({ids:['folder-'+(++serial)]});
  if(options.method==='GET'&&path==='/files'){
   const q=u.searchParams.get('q'),parent=q.match(/^'([^']+)' in parents/)?.[1],name=q.match(/name = '([^']+)'/)?.[1],role=q.match(/key='nextos_folder_role' and value='([^']+)'/)?.[1];
   return reply({files:[...files.values()].filter(f=>f.parents.includes(parent)&&(!name||f.name===name||f.appProperties?.nextos_folder_role===role))});
  }
  const match=path.match(/^\/files\/([^/]+)(\/permissions)?$/);
  if(options.method==='GET'&&match){
   if(!files.has(match[1]))return reply({},404);
   return reply(match[2]?{permissions:perms.get(match[1])??[]}:files.get(match[1]));
  }
  if(options.method==='POST'&&path==='/files'){
   const body=JSON.parse(options.body);postCount++;
   if(files.has(body.id)){duplicateCount++;return reply({},409);}
   assert.ok(files.has(body.parents[0]));
   const file={...body,trashed:false};
   files.set(file.id,file);perms.set(file.id,[]);
   // Provider creates successfully but connection breaks before acknowledgement.
   if(failAfterCreate){failAfterCreate=false;throw Error('synthetic lost response');}
   return reply(file);
  }
  if(options.method==='POST'&&match?.[2]){
   assert.ok(files.has(match[1]));
   const value={...JSON.parse(options.body),id:'perm-'+(++serial)};
   assert.ok(value.type==='user'&&value.role==='writer'||value.type==='anyone'&&value.role==='reader'&&value.allowFileDiscovery===false);
   perms.get(match[1]).push(value);return reply(value);
  }
  throw Error('Unexpected synthetic Drive operation');
 };
 return {files,perms,fetchImpl,counts:()=>({postCount,duplicateCount})};
}
export async function exerciseCycleDrive({query:q,withConnection}){
 const company='DRIVE-QA',client='drive-client',cycle='drive-cycle',day='2026-11-03',month='2026-11';
 let clock=new Date(day+'T13:05:00Z'),tokenCalls=0;
 const now=()=>clock,drive=fakeDrive();
 await q('INSERT INTO nextos_native.operational_company(company_id,payload,read_ready) VALUES($1,$2::jsonb,true)',[company,JSON.stringify({id:company,status:'ativa',arquivado:false,plano:'business',drive_root_folder_id:'qa-drive-root'})]);
 await q('INSERT INTO nextos_native.daily_maintenance_gate(company_id,enabled,evidence_ready) VALUES($1,true,true)',[company]);
 await q('INSERT INTO nextos_native.daily_maintenance_job(company_id,business_date) VALUES($1,$2)',[company,day]);
 await q("INSERT INTO nextos_native.cycle_drive_gate(company_id,root_folder_id,credential_ref,public_links_reviewed) VALUES($1,'qa-drive-root','qa-ref',true)",[company]);
 await q('INSERT INTO nextos_native.client(company_id,client_id,payload) VALUES($1,$2,$3::jsonb)',[company,client,JSON.stringify({id:client,empresa_id:company,nome:'Cliente QA',tipo_pessoa:'pf',status:'ativo',arquivado:false,observacoes:'preserve'})]);
 const insert=async(resource,id,payload)=>q('INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,$2,$3,$4::jsonb)',[company,resource,id,JSON.stringify({id,empresa_id:company,arquivado:false,...payload})]);
 await insert('Catalogo','drive-product',{nome_produto:'Produção QA',qtd_videos:2});
 await insert('Contrato','drive-contract',{cliente_id:client,status_contrato:'ativo',tipo_valor:'mensal',data_inicio:'2026-11-01',data_fim:'2027-02-28'});
 await insert('CicloMensal',cycle,{cliente_id:client,contrato_id:'drive-contract',produto_id:'drive-product',status_do_ciclo:'planejamento',mes_referencia:month,periodo_inicio:'2026-11-01',periodo_fim:'2026-11-30',prazo_do_mes:'2026-11-30'});
 await insert('PecaConteudo','recording-1',{ciclo_mensal_id:cycle,tipo_de_peca:'reels',ordem_da_peca:1,status_da_peca:'producao'});
 await q('INSERT INTO nextos_native.cycle_drive_outbox(company_id,cycle_id,client_id,month_ref,business_date,next_attempt_at) VALUES($1,$2,$3,$4,$5,$6)',[company,cycle,client,month,day,clock.toISOString()]);
 await q("INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES('drive-staff','drive-staff@example.invalid',$1,true)",['scrypt.v1.'+'a'.repeat(32)+'.'+'b'.repeat(64)]);
 await q("INSERT INTO nextos_auth.membership VALUES ('drive-staff',$1,'operations',true)",[company]);
 const profile={id:'drive-profile',empresa_id:company,user_id:'drive-staff',email_normalizado:'drive-staff@example.invalid',status:'ativo',arquivado:false,papel:'producao',modulos_habilitados:['ciclos']};
 await q("INSERT INTO nextos_native.operational_profile VALUES($1,'drive-staff',$2,$3::jsonb)",[company,profile.id,JSON.stringify(profile)]);
 const worker=createCycleDriveWorker({withConnection,now,fetchImpl:drive.fetchImpl,getAccessToken:async({companyId,credentialRef})=>{
  tokenCalls++;assert.equal(companyId,company);assert.equal(credentialRef,'qa-ref');
  return {companyId,credentialRef,accessToken:'fixture-token'};
 }});
 assert.equal((await worker.runOne()).status,'idle');assert.equal(tokenCalls,0);
 await q('UPDATE nextos_native.cycle_drive_gate SET enabled=true WHERE company_id=$1',[company]);
 const first=await worker.runOne();assert.deepEqual(first,{status:'retry_scheduled',code:'DRIVE_PROVIDER_UNAVAILABLE'});
 assert.equal(drive.files.size,2);assert.equal(drive.counts().postCount,1);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_native.drive_folder_reservation WHERE company_id=$1',[company])).rows[0].n,1);
 assert.equal((await q('SELECT payload FROM nextos_native.client WHERE company_id=$1 AND client_id=$2',[company,client])).rows[0].payload.driveFolderId,undefined);
 assert.equal((await worker.runOne()).status,'idle');
 clock=new Date(clock.getTime()+300000);
 assert.deepEqual(await worker.runOne(),{status:'delivered'});
 assert.equal(drive.counts().duplicateCount,0);assert.equal(drive.counts().postCount,12);assert.equal(drive.files.size,13);
 const saved=(await q('SELECT payload,revision::int FROM nextos_native.client WHERE company_id=$1 AND client_id=$2',[company,client])).rows[0];
 assert.equal(saved.revision,2);assert.equal(saved.payload.observacoes,'preserve');assert.equal(saved.payload.driveStructureStatus,'ready');
 const cy=(await q("SELECT payload,revision::int FROM nextos_native.operational_record WHERE company_id=$1 AND record_id=$2 AND resource='CicloMensal'",[company,cycle])).rows[0];
 assert.equal(cy.revision,2);assert.equal(cy.payload.driveEntregaveisVideoFolderId,cy.payload.driveEntregaveisFolderId);
 assert.equal(cy.payload.driveEntregaveisFlyerFolderId,cy.payload.driveEntregaveisFolderId);
 const publicFolders=[cy.payload.driveRoteirosFolderId,cy.payload.driveProjetosFolderId,cy.payload.driveEntregaveisFolderId];
 for(const f of drive.files.values()){
  const perms=drive.perms.get(f.id)||[];
  assert.equal(perms.some(p=>p.type==='anyone'),publicFolders.includes(f.id));
  if(perms.some(p=>p.type==='anyone'))assert.ok(perms.some(p=>p.type==='anyone'&&p.role==='reader'&&p.allowFileDiscovery===false));
 }
 assert.equal([...drive.files.values()].filter(f=>f.appProperties?.nextos_folder_role?.startsWith('cycle_recording:')).length,2);
 assert.equal([...drive.files.values()].find(f=>f.appProperties?.nextos_folder_role==='cycle_recording:1').appProperties.nextos_piece_id,'recording-1');
 const receipt=(await q('SELECT recording_count,client_revision::int,cycle_revision::int FROM nextos_native.drive_delivery_receipt WHERE company_id=$1 AND cycle_id=$2',[company,cycle])).rows[0];
 assert.deepEqual(receipt,{recording_count:2,client_revision:2,cycle_revision:2});
 assert.equal((await worker.runOne()).status,'idle');assert.equal(drive.counts().postCount,12);
 // A queued job for the wrong client must not contact Google.
 await insert('CicloMensal','drive-mismatch',{cliente_id:'another-client',contrato_id:'drive-contract',mes_referencia:month,periodo_inicio:'2026-11-01',periodo_fim:'2026-11-30',status_do_ciclo:'planejamento'});
 await q('INSERT INTO nextos_native.cycle_drive_outbox(company_id,cycle_id,client_id,month_ref,business_date,next_attempt_at) VALUES($1,$2,$3,$4,$5,$6)',[company,'drive-mismatch',client,month,day,clock.toISOString()]);
 assert.deepEqual(await worker.runOne(),{status:'blocked',code:'DRIVE_REVIEW_REQUIRED'});
 assert.equal(tokenCalls,2);
 // A second valid cycle with a legacy public production folder is held for review.
 // The old folders are preserved; no ACL deletion or public write operation exists.
 const anotherDay='2026-12-03';
 await q('INSERT INTO nextos_native.daily_maintenance_job(company_id,business_date) VALUES($1,$2)',[company,anotherDay]);
 await insert('CicloMensal','drive-next',{cliente_id:client,contrato_id:'drive-contract',mes_referencia:'2026-12',periodo_inicio:'2026-12-01',periodo_fim:'2026-12-31',status_do_ciclo:'planejamento'});
 await q('INSERT INTO nextos_native.cycle_drive_outbox(company_id,cycle_id,client_id,month_ref,business_date,next_attempt_at) VALUES($1,$2,$3,$4,$5,$6)',[company,'drive-next',client,'2026-12',anotherDay,clock.toISOString()]);
 // A foreign public grant on the approved client root invalidates the next job.
 drive.perms.get(saved.payload.driveFolderId).push({id:'unexpected-public',type:'anyone',role:'reader',allowFileDiscovery:false});
 const before=drive.counts().postCount;
 assert.deepEqual(await worker.runOne(),{status:'blocked',code:'DRIVE_REVIEW_REQUIRED'});
 assert.equal(drive.counts().postCount,before);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_native.drive_delivery_receipt WHERE company_id=$1',[company])).rows[0].n,1);
}
