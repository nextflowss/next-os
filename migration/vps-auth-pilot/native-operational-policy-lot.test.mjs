import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID,generateKeyPairSync,sign} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createNativeOperationalService} from './native-operational-service.mjs';
import {openNativeOperationalPolicy} from './native-operational-policy.mjs';
import {parsePrivateSettings} from './native-private-runtime.mjs';

const profiles={
 production:{profileId:'profile-production',email:'production@example.invalid',role:'operations',papel:'producao',modules:['tarefas'],token:'P'.repeat(43)},
 admin:{profileId:'profile-admin',email:'admin@example.invalid',role:'admin',papel:'admin',modules:['contratos','catalogo'],token:'A'.repeat(43)}
};
const tenant='integration-qa-org';
const settings={database:'nextos_migration_p0_20261216',port:18443,googleOnly:true};

test('signed lot stays closed without a flag and rejects mixed rollout settings',()=>{
 assert.equal(parsePrivateSettings(settings).operationalSignedPolicy,undefined);
 assert.equal(parsePrivateSettings({...settings,operationalSignedPolicy:true}).operationalSignedPolicy,true);
 const catalogScope={companyId:tenant,identityId:'admin',profileId:'profile-admin',profileDigest:'a'.repeat(64),mode:'private-unlinked-product-drafts',operation:'update_catalog_draft_metadata'};
 assert.deepEqual(parsePrivateSettings({...settings,operationalSignedPolicy:true,catalogDraftMetadataAuthorization:catalogScope}).catalogDraftMetadataAuthorization,catalogScope);
 assert.throws(()=>parsePrivateSettings({...settings,operationalSignedPolicy:true,googleOnly:false}),/CONFIG_INVALID/);
 assert.throws(()=>parsePrivateSettings({...settings,operationalSignedPolicy:true,contractNoteAuthorization:{}}),/CONFIG_INVALID/);
});

