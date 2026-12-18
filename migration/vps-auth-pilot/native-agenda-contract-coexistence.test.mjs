import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createNativeOperationalService} from './native-operational-service.mjs';
import {parsePrivateSettings} from './native-private-runtime.mjs';

const profiles={
 production:{profileId:'profile-production',email:'production@example.invalid',role:'operations',papel:'producao',modules:['tarefas'],token:'P'.repeat(43)},
 admin:{profileId:'profile-admin',email:'admin@example.invalid',role:'admin',papel:'admin',modules:['contratos'],token:'A'.repeat(43)}
};
const tenant='integration-qa-org';
const settings={database:'nextos_migration_p0_20261216',port:18443,googleOnly:true};

test('combined private settings retain both independent nominations and the multi-cycle policy',()=>{
 const manualAgendaAuthorization={companyId:tenant,identityId:'production',profileId:profiles.production.profileId,projectId:'project',profileDigest:'1'.repeat(64)};
 const contractNoteAuthorization={companyId:tenant,identityId:'admin',profileId:profiles.admin.profileId,contractId:'contract',profileDigest:'2'.repeat(64)};
 const cycleReconciliationRelease={companyId:tenant,actorId:'admin',profileId:profiles.admin.profileId,cycleIds:['cycle-a','cycle-b']};
 const nominated={manualAgendaAuthorization,contractNoteAuthorization,cycleReconciliationRelease};
 const closed=parsePrivateSettings(settings);
 for(const name of Object.keys(nominated))assert.equal(closed[name],undefined);
 const parsed=parsePrivateSettings({...settings,...nominated});
 for(const [name,scope] of Object.entries(nominated))assert.deepEqual(parsed[name],scope);
 assert.throws(()=>parsePrivateSettings({...settings,...nominated,googleOnly:false}),/CONFIG_INVALID/);
 assert.throws(()=>parsePrivateSettings({...settings,...nominated,contractNoteAuthorization:{...contractNoteAuthorization,contractId:'*'}}),/CONFIG_INVALID/);
 assert.throws(()=>parsePrivateSettings({...settings,...nominated,manualAgendaAuthorization:{...manualAgendaAuthorization,projectId:'*'}}),/CONFIG_INVALID/);
});

test('Agenda and contract use separate verified actors, receipts and no external queue',async t=>{
 const pg=new PGlite();t.after(()=>pg.close());
 const db={query:async (sql,params)=>{const r=await pg.query(sql,params);return {...r,rowCount:r.affectedRows??r.rows.length};}};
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
 const nomination=(actor,resource)=>({companyId:tenant,identityId:actor,profileId:profiles[actor].profileId,profileDigest:profiles[actor].digest,...resource});
 const execute=createNativeOperationalService({
  key:Buffer.alloc(32,7),record:async()=>{},
  manualAgendaAuthorization:nomination('production',{projectId:'project'}),
  contractNoteAuthorization:nomination('admin',{contractId:'contract'}),
  withTransaction:async fn=>{await db.query('BEGIN');try{const r=await fn(db);await db.query('COMMIT');return r;}catch(e){await db.query('ROLLBACK');throw e;}}
 });
 const call=async(actor,body,code=200)=>{
  const r=await execute({token:profiles[actor].token,body:{empresaId:tenant,...body}}), result=await r.json();
  assert.equal(r.status,code,JSON.stringify(result));return result;
 };
 const commandId=randomUUID();
 const note={operation:'update_contract_internal_note',id:'contract',expectedRevision:'1',commandId,note:'observação interna QA'};
 const event={operation:'command',resource:'Agenda',action:'create',commandId:'agenda-local:'+commandId,data:{titulo:'Compromisso QA',tipo:'reuniao',cliente_id:'client',projeto_id:'project',responsavel_id:profiles.production.profileId,data:'2026-12-29',hora_inicio:'09:00',hora_fim:'10:00',status:'agendado'}};
 await call('production',note,403);
 await call('admin',event,403);
 assert.equal((await call('admin',note)).revision,'2');
 const agenda=await call('production',event);
 assert.equal(agenda.googleSync.status,'local_only');
 assert.equal((await call('production',event)).record.id,agenda.record.id);
 assert.equal((await call('admin',note)).idempotentReplay,true);
 const changed=(await db.query("SELECT payload FROM nextos_native.operational_record WHERE record_id='contract'")).rows[0].payload;
 assert.deepEqual(changed,{...contract,observacoes:note.note,updated_date:changed.updated_date});
 assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_native.agenda_command')).rows[0].n,1);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_native.module_lifecycle_command')).rows[0].n,1);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_native.calendar_sync_job')).rows[0].n,0);
});
