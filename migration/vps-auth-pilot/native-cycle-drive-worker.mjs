// One cycle-drive consumer on a dedicated PostgreSQL connection. All
// reservations are autocommitted before provider calls. No provider calls
// inside a SQL transaction. No token storage, default credentials or HTTP route.
import {createDriveTransport,folderMime,validDriveId,review} from './native-drive-transport.mjs';
import {contractPeriodForDate} from '../../base44/shared/contract-period.ts';
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
const retry=code=>Object.assign(Error(code),{code});
const snapshotChanged=()=>retry('DRIVE_SNAPSHOT_CHANGED');
const stable=v=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))):x);
const recordingTypes=new Set(['video_curto','reels','storytelling','criativo_campanha','video_institucional','stories']);
const number=v=>{const n=Number(v||0);if(!Number.isInteger(n)||n<0||n>120)throw review();return n;};
const folderUrl=id=>'https://drive.google.com/drive/folders/'+encodeURIComponent(id);
function sameFolder(folder,parent,spec){
 return folder&&validDriveId(folder.id)&&folder.trashed===false&&folder.mimeType===folderMime&&
  Array.isArray(folder.parents)&&folder.parents.length===1&&folder.parents[0]===parent&&folder.name===spec.name&&
  Object.entries(spec.appProperties).every(([k,v])=>k==='nextos_company_id'?(!folder.appProperties?.[k]||folder.appProperties[k]===v):folder.appProperties?.[k]===v);
}
async function load(db,job,lock=false){
 const {company_id:company,client_id:client,cycle_id:cycle,month_ref:month,business_date:businessDate}=job;
 const gate=(await db.query(`SELECT g.root_folder_id,g.credential_ref,g.public_links_reviewed,c.payload
 FROM nextos_native.cycle_drive_gate g JOIN nextos_native.operational_company c USING(company_id)
 JOIN nextos_native.daily_maintenance_gate m USING(company_id)
 WHERE g.company_id=$1 AND g.enabled AND g.public_links_reviewed AND c.read_ready AND m.enabled AND m.evidence_ready
 AND c.payload->>'status'='ativa' AND c.payload->'arquivado'='false'::jsonb`+(lock?' FOR SHARE OF g,c,m':''),[company])).rows;
 if(gate.length!==1||gate[0].payload.drive_root_folder_id!==gate[0].root_folder_id)throw review();
 const row=(await db.query('SELECT payload,revision::text AS revision FROM nextos_native.client WHERE company_id=$1 AND client_id=$2'+(lock?' FOR UPDATE':''),[company,client])).rows;
 const cy=(await db.query("SELECT payload,revision::text AS revision FROM nextos_native.operational_record WHERE company_id=$1 AND resource='CicloMensal' AND record_id=$2"+(lock?' FOR UPDATE':''),[company,cycle])).rows;
 if(row.length!==1||cy.length!==1)throw review();
 const cp=row[0].payload,yp=cy[0].payload;
 if(cp.id!==client||cp.empresa_id!==company||cp.arquivado===true||cp.status!=='ativo'||yp.id!==cycle||yp.empresa_id!==company||yp.cliente_id!==client||yp.mes_referencia!==month||yp.arquivado===true||yp.status_do_ciclo==='cancelado')throw review();
 const contract=(await db.query("SELECT payload FROM nextos_native.operational_record WHERE company_id=$1 AND resource='Contrato' AND record_id=$2"+(lock?' FOR SHARE':''),[company,yp.contrato_id])).rows;
 if(contract.length!==1||contract[0].payload.cliente_id!==client||contract[0].payload.status_contrato!=='ativo'||contract[0].payload.arquivado===true)throw review();
 const period=contractPeriodForDate(contract[0].payload,businessDate);
 if(!period||period.monthRef!==month||period.startDate!==yp.periodo_inicio||period.endDate!==yp.periodo_fim)throw review();
 const prod=yp.produto_id?(await db.query("SELECT payload FROM nextos_native.operational_record WHERE company_id=$1 AND resource='Catalogo' AND record_id=$2",[company,yp.produto_id])).rows:[];
 if(yp.produto_id&&(prod.length!==1||prod[0].payload.arquivado===true))throw review();
 const pieces=(await db.query("SELECT payload FROM nextos_native.operational_record WHERE company_id=$1 AND resource='PecaConteudo' AND payload->>'ciclo_mensal_id'=$2 ORDER BY record_id LIMIT 501",[company,cycle])).rows;
 const scripts=(await db.query("SELECT payload FROM nextos_native.operational_record WHERE company_id=$1 AND resource='RoteiroGeracao' AND payload->>'ciclo_mensal_id'=$2 LIMIT 501",[company,cycle])).rows;
 if(pieces.length>=500||scripts.length>=500)throw review();
 // Existing PDF permissions require a separate reviewed reconciliation.
 // Never make a referenced legacy file public as an incidental queue effect.
 if(scripts.some(r=>['drive_cliente_pdf_file_id','drive_pdf_file_id','drive_producao_pdf_file_id'].some(k=>r.payload[k])))throw review();
 const staff=(await db.query(`SELECT p.profile_id,p.payload,i.email FROM nextos_native.operational_profile p
 JOIN nextos_auth.membership m ON m.company_id=p.company_id AND m.identity_id=p.identity_id AND m.enabled
 JOIN nextos_auth.identity i ON i.id=p.identity_id AND i.enabled
 WHERE p.company_id=$1 AND p.payload->>'status'='ativo' AND p.payload->'arquivado'='false'::jsonb
 AND p.payload->>'papel' IN ('admin','producao') ORDER BY p.profile_id LIMIT 501`,[company])).rows;
 if(staff.length>=500)throw review();
 const emails=[...new Set(staff.map(r=>{
  const email=String(r.email||'').trim().toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email!==String(r.payload.email_normalizado||'').trim().toLowerCase())throw review();
  return email;
 }))].sort();
 const active=pieces.map(r=>r.payload).filter(p=>p.arquivado!==true&&p.status_da_peca!=='cancelado'&&recordingTypes.has(p.tipo_de_peca)).sort((a,b)=>number(a.ordem_da_peca)-number(b.ordem_da_peca)||a.id.localeCompare(b.id));
 const product=prod[0]?.payload;
 const planned=Array.isArray(product?.entregaveis)&&product.entregaveis.length?product.entregaveis.reduce((n,p)=>n+(recordingTypes.has(p.tipo)?number(p.quantidade):0),0):number(product?.qtd_videos)+number(product?.qtd_stories)+(product?.inclui_story_sazonal?1:0);
 const count=Math.max(active.length,planned);if(count>120)throw review();
 return {gate:gate[0],client:row[0],cycle:cy[0],contract:contract[0],product:product??null,emails,recordings:Array.from({length:count},(_,i)=>active[i]?.id||''),scriptCount:scripts.length};
}
async function ensureFolder({db,drive,job,parent,context,role,name,known='',extra={},beforeWrite}){
 const {company_id:company,client_id:client,cycle_id:cycle}=job;
 if(typeof name!=='string'||!name.trim()||name.length>250||!validDriveId(parent)||known&&!validDriveId(known))throw review();
 const spec={name,appProperties:{nextos_company_id:company,nextos_client_id:client,nextos_folder_role:role,nextos_structure_version:'8',...(context==='cycle:'+cycle?{nextos_cycle_id:cycle}:{}),...extra}};
 const key=[company,client,context,role],sql="SELECT folder_id,parent_id,specification,provider_generated FROM nextos_native.drive_folder_reservation WHERE company_id=$1 AND client_id=$2 AND context_key=$3 AND folder_role=$4";
 let reservation=(await db.query(sql,key)).rows[0];
 if(!reservation){
  let found=known?await drive.get(known):null;
  if(known&&!sameFolder(found,parent,spec))throw review();
  const matches=await drive.find(parent,spec);
  if(matches.length>1||matches.length===1&&(!sameFolder(matches[0],parent,spec)||found&&matches[0].id!==found.id))throw review();
  found=found||matches[0];
  const fid=found?.id||await drive.allocate();
  await beforeWrite();
  await db.query('INSERT INTO nextos_native.drive_folder_reservation(company_id,client_id,context_key,folder_role,folder_id,parent_id,specification,provider_generated) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8)',[...key,fid,parent,JSON.stringify(spec),!found]);
  reservation=(await db.query(sql,key)).rows[0];
 }
 if(!reservation||reservation.parent_id!==parent||stable(reservation.specification)!==stable(spec)||known&&known!==reservation.folder_id)throw review();
 let actual=await drive.get(reservation.folder_id);
 if(!actual){
  if(!reservation.provider_generated||(await drive.find(parent,spec)).some(f=>f.id!==reservation.folder_id))throw review();
  actual=await drive.create(reservation.folder_id,parent,spec);
 }
 if(!sameFolder(actual,parent,spec)||actual.id!==reservation.folder_id)throw review();
 return actual.id;
}
async function transaction(db,fn){
 await db.query('BEGIN');
 try{const result=await fn();await db.query('COMMIT');return result;}catch(e){await db.query('ROLLBACK').catch(()=>{});throw e;}
}
export function createCycleDriveWorker({withConnection,getAccessToken,fetchImpl=globalThis.fetch,now=()=>new Date()}){
 if(typeof withConnection!=='function'||typeof getAccessToken!=='function'||typeof now!=='function')throw TypeError('Dedicated connection and tenant credential resolver required');
 return {runOne:()=>withConnection(async db=>{
  const lock=(await db.query("SELECT pg_try_advisory_lock(hashtextextended('nextos-cycle-drive-worker-v1',0)) AS held")).rows[0]?.held;
  if(lock!==true)return {status:'busy'};
  try{
   const current=now().toISOString();
   // A crashed fifth attempt remains reconcilable, not silently stranded.
   await db.query("UPDATE nextos_native.cycle_drive_outbox SET status='blocked',failure_code=COALESCE(failure_code,'DRIVE_PROVIDER_UNAVAILABLE') WHERE status='pending' AND attempts>=5");
   const job=(await db.query(`SELECT j.company_id,j.cycle_id,j.client_id,j.month_ref,j.business_date::text AS business_date,j.attempts
 FROM nextos_native.cycle_drive_outbox j JOIN nextos_native.cycle_drive_gate g USING(company_id)
 WHERE j.status='pending' AND j.attempts<5 AND j.next_attempt_at<=$1::timestamptz AND g.enabled AND g.public_links_reviewed
 ORDER BY j.next_attempt_at,j.company_id,j.cycle_id LIMIT 1`,[current])).rows[0];
   if(!job)return {status:'idle'};
   const keys=[job.company_id,job.cycle_id];
   const attempted=await db.query("UPDATE nextos_native.cycle_drive_outbox SET attempts=attempts+1 WHERE company_id=$1 AND cycle_id=$2 AND status='pending' AND attempts=$3",[...keys,job.attempts]);
   if(attempted.rowCount!==1)throw snapshotChanged();
   try{
    if(!validId(job.company_id)||!validId(job.client_id)||!validId(job.cycle_id)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(job.month_ref))throw review();
    const snap=await load(db,job),fingerprint=stable(snap);
    const beforeWrite=async()=>{if(stable(await load(db,job))!==fingerprint)throw snapshotChanged();};
    let credentials;
    try{credentials=await getAccessToken({companyId:job.company_id,credentialRef:snap.gate.credential_ref});}catch{throw retry('DRIVE_CREDENTIAL_UNAVAILABLE');}
    if(!credentials||credentials.companyId!==job.company_id||credentials.credentialRef!==snap.gate.credential_ref||typeof credentials.accessToken!=='string'||!credentials.accessToken)throw retry('DRIVE_CREDENTIAL_UNAVAILABLE');
    const drive=createDriveTransport({accessToken:credentials.accessToken,fetchImpl,beforeWrite});
    const companyRoot=snap.gate.root_folder_id,root=await drive.get(companyRoot);
    if(!root||root.trashed!==false||root.mimeType!==folderMime||root.appProperties?.nextos_company_id&&root.appProperties.nextos_company_id!==job.company_id)throw review();
    await drive.privateFolder(companyRoot);
    const cp=snap.client.payload,cy=snap.cycle.payload,ctx='cycle:'+job.cycle_id,year=job.month_ref.slice(0,4);
    const folder=(parent,context,role,name,known,extra)=>ensureFolder({db,drive,job,parent,context,role,name,known,extra,beforeWrite});
    const clientRoot=await folder(companyRoot,'client','client_root',String(cp.nome_fantasia||cp.razao_social||cp.nome||'').trim(),cp.driveFolderId);
    await drive.privateFolder(clientRoot);await drive.ensureTeam(clientRoot,snap.emails);
    const assets=await folder(clientRoot,'client','client_assets','01_ATIVOS_FIXOS',cp.driveAtivosFixosFolderId);
    await drive.privateFolder(assets);
    const yearId=await folder(clientRoot,'year-'+year,'year:'+year,year,cy.driveYearFolderId);
    await drive.privateFolder(yearId);await drive.ensureTeam(yearId,snap.emails);
    const month=await folder(yearId,ctx,'month:'+job.month_ref,job.month_ref,cy.driveFolderId);
    await drive.privateFolder(month);await drive.ensureTeam(month,snap.emails);
    const scripts=await folder(month,ctx,'cycle_scripts','01_ROTEIROS',cy.driveRoteirosFolderId);
    const internal=await folder(month,ctx,'cycle_internal_production','02_ROTEIROS_PRODUCAO');
    const selected=await folder(month,ctx,'cycle_projects','03_SELECIONADOS',cy.driveProjetosFolderId);
    const deliveries=await folder(month,ctx,'cycle_deliverables','04_ENTREGAVEIS',cy.driveEntregaveisFolderId);
    await drive.privateFolder(internal);await drive.ensureTeam(internal,snap.emails);
    for(const target of [scripts,selected,deliveries]){
     await drive.ensureTeam(target,snap.emails);await drive.publicReader(target);
    }
    await folder(selected,ctx,'cycle_selection_images','Imagens');
    await folder(deliveries,ctx,'cycle_deliverable_images','Imagens');
    for(let i=0;i<snap.recordings.length;i++){
     const index=i+1,piece=snap.recordings[i];
     await folder(selected,ctx,'cycle_recording:'+index,'Gravação '+index,'',{nextos_recording_index:String(index),...(piece?{nextos_piece_id:piece}:{})});
    }
    // Repeat private and public verification before acknowledging. No write on
    // the internal folder other than team permissions.
    await drive.privateFolder(internal);
    for(const target of [scripts,selected,deliveries])await drive.publicReader(target);
    await transaction(db,async()=>{
     await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[job.company_id]);
     if(stable(await load(db,job,true))!==fingerprint)throw snapshotChanged();
     const timestamp=now().toISOString(),common={driveStructureVersion:8,driveStructureStatus:'ready',driveStructureSyncedAt:timestamp};
     const clientPatch={...common,driveFolderId:clientRoot,driveFolderUrl:folderUrl(clientRoot),driveAtivosFixosFolderId:assets,driveFolderCreatedAt:cp.driveFolderCreatedAt||timestamp};
     const cyclePatch={...common,driveFolderId:month,pasta_drive:folderUrl(month),driveYearFolderId:yearId,driveRoteirosFolderId:scripts,driveProjetosFolderId:selected,driveEntregaveisFolderId:deliveries,driveEntregaveisVideoFolderId:deliveries,driveEntregaveisFlyerFolderId:deliveries};
     const c=await db.query('UPDATE nextos_native.client SET payload=payload||$3::jsonb,revision=revision+1 WHERE company_id=$1 AND client_id=$2 AND revision=$4::bigint',[job.company_id,job.client_id,JSON.stringify(clientPatch),snap.client.revision]);
     const y=await db.query("UPDATE nextos_native.operational_record SET payload=payload||$3::jsonb,revision=revision+1 WHERE company_id=$1 AND record_id=$2 AND resource='CicloMensal' AND revision=$4::bigint",[...keys,JSON.stringify(cyclePatch),snap.cycle.revision]);
     const q=await db.query("UPDATE nextos_native.cycle_drive_outbox SET status='delivered',delivered_at=$3::timestamptz,failure_code=NULL WHERE company_id=$1 AND cycle_id=$2 AND status='pending' AND attempts=$4",[...keys,timestamp,job.attempts+1]);
     const audit=await db.query('INSERT INTO nextos_native.drive_delivery_receipt(company_id,cycle_id,client_revision,cycle_revision,recording_count,confirmed_at) VALUES($1,$2,$3::bigint+1,$4::bigint+1,$5,$6::timestamptz)',[...keys,snap.client.revision,snap.cycle.revision,snap.recordings.length,timestamp]);
     if(c.rowCount!==1||y.rowCount!==1||q.rowCount!==1||audit.rowCount!==1)throw snapshotChanged();
    });
    return {status:'delivered'};
   }catch(error){
    const code=['DRIVE_REVIEW_REQUIRED','DRIVE_PROVIDER_UNAVAILABLE','DRIVE_CREDENTIAL_UNAVAILABLE','DRIVE_SNAPSHOT_CHANGED'].includes(error?.code)?error.code:'DRIVE_PROVIDER_UNAVAILABLE';
    const blocked=code==='DRIVE_REVIEW_REQUIRED'||job.attempts+1>=5;
    const r=await db.query("UPDATE nextos_native.cycle_drive_outbox SET status=$3,failure_code=$4,next_attempt_at=$5::timestamptz+make_interval(secs=>$6) WHERE company_id=$1 AND cycle_id=$2 AND status='pending' AND attempts=$7",[...keys,blocked?'blocked':'pending',code,current,Math.min(300*2**job.attempts,3600),job.attempts+1]);
    if(r.rowCount!==1)throw snapshotChanged();
    return {status:blocked?'blocked':'retry_scheduled',code};
   }
  }finally{await db.query("SELECT pg_advisory_unlock(hashtextextended('nextos-cycle-drive-worker-v1',0))");}
 })};
}
