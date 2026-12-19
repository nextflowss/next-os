import assert from 'node:assert/strict';
import {createHash,randomUUID,generateKeyPairSync,sign} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import pgClient from 'pg';
import {createNativeOperationalService} from '../../native-operational-service.mjs';
import {openNativeOperationalPolicy} from '../../native-operational-policy.mjs';
const profiles={
 production:{profileId:'profile-production',email:'production@example.invalid',role:'operations',papel:'producao',modules:['tarefas'],token:'P'.repeat(43)},
 admin:{profileId:'profile-admin',email:'admin@example.invalid',role:'admin',papel:'admin',modules:['contratos','catalogo','clientes'],token:'A'.repeat(43)}
};
const tenant='integration-qa-org';
const settings={database:'nextos_migration_p0_20261216',port:18443,googleOnly:true};

// This fixture is never an application bootstrap. All three connections
// must prove the exact disposable target before the first schema is applied.
const marker=process.env.NEXTOS_QA_FENCE_MARKER;
const port=Number(process.env.NEXTOS_QA_FENCE_PORT??'5432');
assert.match(marker??'',/^[a-f0-9]{32,64}$/);
assert.ok([5432,55432].includes(port));
assert.ok(process.env.PGPASSWORD?.length>=16);
const makeClient=()=>new pgClient.Client({host:'127.0.0.1',port,database:'nextos_contract_fence_qa',
 user:'nextos_contract_fence_owner',password:process.env.PGPASSWORD,connectionTimeoutMillis:3000,
 statement_timeout:8000,lock_timeout:6000,application_name:'nextos-disposable-contract-note-company-fence'});