test('signed Agenda and contract policy persists across qualified targets without opening the queues',async t=>{
 const pg=new PGlite();t.after(()=>pg.close());
 let changePlanBefore;
 const db={query:async (sql,params)=>{
  // Simulate a changed authoritative workspace between two SQL stages
  // without changing production or depending on process-local timing.
  if(changePlanBefore&&sql.startsWith(changePlanBefore)){
   changePlanBefore=undefined;
   await pg.query('UPDATE nextos_native.operational_company SET payload=payload||$2::jsonb WHERE company_id=$1',[tenant,'{"plano":"start"}']);
  }
  const r=await pg.query(sql,params);return {...r,rowCount:r.affectedRows??r.rows.length};
 }};
 for(const name of ['schema','staff-projects-schema','staff-clients-schema','native-crm-schema','native-crm-lifecycle-schema','native-operational-schema','native-module-lifecycle-schema','native-project-completion-schema','native-push-schema','native-finance-schema','native-finance-batch-schema','native-automation-schema','native-daily-scheduler-schema','native-maintenance-schema','native-agenda-schema'])
  await pg.exec(await readFile(new URL('./'+name+'.sql',import.meta.url),'utf8'));
 await db.query('INSERT INTO nextos_native.operational_company(company_id,payload,read_ready,manual_task_ready) VALUES($1,$2::jsonb,true,true)',[tenant,JSON.stringify({id:tenant,nome:'QA',status:'ativa',arquivado:false,plano:'business'})]);
 for(const [id,p] of Object.entries(profiles)){
  await db.query('INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES($1,$2,$3,true)',[id,p.email,'scrypt.v1.'+'a'.repeat(32)+'.'+'b'.repeat(64)]);
  await db.query('INSERT INTO nextos_auth.membership VALUES($1,$2,$3,true)',[id,tenant,p.role]);
  const payload={id:p.profileId,empresa_id:tenant,user_id:id,email_normalizado:p.email,status:'ativo',arquivado:false,papel:p.papel,modulos_habilitados:p.modules,categorias_responsabilidade:[]};
  await db.query('INSERT INTO nextos_native.operational_profile VALUES($1,$2,$3,$4::jsonb)',[tenant,id,p.profileId,JSON.stringify(payload)]);
  await db.query("INSERT INTO nextos_auth.session(token_hash,identity_id,credential_version,expires_at) SELECT $1,id,credential_version,now()+interval '1 hour' FROM nextos_auth.identity WHERE id=$2",[createHash('sha256').update(p.token).digest('hex'),id]);
  p.digest=(await db.query("SELECT encode(sha256(convert_to(payload::text,'UTF8')),'hex') AS digest FROM nextos_native.operational_profile WHERE company_id=$1 AND identity_id=$2",[tenant,id])).rows[0].digest;
 }
 await db.query('INSERT INTO nextos_native.agenda_gate VALUES($1,false)',[tenant]);
 await db.query("INSERT INTO nextos_native.module_lifecycle_gate VALUES($1,'Contrato',false)",[tenant]);
 await db.query("INSERT INTO nextos_native.client(company_id,client_id,payload) VALUES($1,'client',$2::jsonb)",[tenant,JSON.stringify({empresa_id:tenant,id:'client',arquivado:false,nome:'Cliente QA',tipo_pessoa:'pf',status:'ativo'})]);
 const contract={empresa_id:tenant,id:'contract',cliente_id:'client',arquivado:false,nome_contrato:'Contrato QA',status_contrato:'ativo',observacoes:'inicial',valor_mensal:310,renovacao:true};
 for(const [resource,id,payload] of [['Contrato','contract',contract],['Projeto','project',{empresa_id:tenant,id:'project',cliente_id:'client',arquivado:false,titulo:'Projeto QA',status:'em_andamento'}]])
  await db.query('INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,$2,$3,$4::jsonb)',[tenant,resource,id,JSON.stringify(payload)]);
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 let now=1800000000;
 const grant=(identityId,operation)=>({companyId:tenant,identityId,profileId:profiles[identityId].profileId,profileDigest:profiles[identityId].digest,role:profiles[identityId].papel,operation});
 const policy={version:1,origin:'https://www.nextflowss.com',database:settings.database,startsAt:now,expiresAt:now+3600,
  grants:[grant('production','agenda.internal.create'),grant('admin','contract.internal_note')]};
 const payload=Buffer.from(JSON.stringify(policy));
 const signature=sign(null,Buffer.concat([Buffer.from('nextos.native-operational-policy.v1\0'),payload]),privateKey);
 const operationalPolicy=openNativeOperationalPolicy({envelope:{payload:payload.toString('base64url'),signature:signature.toString('base64url')},
  verifyKey:publicKey.export({format:'pem',type:'spki'}).toString(),origin:policy.origin,database:policy.database,now:()=>now*1000});
 await db.query("INSERT INTO nextos_read_model.client_summary(company_id,client_id,display_name,person_type,status,archived) VALUES($1,'client','Cliente QA','pf','ativo',false)",[tenant]);
 await db.query("UPDATE nextos_native.operational_record SET payload=payload||$2::jsonb WHERE record_id='project' AND company_id=$1",[tenant,JSON.stringify({responsavel_id:profiles.production.profileId})]);
 await db.query("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,'Projeto','project-two',$2::jsonb)",[tenant,JSON.stringify({empresa_id:tenant,id:'project-two',cliente_id:'client',arquivado:false,titulo:'Projeto 2',status:'em_andamento',responsavel_id:profiles.production.profileId})]);
 await db.query("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,'Contrato','contract-two',$2::jsonb)",[tenant,JSON.stringify({...contract,id:'contract-two'})]);
 await db.query("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,'Catalogo','draft',$2::jsonb)",[tenant,JSON.stringify({empresa_id:tenant,id:'draft',nome_produto:'Rascunho QA',tipo_item:'produto',status:'rascunho',arquivado:false,visivel_no_site:false,destaque_site:false,especificacao:'inicial',preco:75})]);
 const catalogDraftMetadataAuthorization={companyId:tenant,identityId:'admin',profileId:profiles.admin.profileId,profileDigest:profiles.admin.digest,mode:'private-unlinked-product-drafts',operation:'update_catalog_draft_metadata'};
 const execute=createNativeOperationalService({
  key:Buffer.alloc(32,7),record:async()=>{},
  operationalPolicy,catalogDraftMetadataAuthorization,
  withTransaction:async fn=>{await db.query('BEGIN');try{const r=await fn(db);await db.query('COMMIT');return r;}catch(e){await db.query('ROLLBACK');throw e;}}
 });
 const call=async(actor,body,code=200)=>{
  const r=await execute({token:profiles[actor].token,body:{empresaId:tenant,...body}}), result=await r.json();
  assert.equal(r.status,code,JSON.stringify(result));return result;
 };
 const adminAccess=await call('admin',{operation:'resolve_current_access'});
 assert.deepEqual(adminAccess.nativeCatalogDraftMetadataIds,['draft']);
 assert.equal(adminAccess.nativeManualAgenda,undefined);
 assert.equal((await call('production',{operation:'resolve_current_access'})).nativeCatalogDraftMetadataIds,undefined);
 const catalog=await call('admin',{operation:'update_catalog_draft_metadata',id:'draft',expectedRevision:'1',commandId:randomUUID(),data:{especificacao:'atualizado'}});
 assert.equal(catalog.revision,'2');
 const persistedCatalog=(await db.query("SELECT payload FROM nextos_native.operational_record WHERE resource='Catalogo' AND record_id='draft' AND company_id=$1",[tenant])).rows[0].payload;
 assert.equal(persistedCatalog.especificacao,'atualizado');
 assert.equal(persistedCatalog.preco,75);
 const commandId=randomUUID();
 const note={operation:'update_contract_internal_note',id:'contract',expectedRevision:'1',commandId,note:'observação interna QA'};
 const event={operation:'command',resource:'Agenda',action:'create',commandId:'agenda-local:'+commandId,data:{titulo:'Compromisso QA',tipo:'reuniao',cliente_id:'client',projeto_id:'project',responsavel_id:profiles.production.profileId,data:'2026-12-29',hora_inicio:'09:00',hora_fim:'10:00',status:'agendado'}};
 await call('production',note,503);
 await call('admin',event,403);
 assert.equal((await call('admin',note)).revision,'2');
 const agenda=await call('production',event);
 assert.equal(agenda.googleSync.status,'local_only');
 assert.equal((await call('production',event)).record.id,agenda.record.id);
 assert.equal((await call('admin',note)).idempotentReplay,true);
 for(const [statement,status] of [['INSERT INTO nextos_native.module_lifecycle_command',409],['UPDATE nextos_native.operational_record',503]]){
  changePlanBefore=statement;
  await call('admin',{...note,note:'QA denied plan drift',expectedRevision:'2',commandId:randomUUID()},status);
  assert.equal(changePlanBefore,undefined);
  const stored=(await db.query("SELECT payload,revision::text FROM nextos_native.operational_record WHERE company_id=$1 AND resource='Contrato' AND record_id='contract'",[tenant])).rows[0];
  assert.equal(stored.payload.observacoes,note.note);
  assert.equal(stored.revision,'2');
  assert.equal((await db.query("SELECT count(*)::int AS n FROM nextos_native.module_lifecycle_command WHERE company_id=$1 AND resource='Contrato'",[tenant])).rows[0].n,1);
  assert.equal((await db.query("SELECT payload->>'plano' AS plan FROM nextos_native.operational_company WHERE company_id=$1",[tenant])).rows[0].plan,'business');
 }

 assert.deepEqual((await call('production',{operation:'resolve_current_access'})).nativeManualAgenda.projectIds,['project','project-two']);
 assert.equal((await call('admin',{...note,id:'contract-two',commandId:randomUUID()})).revision,'2');
 assert.equal((await call('production',{...event,commandId:'agenda-local:'+randomUUID(),data:{...event.data,projeto_id:'project-two'}})).googleSync.status,'local_only');
 await db.query("UPDATE nextos_native.operational_record SET payload=payload||$1::jsonb WHERE record_id='project'",[JSON.stringify({responsavel_id:'another'})]);
 await call('production',{...event,commandId:'agenda-local:'+randomUUID()},409);
 await db.query("UPDATE nextos_read_model.client_summary SET archived=true WHERE company_id=$1 AND client_id='client'",[tenant]);
 await call('admin',{operation:'get_contract_internal_note',id:'contract'},409);
 now+=3600;
 await call('production',event,503);
 await call('admin',note,503);
 const changed=(await db.query("SELECT payload FROM nextos_native.operational_record WHERE record_id='contract'")).rows[0].payload;
 assert.deepEqual(changed,{...contract,observacoes:note.note,updated_date:changed.updated_date});
 assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_native.agenda_command')).rows[0].n,2);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_native.module_lifecycle_command')).rows[0].n,3);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_native.calendar_sync_job')).rows[0].n,0);
});