const pg=makeClient(),crmConn=makeClient(),noteConn=makeClient();
try{
 for(const client of [pg,crmConn,noteConn]){
  await client.connect();
  const {rows}=await client.query(`SELECT current_database() AS name,current_user AS actor,host(inet_server_addr()) AS host,
   current_setting('server_version_num') AS version,
   (SELECT count(*) FROM public.nextos_contract_fence_disposable_marker WHERE marker=$1)::int AS marker_count`,[marker]);
  assert.deepEqual(rows,[{name:'nextos_contract_fence_qa',actor:'nextos_contract_fence_owner',host:'127.0.0.1',
   version:'160016',marker_count:1}]);
 }
 const db={query:async (sql,params)=>{const r=await pg.query(sql,params);return {...r,rowCount:r.affectedRows??r.rows.length};}};
 for(const name of ['schema','staff-projects-schema','staff-clients-schema','native-crm-schema','native-crm-lifecycle-schema','native-operational-schema','native-module-lifecycle-schema','native-project-completion-schema','native-push-schema','native-finance-schema','native-finance-batch-schema','native-automation-schema','native-daily-scheduler-schema','native-maintenance-schema','native-agenda-schema'])
  await pg.query(await readFile(new URL('../../'+name+'.sql',import.meta.url),'utf8'));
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
 assert.match((await db.query('SELECT version()')).rows[0].version,/PostgreSQL 16\.16/);
 await db.query('INSERT INTO nextos_native.crm_gate VALUES($1,true)',[tenant]);
 await db.query("INSERT INTO nextos_read_model.staff_client_grant VALUES($1,'admin')",[tenant]);
 await db.query("INSERT INTO nextos_native.crm_write_grant VALUES($1,'admin')",[tenant]);
 await pg.query(`CREATE ROLE qa_contract_fence NOLOGIN;
 GRANT USAGE ON SCHEMA nextos_native,nextos_auth,nextos_read_model TO qa_contract_fence;
 GRANT SELECT(id,email,credential_version,enabled) ON nextos_auth.identity TO qa_contract_fence;
 GRANT SELECT ON nextos_auth.session,nextos_auth.membership,nextos_native.operational_company,nextos_native.operational_profile,nextos_native.operational_record,
 nextos_native.client,nextos_native.crm_gate,nextos_native.crm_write_grant,nextos_native.crm_lifecycle_command,nextos_read_model.staff_client_grant,nextos_read_model.client_summary,
 nextos_native.module_lifecycle_gate,nextos_native.module_lifecycle_command TO qa_contract_fence;
 GRANT UPDATE(payload,revision) ON nextos_native.client,nextos_native.operational_record TO qa_contract_fence;
 GRANT UPDATE(display_name,person_type,status,archived) ON nextos_read_model.client_summary TO qa_contract_fence;
 GRANT INSERT(company_id,command_id,actor_id,action,client_id,fingerprint,revision) ON nextos_native.crm_lifecycle_command TO qa_contract_fence;
 GRANT INSERT(company_id,resource,record_id,command_id,actor_id,action,fingerprint,revision) ON nextos_native.module_lifecycle_command TO qa_contract_fence;`);
 const [{rows:[{pid:crmPid}]},{rows:[{pid:notePid}]}]=await Promise.all([crmConn.query('SELECT pg_backend_pid() AS pid'),noteConn.query('SELECT pg_backend_pid() AS pid')]);
 assert.notEqual(crmPid,notePid);
 const crmAtAudit=Promise.withResolvers(),crmRelease=Promise.withResolvers();
 const make=(conn,record=async()=>{})=>createNativeOperationalService({operationalPolicy,record,key:Buffer.alloc(32,7),
  withTransaction:async fn=>{await conn.query('BEGIN');try{await conn.query('SET LOCAL ROLE qa_contract_fence');const r=await fn(conn);await conn.query('COMMIT');return r;}
   catch(e){await conn.query('ROLLBACK');throw e;}}});
 const principal=profiles.admin.token;
 const call=async(service,body)=>{const r=await service({token:principal,body:{empresaId:tenant,...body}});return {status:r.status,json:await r.json()};};
 const crm=make(crmConn,async event=>{assert.equal(event.outcome,'allowed');crmAtAudit.resolve();await crmRelease.promise;});
 const note=make(noteConn);
 const crmPending=call(crm,{operation:'command',resource:'Cliente',action:'archive',id:'client',commandId:randomUUID(),reason:'Synthetic run'});
 let notePending;
 try{
  await Promise.race([crmAtAudit.promise,crmPending.then(x=>assert.fail('CRM returned before commit fence: '+JSON.stringify(x))),delay(4000).then(()=>assert.fail('CRM fence not reached'))]);
  notePending=call(note,{operation:'update_contract_internal_note',id:'contract',expectedRevision:'1',commandId:randomUUID(),note:'note must not persist'});
  void notePending.catch(()=>{});
  const deadline=Date.now()+4000;
  let wait;
  while(Date.now()<deadline){
   wait=(await db.query("SELECT wait_event,pg_blocking_pids(pid) @> ARRAY[$2::int] AS blocked_by_crm FROM pg_stat_activity WHERE pid=$1",[notePid,crmPid])).rows[0];
   if(wait.wait_event==='advisory'&&wait.blocked_by_crm===true)break;
   await delay(20);
  }
  assert.deepEqual(wait,{wait_event:'advisory',blocked_by_crm:true});
 }finally{crmRelease.resolve();}
 const [archived,blocked]=await Promise.all([crmPending,notePending]);
 assert.equal(archived.status,200,JSON.stringify(archived));
 assert.equal(blocked.status,409,JSON.stringify(blocked));
 assert.equal(blocked.json.code,'CONTRACT_NOTE_REVIEW_REQUIRED');
 assert.deepEqual((await db.query("SELECT payload,revision::text FROM nextos_native.operational_record WHERE company_id=$1 AND record_id='contract'",[tenant])).rows,[{payload:contract,revision:'1'}]);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_native.module_lifecycle_command')).rows[0].n,0);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_native.crm_lifecycle_command')).rows[0].n,1);
 assert.equal((await db.query("SELECT archived FROM nextos_read_model.client_summary WHERE company_id=$1 AND client_id='client'",[tenant])).rows[0].archived,true);
 console.log('CONTRACT_NOTE_PG16_REAL_TWO_CONNECTION_CRM_ARCHIVE_FENCE_OK');
 }finally{await Promise.allSettled([pg.end(),crmConn.end(),noteConn.end()]);}
