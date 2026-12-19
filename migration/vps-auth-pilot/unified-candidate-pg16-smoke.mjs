// QA only, using native PostgreSQL 16 in a fresh local cluster. Never connect to production.
import assert from 'node:assert/strict';
import {randomBytes,createHash,randomUUID,generateKeyPairSync,sign} from 'node:crypto';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createServer,request} from 'node:https';
import {runInNewContext} from 'node:vm';
import pg from 'pg';
import {createGoogleStaffInvitationIssuer} from './native-staff-invitation-issuer.mjs';
import {exerciseGoogleStaffEnrollment} from './native-staff-enrollment-qa.mjs';
import {exerciseNativeDriveConsent} from './native-drive-consent-qa.mjs';
import {exerciseNativeDriveVault} from './native-drive-consent-vault-qa.mjs';
import {hashPassword} from './session.mjs';
import {localDeliveryDay} from './staff-deliveries.mjs';
import {createUnifiedCandidate} from './unified-candidate.mjs';
import {bootstrapCanonicalClients} from './native-crm-bootstrap.mjs';
import {derivedPortalLink,identifierDigest} from './identifier.mjs';
import * as portalCrypto from '../../base44/shared/client-portal-security.ts';

const dir=await mkdtemp(join(tmpdir(),'nextos-db-tls-'));
const secretFile=process.env.NEXTOS_QA_PASSWORD_FILE;
const portNumber=Number(process.env.NEXTOS_QA_PORT);
if (!/^\/tmp\/nextos-staff-pg16-[A-Za-z0-9]+\/pgpass$/.test(secretFile??'') || !Number.isInteger(portNumber) || portNumber<1024 || portNumber>65535) throw Error('Provide a throwaway password file for a fresh QA cluster');
const db=new pg.Pool({host:'127.0.0.1',password:(await readFile(secretFile,'utf8')).trim(),port:portNumber,database:'nextos_staff_qa',user:'nextos_qa_owner',max:4,connectionTimeoutMillis:3000,statement_timeout:3000});
const pw=randomBytes(24).toString('hex'), email='staff-qa@example.invalid';
const q=(...args)=>db.query(...args);
const asRole=role=>({async query(sql,args){
  if (!['qa_auth','qa_audit','qa_limit','qa_projects','qa_portal','qa_portal_retention','qa_drive_vault','qa_clients','qa_deliveries','qa_operational','qa_social_state','qa_social_federation','qa_google_enroll','qa_google_invite_issuer','nextos_scheduler','nextos_drive_worker','nextos_calendar_worker'].includes(role)) throw Error('Role not allowed');
  const client=await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE '+role);
    const result=await client.query(sql,args);
    await client.query('COMMIT');
    return result;
  } catch(err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {client.release();}
}});
let server;
try {
 assert.match((await q('SELECT version()')).rows[0].version,/^PostgreSQL 16\./);
 await exerciseNativeDriveConsent(q);
 process.stdout.write('NEXTOS_DRIVE_NATIVE_CONSENT_CALLBACK_PG16_OK\n');
 assert.equal((await q("SELECT count(*)::int AS n FROM pg_namespace WHERE nspname IN ('nextos_auth','nextos_privacy')")).rows[0].n,0);
 for (const f of ['schema','privacy-schema','staff-federated-schema','staff-limiter-schema','staff-projects-schema','staff-clients-schema','native-crm-schema','native-crm-lifecycle-schema','staff-deliveries-schema','native-operational-schema','native-module-lifecycle-schema','native-project-completion-schema','native-push-schema','native-finance-schema','native-finance-batch-schema','native-automation-schema','native-social-schema','native-staff-enrollment-schema','native-daily-scheduler-schema','native-maintenance-schema','native-cycle-drive-schema','native-agenda-schema','native-calendar-source-schema']) await q(await readFile(new URL('./'+f+'.sql',import.meta.url),'utf8'));
 const freshPortalSql=await readFile(new URL('./portal-schema.sql',import.meta.url),'utf8');
 const portalUpgradeSql=await readFile(new URL('./portal-session-upgrade.sql',import.meta.url),'utf8');
 const sessionDdl=portalUpgradeSql.match(/-- Only SHA-256[\s\S]+?(?=COMMIT;)/)?.[0];
 assert.ok(sessionDdl && freshPortalSql.includes(sessionDdl),'Fresh install and additive upgrade must agree');
 await q(freshPortalSql.replace(sessionDdl,''));

 await q(`CREATE ROLE qa_auth NOLOGIN;
 CREATE ROLE qa_audit NOLOGIN;
 CREATE ROLE qa_limit NOLOGIN;
 CREATE ROLE qa_projects NOLOGIN;
 CREATE ROLE qa_portal NOLOGIN;
 CREATE ROLE qa_clients NOLOGIN;
 CREATE ROLE qa_crm NOLOGIN;
 CREATE ROLE qa_operational NOLOGIN;
 CREATE ROLE qa_social_state NOLOGIN;
 CREATE ROLE qa_social_federation NOLOGIN;
 GRANT USAGE ON SCHEMA nextos_auth TO qa_social_state,qa_social_federation;
 GRANT SELECT,INSERT,DELETE ON nextos_auth.social_flow TO qa_social_state;
 GRANT SELECT,INSERT,UPDATE ON nextos_auth.social_start_limit TO qa_social_state;
 GRANT EXECUTE ON FUNCTION nextos_auth.issue_social_session(text,text,text,text,timestamptz) TO qa_social_federation;
 GRANT USAGE ON SCHEMA nextos_auth,nextos_native TO qa_operational;
 GRANT SELECT(id,email,enabled,credential_version) ON nextos_auth.identity TO qa_operational;
 GRANT SELECT(identity_id,company_id,role,enabled) ON nextos_auth.membership TO qa_operational;
 GRANT SELECT(token_hash,identity_id,credential_version,expires_at) ON nextos_auth.session TO qa_operational;
 GRANT USAGE ON SCHEMA nextos_read_model TO qa_operational;
 GRANT SELECT ON nextos_native.crm_gate,nextos_native.crm_write_grant,nextos_read_model.staff_client_grant,nextos_read_model.client_summary,nextos_native.crm_lifecycle_command TO qa_operational;
 GRANT INSERT(company_id,client_id,payload),UPDATE(payload,revision) ON nextos_native.client TO qa_operational;
 GRANT INSERT(company_id,client_id,display_name,person_type,status,archived),UPDATE(display_name,person_type,status,archived) ON nextos_read_model.client_summary TO qa_operational;
 GRANT INSERT(company_id,command_id,actor_id,action,client_id,fingerprint,revision) ON nextos_native.crm_lifecycle_command TO qa_operational;
 GRANT SELECT ON nextos_native.push_gate,nextos_native.push_subscription TO qa_operational;
 GRANT INSERT(subscription_id,company_id,identity_id,endpoint_hash,encrypted_subscription,nonce,auth_tag),UPDATE(encrypted_subscription,nonce,auth_tag,active,disabled_at,last_seen_at) ON nextos_native.push_subscription TO qa_operational;
 GRANT SELECT ON nextos_native.module_lifecycle_gate,nextos_native.module_lifecycle_command,nextos_read_model.project,nextos_native.project_completion_gate TO qa_operational;
 GRANT INSERT(company_id,project_id,command_id,movement_id,cost_cents) ON nextos_native.project_completion_receipt TO qa_operational;
 GRANT INSERT(company_id,resource,record_id,command_id,actor_id,action,fingerprint,revision,responsible_before,responsible_after) ON nextos_native.module_lifecycle_command TO qa_operational;
 GRANT INSERT(company_id,project_id,title,status,archived),UPDATE(title,status,archived) ON nextos_read_model.project TO qa_operational;
 GRANT SELECT ON nextos_native.client,nextos_native.operational_company,nextos_native.operational_profile,nextos_native.operational_record,nextos_native.operational_task_command TO qa_operational;
 GRANT UPDATE(payload,revision) ON nextos_native.operational_record TO qa_operational;
 GRANT INSERT(company_id,resource,record_id,payload) ON nextos_native.operational_record TO qa_operational;
 GRANT SELECT ON nextos_native.operational_finance_gate,nextos_native.operational_finance_command,nextos_native.operational_finance_batch TO qa_operational;
 GRANT INSERT(company_id,batch_id,actor_id,fingerprint,line_count) ON nextos_native.operational_finance_batch TO qa_operational;
 GRANT SELECT ON nextos_native.operational_automation_gate,nextos_native.operational_automation_command TO qa_operational;
 GRANT INSERT(company_id,kind,command_id,actor_id,source_id,fingerprint,created_ids,event_count) ON nextos_native.operational_automation_command TO qa_operational;
 GRANT INSERT(company_id,command_id,actor_id,source_id,movement_id,fingerprint) ON nextos_native.operational_finance_command TO qa_operational;
 GRANT INSERT(company_id,command_id,actor_id,task_id,fingerprint,event_status) ON nextos_native.operational_task_command TO qa_operational;
 GRANT SELECT ON nextos_native.agenda_gate,nextos_native.agenda_command,nextos_native.calendar_sync_job TO qa_operational;
 GRANT INSERT(company_id,command_id,actor_id,action,agenda_id,fingerprint,revision) ON nextos_native.agenda_command TO qa_operational;
 GRANT INSERT(company_id,agenda_id,revision),UPDATE(revision,status,attempts,next_attempt_at,failure_code) ON nextos_native.calendar_sync_job TO qa_operational;
 CREATE ROLE qa_deliveries NOLOGIN;
 GRANT USAGE ON SCHEMA nextos_auth,nextos_read_model TO qa_deliveries;
 GRANT SELECT(id,enabled,credential_version) ON nextos_auth.identity TO qa_deliveries;
 GRANT SELECT(identity_id,company_id,enabled) ON nextos_auth.membership TO qa_deliveries;
 GRANT SELECT(token_hash,identity_id,credential_version,expires_at) ON nextos_auth.session TO qa_deliveries;
 GRANT SELECT ON nextos_read_model.project,nextos_read_model.staff_project_grant,nextos_read_model.staff_delivery_item,nextos_read_model.staff_delivery_grant,nextos_read_model.staff_delivery_item_grant TO qa_deliveries;
 GRANT USAGE ON SCHEMA nextos_portal_pilot TO qa_portal;
 GRANT SELECT ON nextos_portal_pilot.eligible_link,nextos_portal_pilot.file_binding,nextos_portal_pilot.login_identifier,nextos_portal_pilot.contract_snapshot,nextos_portal_pilot.contract_receipt TO qa_portal;
 GRANT SELECT,INSERT,UPDATE ON nextos_portal_pilot.pin_attempt TO qa_portal;
 GRANT USAGE ON SCHEMA nextos_auth TO qa_auth;
 GRANT SELECT ON nextos_auth.identity,nextos_auth.membership TO qa_auth;
 GRANT SELECT,INSERT,DELETE ON nextos_auth.session TO qa_auth;
 GRANT USAGE ON SCHEMA nextos_privacy TO qa_audit,qa_limit;
 GRANT INSERT(id,occurred_at,action,outcome,provider,actor_ref,company_ref) ON nextos_privacy.auth_event TO qa_audit;

 GRANT SELECT,INSERT,UPDATE ON nextos_privacy.staff_global_attempt,nextos_privacy.staff_account_attempt TO qa_limit;
 GRANT USAGE ON SCHEMA nextos_auth,nextos_read_model TO qa_projects;
 GRANT SELECT(id,enabled,credential_version) ON nextos_auth.identity TO qa_projects;
 GRANT SELECT ON nextos_auth.membership,nextos_auth.session TO qa_projects;
 GRANT SELECT ON nextos_read_model.project,nextos_read_model.staff_project_grant TO qa_projects;
 GRANT USAGE ON SCHEMA nextos_auth,nextos_read_model TO qa_clients;
 GRANT SELECT(id,enabled,credential_version) ON nextos_auth.identity TO qa_clients;
 GRANT SELECT(identity_id,company_id,enabled) ON nextos_auth.membership TO qa_clients;
 GRANT SELECT(token_hash,identity_id,credential_version,expires_at) ON nextos_auth.session TO qa_clients;
 GRANT SELECT ON nextos_read_model.client_summary,nextos_read_model.staff_client_grant TO qa_clients;
 GRANT USAGE ON SCHEMA nextos_auth,nextos_read_model,nextos_native TO qa_crm;
 GRANT SELECT(id,enabled,credential_version) ON nextos_auth.identity TO qa_crm;
 GRANT SELECT(identity_id,company_id,role,enabled) ON nextos_auth.membership TO qa_crm;
 GRANT SELECT(token_hash,identity_id,credential_version,expires_at) ON nextos_auth.session TO qa_crm;
 GRANT SELECT ON nextos_read_model.client_summary,nextos_read_model.staff_client_grant,nextos_native.crm_gate,nextos_native.crm_write_grant,nextos_native.client,nextos_native.crm_command TO qa_crm;
 GRANT UPDATE(payload,revision) ON nextos_native.client TO qa_crm;
 GRANT UPDATE(display_name,person_type,status) ON nextos_read_model.client_summary TO qa_crm;
 GRANT INSERT(company_ref,actor_ref,command_id,client_ref,fingerprint,revision) ON nextos_native.crm_command TO qa_crm;
`);
 await assert.rejects(asRole('qa_audit').query('SELECT count(*) FROM nextos_privacy.auth_event'),e=>e.code==='42501');
 await assert.rejects(asRole('qa_auth').query('SELECT count(*) FROM nextos_privacy.staff_account_attempt'),e=>e.code==='42501');
 await q('INSERT INTO nextos_auth.identity (id,email,password_hash,enabled) VALUES ($1,$2,$3,true)', ['qa-staff',email,await hashPassword(pw)]);
 await q("INSERT INTO nextos_auth.membership VALUES ('qa-staff','QA-A','operations',true),('qa-staff','QA-C','operations',true),('qa-staff','QA-D','operations',true),('qa-staff','QA-B','finance',false)");
 await q(`INSERT INTO nextos_read_model.staff_project_grant VALUES ('QA-A','qa-staff'),('QA-C','qa-staff');
 INSERT INTO nextos_read_model.project (company_id,project_id,title,status,archived)
 SELECT 'QA-A','p'||lpad(i::text,2,'0'),'Projeto '||i,'planejamento',i=33 FROM generate_series(1,33) AS i;
 INSERT INTO nextos_read_model.project VALUES ('QA-B','p01','Projeto de outra empresa','agendado',false);`);
 await q(`INSERT INTO nextos_read_model.staff_client_grant VALUES ('QA-A','qa-staff'),('QA-C','qa-staff');
 INSERT INTO nextos_read_model.client_summary (company_id,client_id,display_name,person_type,status,archived)
 SELECT 'QA-A','c'||lpad(i::text,2,'0'),'Cliente teste '||i,'pf','lead',i=33 FROM generate_series(1,33) AS i;
 INSERT INTO nextos_read_model.client_summary VALUES ('QA-B','c01','Outro tenant','pj','ativo',false);`);
 const canonical=Array.from({length:33},(_,idx)=>({id:'c'+String(idx+1).padStart(2,'0'),empresa_id:'QA-A',nome:'Cliente teste '+(idx+1),tipo_pessoa:'pf',status:'lead',arquivado:idx===32,email:'private@example.invalid',driveFolderId:'original-drive'}));
 delete canonical[0].arquivado;
 canonical.push({id:'cb01',empresa_id:'QA-B',nome:'Outro tenant',tipo_pessoa:'pj',status:'ativo',arquivado:false});
 // Source IDs are globally unique in the original export; use a distinct ID for B.
 await q("UPDATE nextos_read_model.client_summary SET client_id='cb01' WHERE company_id='QA-B'");
 const importDb=await db.connect();
 try{assert.equal((await bootstrapCanonicalClients({db:importDb,snapshot:{companies:[{id:'QA-A'},{id:'QA-B'}],clients:canonical,expectedClientCount:34}})).clients,34);}
 finally{importDb.release();}
 const crmEmail='crm-qa@example.invalid',crmPassword=randomBytes(24).toString('hex');
 await q('INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES ($1,$2,$3,true)',['qa-crm',crmEmail,await hashPassword(crmPassword)]);
 await q("INSERT INTO nextos_auth.membership VALUES ('qa-crm','QA-A','commercial',true)");
 await q("INSERT INTO nextos_read_model.staff_client_grant VALUES ('QA-A','qa-crm')");
 await q("INSERT INTO nextos_native.crm_write_grant VALUES ('QA-A','qa-crm')");
 await q("UPDATE nextos_native.crm_gate SET write_ready=true WHERE company_id='QA-A'");
 await assert.rejects(asRole('qa_clients').query('SELECT password_hash FROM nextos_auth.identity'),e=>e.code==='42501');
 await assert.rejects(asRole('qa_clients').query('UPDATE nextos_read_model.client_summary SET archived=true'),e=>e.code==='42501');
 await assert.rejects(asRole('qa_projects').query('SELECT * FROM nextos_read_model.client_summary'),e=>e.code==='42501');
 await assert.rejects(asRole('qa_projects').query('SELECT password_hash FROM nextos_auth.identity'),e=>e.code==='42501');
 await assert.rejects(asRole('qa_projects').query("UPDATE nextos_read_model.project SET archived=true"),e=>e.code==='42501');
 const dday=localDeliveryDay();
 await q(`INSERT INTO nextos_read_model.staff_delivery_item VALUES
  ('QA-A','p01','da','Hoje',$1::date,'producao',false),
  ('QA-A','p01','db','Atrasado',$1::date-1,'aprovado',false),
  ('QA-A','p01','dc','Sem concessão',$1::date,'producao',false),
  ('QA-A','p01','dd','Publicado',$1::date,'publicado',false),
  ('QA-B','p01','da','Inacessível',$1::date,'producao',false)`,[dday]);
 await q(`INSERT INTO nextos_read_model.staff_delivery_grant VALUES ('QA-A','p01','qa-staff');
  INSERT INTO nextos_read_model.staff_delivery_item_grant VALUES
  ('QA-A','p01','da','qa-staff'),('QA-A','p01','db','qa-staff'),('QA-A','p01','dd','qa-staff');`);
 await assert.rejects(asRole('qa_deliveries').query('SELECT password_hash FROM nextos_auth.identity'),e=>e.code==='42501');
 await assert.rejects(asRole('qa_deliveries').query("UPDATE nextos_read_model.staff_delivery_item SET archived=true"),e=>e.code==='42501');
 const qaHost=(process.env.NEXTOS_QA_CHROMIUM||process.env.NEXTOS_QA_ORIGINAL_CHROME)?'localhost':'nextflowss.com';
 const key=join(dir,'key.pem'), crt=join(dir,'cert.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN='+qaHost,'-addext','subjectAltName=DNS:'+qaHost,'-keyout',key,'-out',crt],{stdio:'ignore'});
 const cert=await readFile(crt);
 let handler;
 server=createServer({key:await readFile(key),cert},(req,res)=>handler(req,res,(_,r)=>{r.writeHead(404);r.end();}));
 await new Promise((ok,err)=>{server.once('error',err);server.listen(0,'127.0.0.1',ok);});
 const port=server.address().port, origin='https://'+qaHost+':'+port;
 const portalKey=randomBytes(32).toString('hex'), identifierKey=randomBytes(32), portalNonce=randomUUID();
 const link=derivedPortalLink(identifierKey,portalNonce), portalIdentifier='portal-qa@example.invalid';
 const linkHash=createHash('sha256').update(link).digest('hex');
 const pin='4762', pinHash=await portalCrypto.hashPortalPin(pin,'fixture-client',portalKey);
 await q(`INSERT INTO nextos_portal_pilot.access_link
   (link_hash,company_id,client_id,scope_type,scope_id,pin_hash,expires_at,access_starts_on,access_ends_on,contract_state,enabled)
   VALUES($1,'QA-A','fixture-client','project','p01',$2,now()+interval '1 hour',current_date-1,current_date+3,'ativo',true)`,
   [linkHash,pinHash]);
 await q(`INSERT INTO nextos_portal_pilot.file_binding VALUES
   ($1,'QA-A','fixture-client','project','p01','client','client-pdf',true),
   ($1,'QA-A','fixture-client','project','p01','production','production-pdf',true)`,[linkHash]);
 await q("INSERT INTO nextos_portal_pilot.login_identifier VALUES($1,$2,$3,'QA-A','fixture-client','project','p01')",
  [identifierDigest(identifierKey,portalIdentifier),portalNonce,linkHash]);
 // Populate the old schema first. A future production deployment must use a backup and explicit role.
 await q(`INSERT INTO nextos_portal_pilot.contract_snapshot VALUES
   ('portal-qa-doc',$1,'QA-A','fixture-client','project','p01','r1',$2,'issued','qa-contract-pdf')`,
   [linkHash,'a'.repeat(64)]);
 await q(`INSERT INTO nextos_portal_pilot.contract_receipt VALUES
   ('portal-qa-doc','r1',$1,'portal-qa-accept',now(),'qa-acceptance-pdf')`,['a'.repeat(64)]);
 const portalState=async()=> (await q(`SELECT
   (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.link_hash) FROM nextos_portal_pilot.access_link a) AS links,
   (SELECT jsonb_agg(to_jsonb(f) ORDER BY f.audience) FROM nextos_portal_pilot.file_binding f) AS files,
   (SELECT jsonb_agg(to_jsonb(i)) FROM nextos_portal_pilot.login_identifier i) AS identifiers,
   (SELECT jsonb_agg(to_jsonb(d)) FROM nextos_portal_pilot.contract_snapshot d) AS contracts,
   (SELECT jsonb_agg(to_jsonb(r)) FROM nextos_portal_pilot.contract_receipt r) AS receipts`)).rows[0];
 const originalPortalState=await portalState();
 assert.equal((await q("SELECT to_regclass('nextos_portal_pilot.portal_session') AS t")).rows[0].t,null);
 await q(portalUpgradeSql);
 await q(await readFile(new URL('./portal-session-retention.sql',import.meta.url),'utf8'));
 await q(`GRANT SELECT,INSERT,DELETE ON nextos_portal_pilot.portal_session TO qa_portal;
   CREATE ROLE qa_portal_retention NOLOGIN;
   GRANT USAGE ON SCHEMA nextos_portal_pilot TO qa_portal_retention;
   GRANT EXECUTE ON FUNCTION nextos_portal_pilot.purge_expired_sessions() TO qa_portal_retention;`);
 assert.deepEqual(await portalState(),originalPortalState);
 await assert.rejects(asRole('qa_portal').query('SELECT nextos_portal_pilot.purge_expired_sessions()'),e=>e.code==='42501');
 await assert.rejects(asRole('qa_portal_retention').query('SELECT count(*) FROM nextos_portal_pilot.access_link'),e=>e.code==='42501');
 await assert.rejects(asRole('qa_portal_retention').query('SELECT count(*) FROM nextos_portal_pilot.portal_session'),e=>e.code==='42501');
 await q(`INSERT INTO nextos_portal_pilot.portal_session(session_hash,link_hash,pin_version,expires_at)
   SELECT lpad(i::text,64,'0'),l.link_hash,l.pin_version,now()+CASE WHEN i=252 THEN interval '10 minutes' ELSE interval '-1 minute' END
   FROM nextos_portal_pilot.access_link l CROSS JOIN generate_series(1,252) i WHERE l.link_hash=$1`,[linkHash]);
 const purge=async()=> (await asRole('qa_portal_retention').query('SELECT nextos_portal_pilot.purge_expired_sessions() AS n')).rows[0].n;
 assert.equal(await purge(),250);
 assert.equal(await purge(),1);
 assert.equal(await purge(),0);
 assert.deepEqual((await q('SELECT session_hash FROM nextos_portal_pilot.portal_session')).rows,
   [{session_hash:'252'.padStart(64,'0')}]);
 assert.deepEqual(await portalState(),originalPortalState);
 process.stdout.write('NEXTOS_PORTAL_ADDITIVE_UPGRADE_RETENTION_PG16_OK\n');
 const fixture=Buffer.from('%PDF-1.6\nfixture customer stream');
 const opened=[];
 const crmTx=async fn=>{
  const c=await db.connect();
  try{await c.query('BEGIN');await c.query('SET LOCAL ROLE qa_crm');const result=await fn(c);await c.query('COMMIT');return result;}
  catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 };
 for(const company of ['QA-A','QA-B']){
  await q('INSERT INTO nextos_native.operational_company(company_id,payload,read_ready,manual_task_ready) VALUES($1,$2::jsonb,true,true)',[company,JSON.stringify({id:company,nome:'Empresa teste',status:'ativa',arquivado:false,plano:'start'})]);
 }
 await q("INSERT INTO nextos_native.operational_finance_gate VALUES ('QA-A',true)");
 const finEmail='finance-qa@example.invalid',finPassword=randomBytes(24).toString('hex');
 await q('INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES($1,$2,$3,true)',['qa-fin',finEmail,await hashPassword(finPassword)]);
 await q("INSERT INTO nextos_auth.membership VALUES ('qa-fin','QA-A','finance',true)");
 const finProfile={id:'fin-profile',empresa_id:'QA-A',user_id:'qa-fin',email_normalizado:finEmail,status:'ativo',arquivado:false,papel:'financeiro',modulos_habilitados:['financeiro'],categorias_responsabilidade:[]};
 await q('INSERT INTO nextos_native.operational_profile VALUES($1,$2,$3,$4::jsonb)',['QA-A','qa-fin',finProfile.id,JSON.stringify(finProfile)]);
 await q("INSERT INTO nextos_native.operational_automation_gate VALUES ('QA-A',true,true)");
 const opProfile={id:'op-profile',empresa_id:'QA-A',user_id:'qa-staff',email_normalizado:email,status:'ativo',arquivado:false,papel:'producao',modulos_habilitados:['tarefas','ciclos'],categorias_responsabilidade:[]};
 await q('INSERT INTO nextos_native.operational_profile VALUES($1,$2,$3,$4::jsonb)',['QA-A','qa-staff',opProfile.id,JSON.stringify(opProfile)]);
 for(const [resource,recordId,company,fields] of [
  ['Tarefa','op-task','QA-A',{titulo:'Tarefa teste',tipo:'gravacao',status:'pendente',responsavel_id:'op-profile',orcamento:123}],
  ['Tarefa','op-other','QA-B',{titulo:'Outro tenant',status:'pendente'}],
  ['CicloMensal','op-cycle','QA-A',{nome_ciclo:'Ciclo teste',status_do_ciclo:'ativo'}],
  ['Contrato','op-contract','QA-A',{nome_contrato:'Contrato teste',status_contrato:'ativo',valor_mensal:100,custo_interno:20}],
  ['Financeiro','op-invoice','QA-A',{registro_financeiro:'Conta teste',natureza:'conta_receber',tipo_movimento:'entrada',total_previsto:100,total_baixado:0,saldo_aberto:100,status_pagamento:'pendente',data_vencimento:'2026-12-31'}]
 ]){
  await q('INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,$2,$3,$4::jsonb)',[company,resource,recordId,JSON.stringify({id:recordId,empresa_id:company,arquivado:false,...fields})]);
 }
 const opTx=async fn=>{
  const c=await db.connect();
  try{await c.query('BEGIN');await c.query('SET LOCAL ROLE qa_operational');const result=await fn(c);await c.query('COMMIT');return result;}
  catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 };
 await q("INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES ('qa-social','social@example.invalid',NULL,true)");
 await q("INSERT INTO nextos_auth.membership VALUES ('qa-social','QA-A','commercial',true)");
 await q("INSERT INTO nextos_auth.federated_identity VALUES ('google','https://accounts.google.com','fixture-social-sub','qa-social',true)");
 const socialKey=generateKeyPairSync('rsa',{modulusLength:2048});
 const socialJwk={...socialKey.publicKey.export({format:'jwk'}),kid:'fixture-social-key',alg:'RS256',use:'sig'};
 let socialAuthorization=null;
 let providerSubject='fixture-social-sub', enrollmentClaims={};
 const social={providers:{google:{clientId:'fixture.apps.googleusercontent.com',clientSecret:'fixture-secret'},apple:{},microsoft:{}},
  statePool:asRole('qa_social_state'),federationPool:asRole('qa_social_federation'),
  async fetcher(url,options){
   assert.ok(socialAuthorization);
   if(options.method==='POST'){
    assert.equal(url,'https://oauth2.googleapis.com/token');
    assert.equal(options.body.get('code'),'fixture-social-code');
    assert.equal(createHash('sha256').update(options.body.get('code_verifier')).digest('base64url'),socialAuthorization.searchParams.get('code_challenge'));
    const now=Math.floor(Date.now()/1000);
    const enc=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
    const data=enc({alg:'RS256',kid:socialJwk.kid})+'.'+enc({iss:'https://accounts.google.com',aud:'fixture.apps.googleusercontent.com',sub:providerSubject,...enrollmentClaims,nonce:socialAuthorization.searchParams.get('nonce'),iat:now,exp:now+300});
    return Response.json({id_token:data+'.'+sign('RSA-SHA256',Buffer.from(data),socialKey.privateKey).toString('base64url')});
   }
   assert.equal(url,'https://www.googleapis.com/oauth2/v3/certs');
   return Response.json({keys:[socialJwk]});
  }};
 const portalDist=process.env.NEXTOS_QA_PORTAL_UI_DIR;
 const reactAssets=new Map();
 if(portalDist){
  assert.ok(process.env.NEXTOS_QA_ORIGINAL_CHROME);
  reactAssets.set('/index.html',['text/html',await readFile(join(portalDist,'index.html'))]);
  for(const asset of await readdir(join(portalDist,'assets'),{withFileTypes:true})){
   if(!asset.isFile()||!/^index-[A-Za-z0-9_-]+\.(js|css)$/.test(asset.name))throw Error('Unexpected portal QA asset');
   reactAssets.set('/assets/'+asset.name,[asset.name.endsWith('.js')?'text/javascript':'text/css',await readFile(join(portalDist,'assets',asset.name))]);
  }
 }
 const config={origin,social,reactAssets,operational:{withTransaction:opTx,key:randomBytes(32)},crmEdit:{withTransaction:crmTx,key:randomBytes(32)},pools:{auth:asRole('qa_auth'),audit:asRole('qa_audit'),limiter:asRole('qa_limit'),projects:asRole('qa_projects'),portal:asRole('qa_portal'),clients:asRole('qa_clients'),deliveries:asRole('qa_deliveries')},
   staffKeys:{auditKey:randomBytes(32),limiterKey:randomBytes(32)},identifierKey,portalKey,portalCrypto,
   async readPrivatePdf(id){opened.push(id);return id==='client-pdf'?fixture:null;}};
 await assert.rejects(createUnifiedCandidate({...config,identifierKey:config.staffKeys.auditKey}),/independent/);
 await assert.rejects(createUnifiedCandidate({...config,pools:{...config.pools,portal:config.pools.auth}}),/Separate/);
 await assert.rejects(createUnifiedCandidate({...config,pools:{...config.pools,clients:config.pools.projects}}),/Separate/);
 await assert.rejects(asRole('qa_projects').query('SELECT pin_hash FROM nextos_portal_pilot.eligible_link'),e=>e.code==='42501');
 await assert.rejects(asRole('qa_portal').query('SELECT token_hash FROM nextos_auth.session'),e=>e.code==='42501');
 handler=await createUnifiedCandidate(config);
 const call=(path,{body,cookie,method=body?'POST':'GET'}={})=>new Promise((ok,fail)=>{
   const r=request({hostname:'127.0.0.1',port,path,servername:qaHost,agent:false,ca:cert,method,headers:{Host:qaHost+':'+port,Origin:origin,...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{})}},resp=>{
     const data=[];resp.on('data',c=>data.push(c));resp.on('end',()=>ok({status:resp.statusCode,headers:resp.headers,body:resp.headers['content-type']?.startsWith('application/json')?JSON.parse(Buffer.concat(data).toString()||'null'):Buffer.concat(data).toString()}));
   });r.on('error',fail);r.end(body?JSON.stringify(body):undefined);
 });
 const page=await call('/entrar');
 assert.equal(page.status,200);
 assert.match(page.body,/Entrar no Next OS/);
 assert.match(page.body,/type="password"/);
 assert.match(page.body,/<select id="codigo" required data-workspaces="true">/);
 assert.doesNotMatch(page.body,/PIN|base44/i);
 assert.match(page.headers['content-security-policy'],/frame-ancestors 'none'/);
 assert.equal(page.headers['cache-control'],'no-store');
 assert.equal((await call('/entrar/estilo.css')).status,200);
 assert.equal((await call('/entrar',{method:'POST'})).status,405);
 const script=await call('/entrar/sessao.js');
 assert.equal(script.status,200);
 const ids=['acesso','sessao','empresa','mensagem','email','senha','codigo','sair','projetos','projetos-lista','projetos-status','projetos-mais'];
 const nodes=Object.fromEntries(ids.map(id=>[id,{value:'',textContent:'',events:{},hidden:true,
   addEventListener(name,fn){this.events[name]=fn;},focus(){},append(item){this.textContent+=item.textContent;}}]));
 nodes.codigo.dataset={workspaces:'true'};
 let cookie;
 const btn={disabled:false};
 runInNewContext(script.body,{
   document:{getElementById:id=>nodes[id],querySelectorAll:()=>[btn],createElement:()=>({})},
   async fetch(path,opts){
     assert.ok(path.startsWith('/pilot/staff/')||path.startsWith('/api/v1/staff/projects?')||path==='/api/v1/staff/workspaces');
     assert.equal(opts.credentials,'same-origin');
     const r=await call(path,{method:opts.method,body:opts.body?JSON.parse(opts.body):undefined,cookie});
     if(r.headers['set-cookie'])cookie=r.headers['set-cookie'][0].split(';')[0];
     return {status:r.statusCode??r.status,async json(){return r.body;}};
   }
 });
 const click=async (id,event)=>{
   nodes[id].events[event]({preventDefault(){}});
   while(btn.disabled)await new Promise(r=>setTimeout(r,15));
 };
 assert.equal(nodes.acesso.hidden,false);
 nodes.email.value=email;nodes.senha.value=pw;
 await click('acesso','submit');
 assert.equal(nodes.senha.value,'');
 assert.equal(nodes.sessao.hidden,false);
 assert.match(nodes.mensagem.textContent,/Sessão iniciada/);
 assert.match(nodes.codigo.textContent,/QA-A/);
 assert.doesNotMatch(nodes.codigo.textContent,/QA-B/);
 const route='/api/v1/staff/workspaces';
 assert.equal((await call(route)).status,403);
 const workspaces=await call(route,{cookie});
 assert.equal(workspaces.status,200);
 assert.deepEqual(workspaces.body.workspaces,[
   {companyId:'QA-A',role:'operations',projectsRead:true},
   {companyId:'QA-C',role:'operations',projectsRead:true},
   {companyId:'QA-D',role:'operations',projectsRead:false}
 ]);
 assert.equal((await call(route+'?company=QA-B',{cookie})).status,400);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_auth.session')).rows[0].n,1);
 nodes.codigo.value='QA-A';await click('empresa','submit');
 assert.match(nodes.mensagem.textContent,/Acesso confirmado: Operações/);
 assert.match(nodes['projetos-lista'].textContent,/Projeto 1 · Planejamento/);
 assert.equal(nodes['projetos-mais'].hidden,false);
 await click('projetos-mais','click');
 assert.match(nodes['projetos-lista'].textContent,/Projeto 32 · Planejamento/);
 assert.doesNotMatch(nodes['projetos-lista'].textContent,/Projeto 33|outra empresa/);
 nodes.codigo.value='QA-B';await click('empresa','submit');
 assert.match(nodes.mensagem.textContent,/sem acesso/);
 const before=cookie;
 const endpoint='/api/v1/staff/projects?company=';
 const pageOne=await call(endpoint+'QA-A',{cookie});
 assert.equal(pageOne.status,200);
 assert.equal(pageOne.body.records.length,30);
 assert.deepEqual(Object.keys(pageOne.body.records[0]).sort(),['id','status','title']);
 assert.equal(pageOne.body.next,'p30');
 const pageTwo=await call(endpoint+'QA-A&after=p30',{cookie});
 assert.deepEqual(pageTwo.body.records.map(r=>r.id),['p31','p32']);
 assert.equal(pageTwo.body.next,null);
 assert.equal((await call(endpoint+'QA-B',{cookie})).status,403);
 const empty=await call(endpoint+'QA-C',{cookie});
 assert.equal(empty.status,200);assert.deepEqual(empty.body.records,[]);
 assert.equal((await call(endpoint+'QA-D',{cookie})).status,403);
 assert.equal((await call(endpoint+'QA-A')).status,403);
 const dr='/api/v1/staff/deliveries?company=';
 assert.equal((await call(dr+'QA-A&project=p01')).status,403);
 assert.equal((await call(dr+'QA-A&project=p02',{cookie})).status,403);
 assert.equal((await call(dr+'QA-B&project=p01',{cookie})).status,403);
 assert.deepEqual((await call(dr+'QA-A&project=p01',{cookie})).body.records.map(r=>r.id),['da','db']);
 assert.deepEqual((await call(dr+'QA-A&project=p01&view=hoje',{cookie})).body.records.map(r=>r.id),['da']);
 assert.deepEqual((await call(dr+'QA-A&project=p01&view=atrasados',{cookie})).body.records.map(r=>r.id),['db']);
 const clientRoute='/api/v1/staff/clients?company=';
 const crmPage=await call(clientRoute+'QA-A',{cookie});
 assert.equal(crmPage.status,200);assert.equal(crmPage.body.records.length,30);assert.equal(crmPage.body.next,'c30');
 assert.deepEqual(Object.keys(crmPage.body.records[0]).sort(),['id','name','status','type']);
 assert.deepEqual((await call(clientRoute+'QA-A&after=c30',{cookie})).body.records.map(r=>r.id),['c31','c32']);
 assert.equal((await call(clientRoute+'QA-B',{cookie})).status,403);
 assert.equal((await call(clientRoute+'QA-D',{cookie})).status,403);
 assert.deepEqual((await call(clientRoute+'QA-C',{cookie})).body.records,[]);
 assert.equal((await call(clientRoute+'QA-A')).status,403);
 const portalPin='/pilot/portal/pin', clientPdf='/pilot/portal/client.pdf?link='+link;
 assert.equal((await call('/portal')).status,200);
 assert.equal((await call('/acompanhar/'+link)).status,200);
 assert.equal((await call('/os')).headers.location,'/entrar');
 assert.equal((await call('/os/projetos')).status,303);
 assert.equal((await call('/os',{cookie})).headers.location,'/os/projetos');
 const panel=await call('/os/projetos',{cookie});
 assert.equal(panel.status,200);
 assert.equal(panel.headers['cache-control'],'no-store');
 assert.match(panel.body,/Consulta de projetos ativos/);
 assert.match(page.body,/Abrir painel de Projetos/);
 assert.match((await call('/os/projetos.js')).headers['content-type'],/^text\/javascript/);
 assert.equal((await call('/os/hoje',{cookie})).status,404);
 assert.equal((await call('/os/projetos',{cookie,method:'POST'})).status,405);
 assert.equal((await call('/services/control-webhook',{method:'POST'})).status,404);
 assert.equal((await call('/oauth/google/callback')).status,404);
 assert.equal((await call('/pilot/sign-in',{body:{}})).status,404);
 assert.equal((await call('/health/ready')).status,503);
 assert.equal((await call('/os/clientes')).headers.location,'/entrar');
 assert.equal((await call('/os/clientes',{cookie})).status,200);
 assert.match((await call('/os/clientes',{cookie})).body,/Editar cliente/);
 assert.equal((await call('/api/v1/staff/client?company=QA-A&id=c01',{cookie})).status,403);
 assert.equal((await call(clientPdf,{cookie})).status,403);
 const portalLogin=await call(portalPin,{body:{link,pin}});
 assert.equal(portalLogin.status,200);
 const portalCookie=portalLogin.headers['set-cookie'][0].split(';')[0];
 assert.match(portalCookie,/^__Host-nextos_portal_pilot=/);
 assert.equal((await call(endpoint+'QA-A',{cookie:portalCookie})).status,403);
 assert.equal((await call(route,{cookie:portalCookie})).status,403);
 assert.equal((await call(clientRoute+'QA-A',{cookie:portalCookie})).status,403);
 assert.equal((await call('/os/projetos',{cookie:portalCookie})).headers.location,'/entrar');
 assert.equal((await call(clientPdf,{cookie:portalCookie})).body,fixture.toString());
 assert.equal((await call('/pilot/portal/production.pdf?link='+link,{cookie:portalCookie})).status,404);
 const secondLogin=await call(portalPin,{body:{link,pin}});
 assert.equal(secondLogin.status,200);
 const secondPortalCookie=secondLogin.headers['set-cookie'][0].split(';')[0];
 assert.notEqual(secondPortalCookie,portalCookie);
 const accessRoute='/pilot/portal/access?link='+link;
 const lookupHash=c=>createHash('sha256').update(c.slice(c.indexOf('=')+1)).digest('hex');
 assert.equal((await q('SELECT COUNT(*)::integer AS n FROM nextos_portal_pilot.portal_session WHERE session_hash=$1',[lookupHash(portalCookie)])).rows[0].n,1);
 assert.equal((await call('/pilot/portal/leave',{method:'POST',cookie:cookie+'; '+portalCookie})).status,200);
 assert.equal((await q('SELECT COUNT(*)::integer AS n FROM nextos_portal_pilot.portal_session WHERE session_hash=$1',[lookupHash(portalCookie)])).rows[0].n,0);
 assert.equal((await call(accessRoute,{cookie:portalCookie})).status,403);
 assert.equal((await call(accessRoute,{cookie:secondPortalCookie})).status,200);
 await q("UPDATE nextos_portal_pilot.portal_session SET expires_at=now()-interval '1 second' WHERE session_hash=$1",[lookupHash(secondPortalCookie)]);
 assert.equal((await call(accessRoute,{cookie:secondPortalCookie})).status,403);
 assert.equal((await call('/pilot/portal/leave',{method:'POST',cookie:portalCookie})).status,200);
 await q("TRUNCATE nextos_portal_pilot.pin_attempt");
 assert.equal((await call(route,{cookie})).status,200);
 assert.deepEqual(opened,['client-pdf']);
 if(portalDist){
  const {checkNativePortalInChromium}=await import('./original-finance-browser-qa.mjs');
  await checkNativePortalInChromium({origin,cert,chrome:process.env.NEXTOS_QA_ORIGINAL_CHROME,link,pin,identifier:portalIdentifier,fixture:fixture.toString(),
   setReleased:async approved=>{const updated=await q("UPDATE nextos_portal_pilot.file_binding SET approved=$1 WHERE link_hash=$2 AND audience='client'",[approved,linkHash]);assert.equal(updated.rowCount,1);}});
 }


 await click('sair','click');
 assert.match(nodes.mensagem.textContent,/Sessão encerrada/);
 assert.equal((await call('/pilot/staff/access?company=QA-A',{cookie:before})).status,403);
 assert.equal((await call(endpoint+'QA-A',{cookie:before})).status,403);
 assert.equal((await call(route,{cookie:before})).status,403);
 assert.equal((await call(clientRoute+'QA-A',{cookie:before})).status,403);
 assert.equal((await call('/os/projetos',{cookie:before})).headers.location,'/entrar');
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_auth.session')).rows[0].n,0);
 const audit=(await q('SELECT action,outcome,actor_ref,company_ref FROM nextos_privacy.auth_event')).rows;
 assert.equal(audit.length,12); // five existing events, five CRM reads/denials and one revoked CRM session
 assert.ok(!JSON.stringify(audit).includes(email));
 assert.ok(!JSON.stringify(audit).includes('Cliente teste'));
 assert.match(audit.find(e=>e.outcome==='allowed').actor_ref,/^[a-f0-9]{64}$/);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_privacy.staff_account_attempt')).rows[0].n,1);
 const loginCrm=await call('/pilot/staff/login',{body:{email:crmEmail,password:crmPassword}});
 assert.equal(loginCrm.status,200);
 const crmCookie=loginCrm.headers['set-cookie'][0].split(';')[0];
 const crmDetail=await call('/api/v1/staff/client?company=QA-A&id=c01',{cookie:crmCookie});
 assert.equal(crmDetail.status,200);assert.equal(crmDetail.body.revision,'1');assert.equal(crmDetail.body.data.email,'private@example.invalid');
 assert.equal(crmDetail.body.data.driveFolderId,undefined);
 assert.equal((await call('/api/v1/staff/client?company=QA-B&id=cb01',{cookie:crmCookie})).status,403);
 assert.equal((await call('/api/v1/staff/client?company=QA-A&id=c01',{cookie:portalCookie})).status,403);
 const command={companyId:'QA-A',clientId:'c01',revision:'1',commandId:randomUUID(),patch:{nome:'CRM nome corrigido'}};
 const saved=await call('/api/v1/staff/client/edit',{cookie:crmCookie,body:command});
 assert.equal(saved.status,200);assert.deepEqual(saved.body,{revision:'2',replayed:false});
 assert.deepEqual((await call('/api/v1/staff/client/edit',{cookie:crmCookie,body:command})).body,{revision:'2',replayed:true});
 assert.equal((await call('/api/v1/staff/client/edit',{cookie:crmCookie,body:{...command,commandId:randomUUID()}})).status,409);
 const persisted=(await q("SELECT payload FROM nextos_native.client WHERE company_id='QA-A' AND client_id='c01'")).rows[0].payload;
 assert.equal(persisted.nome,'CRM nome corrigido');assert.equal(persisted.driveFolderId,'original-drive');
 assert.equal(Object.hasOwn(persisted,"arquivado"),false);
 assert.equal((await call("/api/v1/staff/client?company=QA-A&id=c33",{cookie:crmCookie})).status,403);
 assert.equal((await call('/api/v1/staff/clients?company=QA-A',{cookie:crmCookie})).body.records[0].name,'CRM nome corrigido');
 const receipts=(await q('SELECT * FROM nextos_native.crm_command')).rows;
 assert.equal(receipts.length,1);
 for(const raw of ['CRM nome corrigido','private@example.invalid',crmPassword,crmCookie,'qa-crm'])assert.ok(!JSON.stringify(receipts).includes(raw));
 assert.equal((await call('/pilot/staff/logout',{method:'POST',cookie:crmCookie})).status,200);
 const opLogin=await call('/pilot/staff/login',{body:{email,password:pw}});
 assert.equal(opLogin.status,200);
 const opCookie=opLogin.headers['set-cookie'][0].split(';')[0];
 const opPath='/api/v1/native/authorized-data';
 const op=(body,cookie=opCookie)=>call(opPath,{cookie,body:{empresaId:'QA-A',...body}});
 const nativeMe=await call(opPath,{cookie:opCookie,body:{operation:'native_session'}});
 assert.equal(nativeMe.status,200);assert.equal(nativeMe.body.user.id,'qa-staff');assert.equal(nativeMe.body.user.role,'user');
 const nativeWorkspaces=await call(opPath,{cookie:opCookie,body:{operation:'native_workspaces'}});
 assert.equal(nativeWorkspaces.status,200);assert.deepEqual(nativeWorkspaces.body.workspaces.map(w=>w.empresaId),['QA-A']);
 const nativeProfile=await op({operation:'resolve_current_access'});
 assert.equal(nativeProfile.status,200);assert.equal(nativeProfile.body.allowed,true);assert.equal(nativeProfile.body.accessProfile.papel,'producao');assert.equal(nativeProfile.body.nativeAdmin,false);
 assert.equal((await op({operation:'resolve_current_access',empresaId:'QA-B'})).status,403);
 console.log('NEXTOS_ORIGINAL_UI_AUTH_BRIDGE_OK');
 const opList=await op({operation:'list_resources',resources:['Tarefa','CicloMensal','Contrato','Financeiro'],allow_partial:true});
 assert.equal(opList.status,200);
 assert.deepEqual(opList.body.resources.Tarefa.map(r=>r.id),['op-task']);
 assert.equal(opList.body.resources.Tarefa[0].orcamento,undefined);
 assert.equal(opList.body.resources.Contrato.length,1);
 assert.equal(opList.body.resources.Contrato[0].custo_interno,undefined);
 assert.equal(opList.body.errors.Financeiro.status,403);
 assert.equal((await op({operation:'list_resources',resources:['Tarefa'],empresaId:'QA-B'})).status,403);
 assert.equal((await op({operation:'list_resources',resources:['Tarefa']},portalCookie)).status,401);
 const opCommand={operation:'command',resource:'Tarefa',action:'update',id:'op-task',commandId:'native-task-qa-001',data:{status_manual_ativo:true,status:'concluida'}};
 const opSaved=await op(opCommand);
 assert.equal(opSaved.status,200);assert.equal(opSaved.body.record.concluida,true);assert.equal(opSaved.body.auditRecorded,true);
 assert.equal((await op(opCommand)).body.idempotentReplay,true);
 assert.equal((await op({...opCommand,data:{status_manual_ativo:true,status:'pendente'}})).status,409);
 assert.equal((await q("SELECT payload FROM nextos_native.operational_record WHERE record_id='op-task'")).rows[0].payload.status,'concluida');
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_native.operational_task_command')).rows[0].n,1);
 assert.equal((await call('/pilot/staff/logout',{method:'POST',cookie:opCookie})).status,200);
 const finLogin=await call('/pilot/staff/login',{body:{email:finEmail,password:finPassword}});
 assert.equal(finLogin.status,200);
 const finCookie=finLogin.headers['set-cookie'][0].split(';')[0];
 const settle={operation:'settle_financial',id:'op-invoice',commandId:'native-fin-qa-001',data:{valor:25,data_pagamento:'2026-12-14',metodo_pagamento:'pix'}};
 const paid=await op(settle,finCookie);
 assert.equal(paid.status,200,JSON.stringify(paid.body));assert.equal(paid.body.record.saldo_aberto,75);assert.equal(paid.body.settlement.baixa_tipo,'parcial');
 const replay=await op(settle,finCookie);assert.equal(replay.body.idempotentReplay,true);assert.equal(replay.body.settlement.id,paid.body.settlement.id);
 assert.equal((await op({...settle,data:{...settle.data,valor:26}},finCookie)).status,409);
 const final=await op({...settle,commandId:'native-fin-qa-002',data:{valor:75,data_pagamento:'2026-12-14',metodo_pagamento:'dinheiro'}},finCookie);
 assert.equal(final.status,200,JSON.stringify(final.body));assert.equal(final.body.record.status_pagamento,'pago');assert.equal(final.body.record.saldo_aberto,0);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_native.operational_finance_command')).rows[0].n,2);
 assert.equal((await q("SELECT revision::int AS n FROM nextos_native.operational_record WHERE record_id='op-invoice'")).rows[0].n,3);
 await assert.rejects(asRole('qa_operational').query("DELETE FROM nextos_native.operational_record WHERE record_id='op-invoice'"),e=>e.code==='42501');
 await assert.rejects(asRole('qa_operational').query("UPDATE nextos_native.operational_finance_gate SET settlement_ready=true"),e=>e.code==='42501');
 const reverse={operation:'reverse_financial',id:'op-invoice',commandId:'native-fin-reverse-001',data:{movementId:paid.body.settlement.id,data_estorno:'2026-12-14'}};
 const reversed=await op(reverse,finCookie);
 assert.equal(reversed.status,200,JSON.stringify(reversed.body));
 assert.equal(reversed.body.record.saldo_aberto,25);assert.equal(reversed.body.record.total_baixado,75);
 assert.equal(reversed.body.settlement.baixa_estorno_de_id,paid.body.settlement.id);
 assert.equal(reversed.body.settlement.natureza,'saida_avulsa');
 assert.equal((await op(reverse,finCookie)).body.idempotentReplay,true);
 assert.equal((await op({...reverse,commandId:'native-fin-reverse-002'},finCookie)).status,409);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_native.operational_finance_command')).rows[0].n,3);
 assert.equal((await q("SELECT revision::int AS n FROM nextos_native.operational_record WHERE record_id='op-invoice'")).rows[0].n,4);
 assert.equal((await q("SELECT payload->>'baixa_tipo' AS type FROM nextos_native.operational_record WHERE record_id=$1",[paid.body.settlement.id])).rows[0].type,'parcial');
 console.log('NEXTOS_NATIVE_FINANCE_REVERSAL_OK');
 const batchRow={id:'op-invoice-early',empresa_id:'QA-A',arquivado:false,registro_financeiro:'Conta anterior',natureza:'conta_receber',tipo_movimento:'entrada',status_pagamento:'pendente',total_previsto:100,total_baixado:0,saldo_aberto:100,data_vencimento:'2026-12-01'};
 await q("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES('QA-A','Financeiro',$1,$2::jsonb)",[batchRow.id,JSON.stringify(batchRow)]);
 const batch={operation:'settle_financial_batch',batchId:'native-fin-batch-001',date:'2026-12-14',accounts:[
  {id:'op-invoice',natureza:'conta_receber',saldo_aberto:25,data_vencimento:'2026-12-31'},
  {id:batchRow.id,natureza:'conta_receber',saldo_aberto:100,data_vencimento:'2026-12-01'}
 ],methods:[{method:'dinheiro',amount:50},{method:'pix',amount:75}]};
 const batchDone=await op(batch,finCookie);
 assert.equal(batchDone.status,200,JSON.stringify(batchDone.body));assert.equal(batchDone.body.summary.remainingCents,0);
 assert.deepEqual(batchDone.body.results.map(x=>[x.record.id,x.settlement.total_previsto,x.settlement.metodo_pagamento]),[[batchRow.id,50,'dinheiro'],[batchRow.id,50,'pix'],['op-invoice',25,'pix']]);
 assert.equal((await op(batch,finCookie)).body.idempotentReplay,true);
 assert.equal((await op({...batch,methods:[{method:'pix',amount:125}]},finCookie)).status,409);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_native.operational_finance_batch')).rows[0].n,1);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_native.operational_finance_command')).rows[0].n,6);
 console.log('NEXTOS_NATIVE_FINANCE_BATCH_OK');
 // Keep this fixture separate from the earlier list and CRM assertions.
 await q("UPDATE nextos_native.client SET payload=jsonb_set(payload,'{status}','\"ativo\"'::jsonb) WHERE company_id='QA-A' AND client_id='c01'");
 const scheduleContract={id:'auto-contract',empresa_id:'QA-A',nome_contrato:'Contrato automático',cliente_id:'c01',status_contrato:'ativo',arquivado:false,valor_mensal:100,tipo_valor:'total',numero_parcelas:1,data_inicio:'2026-12-14',data_fim:'2026-12-31',condicoes_pagamento:'Pagamento integral no vencimento ao final do contrato.',verba_anuncio:0};
 await q("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES('QA-A','Contrato',$1,$2::jsonb)",[scheduleContract.id,JSON.stringify(scheduleContract)]);
 const autoProfile={id:'crm-op-profile',empresa_id:'QA-A',user_id:'qa-crm',email_normalizado:crmEmail,nome:'Comercial QA',status:'ativo',arquivado:false,papel:'comercial',modulos_habilitados:['contratos'],categorias_responsabilidade:[]};
 await q('INSERT INTO nextos_native.operational_profile VALUES($1,$2,$3,$4::jsonb)',['QA-A','qa-crm',autoProfile.id,JSON.stringify(autoProfile)]);
 const autoLogin=await call('/pilot/staff/login',{body:{email:crmEmail,password:crmPassword}});
 assert.equal(autoLogin.status,200);
 const autoCookie=autoLogin.headers['set-cookie'][0].split(';')[0];
 const autoCmd={operation:'generate_contract_financial',contractId:scheduleContract.id,commandId:'native-contract-qa-001'};
 const auto=await op(autoCmd,autoCookie);assert.equal(auto.status,200,JSON.stringify(auto.body));assert.equal(auto.body.summary.created,1);
 assert.equal((await op(autoCmd,autoCookie)).body.idempotentReplay,true);
 const generated=(await q("SELECT payload FROM nextos_native.operational_record WHERE resource='Financeiro' AND payload->>'contrato_id'='auto-contract'")).rows;
 assert.equal(generated.length,1);assert.equal(generated[0].payload.data_vencimento,'2026-12-31');assert.equal(generated[0].payload.total_previsto,100);
 assert.equal((await call('/pilot/staff/logout',{method:'POST',cookie:autoCookie})).status,200);
 const recLogin=await call('/pilot/staff/login',{body:{email,password:pw}});
 assert.equal(recLogin.status,200);
 const recCookie=recLogin.headers['set-cookie'][0].split(';')[0];
 const recurrence={operation:'create_recurring_tasks',sourceTaskId:'op-task',commandId:'native-recurrence-qa-001',data:{frequency:'weekly',interval:1,start_date:'2027-01-04',end_date:'2027-01-11',weekdays:[1]}};
 assert.equal((await op(recurrence,recCookie)).status,409);
 await q("UPDATE nextos_native.operational_record SET payload=jsonb_set(payload-'orcamento','{tipo}','\"outro\"'::jsonb) WHERE record_id='op-task'");
 assert.equal((await op(recurrence,recCookie)).body.code,'OPERATIONAL_FIELD_REQUIRED');
 await q("UPDATE nextos_native.operational_record SET payload=payload||$1::jsonb WHERE record_id='op-task'",[JSON.stringify({prioridade:'normal',ciclo_mensal_id:'op-cycle'})]);
 const recurring=await op(recurrence,recCookie);assert.equal(recurring.status,200,JSON.stringify(recurring.body));assert.equal(recurring.body.summary.created,2);
 assert.deepEqual(recurring.body.records.map(x=>x.prazo),['2027-01-04','2027-01-11']);
 assert.equal((await op(recurrence,recCookie)).body.idempotentReplay,true);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_native.operational_automation_command')).rows[0].n,2);
 await assert.rejects(asRole('qa_operational').query('UPDATE nextos_native.operational_automation_gate SET recurrence_ready=true'),e=>e.code==='42501');
 assert.equal((await call('/pilot/staff/logout',{method:'POST',cookie:recCookie})).status,200);
 console.log('NEXTOS_NATIVE_AUTOMATION_OK');
 assert.equal((await call('/pilot/staff/logout',{method:'POST',cookie:finCookie})).status,200);
 console.log('NEXTOS_NATIVE_FINANCE_SETTLEMENT_OK');
 assert.deepEqual((await call('/auth/providers')).body,{providers:['google']});
 assert.equal((await call('/auth/start/apple',{method:'POST'})).status,404);
 assert.equal((await call('/auth/start/microsoft',{method:'POST'})).status,404);
 const socialStart=await call('/auth/start/google',{method:'POST'});
 assert.equal(socialStart.status,200);
 socialAuthorization=new URL(socialStart.body.authorizeUrl);
 const socialFlowCookie=socialStart.headers['set-cookie'][0].split(';')[0];
 const socialCallback='/auth/callback/google?'+new URLSearchParams({state:socialAuthorization.searchParams.get('state'),code:'fixture-social-code'});
 const socialDone=await call(socialCallback,{cookie:socialFlowCookie});
 assert.equal(socialDone.status,200);
 const socialStaffCookie=socialDone.headers['set-cookie'].find(s=>s.startsWith('__Host-nextos_staff=')).split(';')[0];
 assert.equal((await call('/pilot/staff/access?company=QA-A',{cookie:socialStaffCookie})).body.role,'commercial');
 assert.equal((await call(socialCallback,{cookie:socialFlowCookie})).status,401);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_auth.social_flow')).rows[0].n,0);
 await assert.rejects(asRole('qa_social_state').query('SELECT email FROM nextos_auth.identity'),e=>e.code==='42501');
 await assert.rejects(asRole('qa_social_federation').query("UPDATE nextos_auth.federated_identity SET enabled=true"),e=>e.code==='42501');
 assert.equal((await call('/pilot/staff/logout',{method:'POST',cookie:socialStaffCookie})).status,200);
 console.log('NEXTOS_NATIVE_SOCIAL_SQL_OK');
 if(process.env.NEXTOS_QA_CHROMIUM||process.env.NEXTOS_QA_PLAYWRIGHT){
  if(!process.env.NEXTOS_QA_CHROMIUM||!process.env.NEXTOS_QA_PLAYWRIGHT)throw Error('Provide both browser QA paths');
  const {checkStaffPanelInChromium}=await import('./staff-panel-browser-qa.mjs');
  await checkStaffPanelInChromium({origin,cert,email,password:pw,executablePath:process.env.NEXTOS_QA_CHROMIUM,
     playwrightPath:process.env.NEXTOS_QA_PLAYWRIGHT});
 }
 if(process.env.NEXTOS_QA_ORIGINAL_CHROME||process.env.NEXTOS_QA_ORIGINAL_UI_DIR){
  if(!process.env.NEXTOS_QA_ORIGINAL_CHROME||!process.env.NEXTOS_QA_ORIGINAL_UI_DIR)throw Error('Both original-browser QA settings required');
  const {checkOriginalFinanceInChromium,checkOriginalDeliveriesInChromium,checkOriginalOperationalReadsInChromium,checkOriginalProjectTaskLinkInChromium,checkOriginalInternalAgendaInChromium,checkOriginalPieceMetadataInChromium}=await import('./original-finance-browser-qa.mjs');
  const {loadNativeStaffUi}=await import('./native-staff-ui.mjs');
  for(const [id,title,nature,direction,value,due] of [
   ['ui-account-a','UI Conta A','conta_receber','entrada',100,'2026-12-01'],
   ['ui-account-b','UI Conta B','conta_receber','entrada',200,'2026-12-02'],
   ['ui-expense','UI Despesa','conta_pagar','saida',150,'2026-12-03']
  ]){
   const payload={id,empresa_id:'QA-A',registro_financeiro:title,descricao:title,arquivado:false,natureza:nature,tipo_movimento:direction,status_pagamento:'pendente',total_previsto:value,total_baixado:0,saldo_aberto:value,data_vencimento:due,origem_lancamento:'manual'};
   await q("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES('QA-A','Financeiro',$1,$2::jsonb)",[id,JSON.stringify(payload)]);
  }
  const uiLogin=await call('/pilot/staff/login',{body:{email:finEmail,password:finPassword}});
  assert.equal(uiLogin.status,200);
  const uiCookie=uiLogin.headers['set-cookie'][0].split(';')[0];
  const beforeBatch=(await q('SELECT count(*)::int AS n FROM nextos_native.operational_finance_batch')).rows[0].n;
  handler=await createUnifiedCandidate({...config,nativeStaffAssets:await loadNativeStaffUi({dist:process.env.NEXTOS_QA_ORIGINAL_UI_DIR})});
  assert.equal((await call('/os')).headers.location,'/os/');
  assert.match((await call('/os/hoje',{cookie:uiCookie})).headers['content-type'],/^text\/html/);
  assert.equal((await call('/os/push-worker.js')).headers['service-worker-allowed'],'/os/');
  assert.equal((await call('/nextos-ui/manifest.webmanifest')).headers['cache-control'],'no-store');
  assert.equal((await call('/os/unknown')).status,404);
  assert.equal((await call('/health/ready')).status,503);
  try{
   await checkOriginalFinanceInChromium({origin,cert,chrome:process.env.NEXTOS_QA_ORIGINAL_CHROME,cookie:uiCookie});
  }catch(error){
   const diagnostic=await q("SELECT record_id,revision::int,payload->>'status_pagamento' AS status,payload->>'saldo_aberto' AS balance FROM nextos_native.operational_record WHERE record_id IN ('ui-account-a','ui-account-b','ui-expense') ORDER BY record_id");
   console.error('ORIGINAL_UI_SYNTHETIC_LEDGER_DIAGNOSTIC',JSON.stringify(diagnostic.rows));
   throw error;
  }
  const checked=(await q("SELECT record_id,payload FROM nextos_native.operational_record WHERE record_id IN ('ui-account-a','ui-account-b','ui-expense') ORDER BY record_id")).rows;
  assert.deepEqual(checked.map(r=>[r.record_id,r.payload.saldo_aberto,r.payload.total_baixado]),[['ui-account-a',0,100],['ui-account-b',0,200],['ui-expense',150,0]]);
  assert.ok(['pendente','atrasado'].includes(checked[2].payload.status_pagamento));
  const receipts=(await q("SELECT payload FROM nextos_native.operational_record WHERE payload->>'financeiro_origem_id' IN ('ui-account-a','ui-account-b','ui-expense')")).rows.map(r=>r.payload);
  assert.equal(receipts.filter(r=>r.financeiro_origem_id==='ui-account-a').length,2);
  assert.equal(receipts.filter(r=>r.financeiro_origem_id==='ui-account-b').length,1);
  const expense=receipts.filter(r=>r.financeiro_origem_id==='ui-expense');
  assert.equal(expense.length,2);
  assert.equal(expense.find(r=>r.baixa_tipo==='estorno').baixa_estorno_de_id,expense.find(r=>r.baixa_tipo==='parcial').id);
  assert.equal((await q('SELECT count(*)::int AS n FROM nextos_native.operational_finance_batch')).rows[0].n,beforeBatch+1);
  assert.equal((await call('/pilot/staff/logout',{method:'POST',cookie:uiCookie})).status,200);
  console.log('NEXTOS_ORIGINAL_FINANCE_SQL_PERSISTENCE_OK');
  // In the original Entregáveis view exercise records that cannot appear
  // in the project-only read projection. Keep the nonmember tenant fixture.
  await q("UPDATE nextos_native.operational_profile SET payload=jsonb_set(payload,'{modulos_habilitados}', '[\"tarefas\",\"ciclos\",\"pecas\"]'::jsonb) WHERE profile_id='op-profile'");
  for(const [id,company,name,context] of [
   ['ui-piece-cycle','QA-A','QA Entrega de ciclo',{ciclo_mensal_id:'op-cycle'}],
   ['ui-piece-standalone','QA-A','QA Entrega avulsa',{}],
   ['ui-piece-other','QA-B','QA Entrega de outro tenant',{}],
  ]){
   const payload={id,empresa_id:company,nome_peca:name,tipo_de_peca:'reel',status_da_peca:'producao',arquivado:false,...context};
   await q('INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,$2,$3,$4::jsonb)',[company,'PecaConteudo',id,JSON.stringify(payload)]);
  }
  const deliveryLogin=await call('/pilot/staff/login',{body:{email,password:pw}});
  assert.equal(deliveryLogin.status,200);
  const deliveryCookie=deliveryLogin.headers['set-cookie'][0].split(';')[0];
  await checkOriginalDeliveriesInChromium({origin,cert,chrome:process.env.NEXTOS_QA_ORIGINAL_CHROME,cookie:deliveryCookie});
  assert.equal((await call('/pilot/staff/logout',{method:'POST',cookie:deliveryCookie})).status,200);
  // Dedicated admin fixture; no reuse of a real identity or production data.
  const opUiEmail='original-ui-admin@example.invalid',opUiPassword=randomBytes(24).toString('hex');
  await q("INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES('qa-original-ui-admin',$1,$2,true)",[opUiEmail,await hashPassword(opUiPassword)]);
  await q("INSERT INTO nextos_auth.membership VALUES ('qa-original-ui-admin','QA-A','admin',true)");
  const uiProfile={id:'original-ui-admin-profile',empresa_id:'QA-A',user_id:'qa-original-ui-admin',email_normalizado:opUiEmail,nome:'UI Responsavel',status:'ativo',arquivado:false,papel:'admin',modulos_habilitados:['clientes','contratos','projetos','tarefas','ciclos','pecas','roteiros_ia','catalogo'],categorias_responsabilidade:[]};
  await q('INSERT INTO nextos_native.operational_profile VALUES($1,$2,$3,$4::jsonb)',['QA-A','qa-original-ui-admin',uiProfile.id,JSON.stringify(uiProfile)]);
  for(const [id,company,name] of [['ui-crm-check','QA-A','UI CRM Cliente'],['ui-crm-other','QA-B','UI Outro Tenant']]){
   const c={id,empresa_id:company,nome:name,tipo_pessoa:'pf',status:'ativo',arquivado:false};
   await q('INSERT INTO nextos_native.client(company_id,client_id,payload) VALUES($1,$2,$3::jsonb)',[company,id,JSON.stringify(c)]);
   await q('INSERT INTO nextos_read_model.client_summary(company_id,client_id,display_name,person_type,status,archived) VALUES($1,$2,$3,\'pf\',\'ativo\',false)',[company,id,name]);
  }
  for(const [resource,id,company,fields] of [
   ['Contrato','ui-contract-check','QA-A',{nome_contrato:'UI Contrato Ativo',cliente_id:'ui-crm-check',status_contrato:'ativo',valor_mensal:100,tipo_valor:'mensal',data_inicio:'2026-12-01',data_fim:'2027-12-31'}],
   ['Projeto','ui-project-check','QA-A',{nome_projeto:'UI Projeto Ativo',cliente_id:'ui-crm-check',status:'planejamento',tipo_projeto:'servico_avulso',prazo:'2026-12-31'}],
   ['Tarefa','ui-task-check','QA-A',{titulo:'UI Tarefa Operacional',cliente_id:'ui-crm-check',projeto_id:'ui-project-check',tipo:'outro',status:'pendente',prioridade:'normal',responsavel_id:uiProfile.id,prazo:'2026-12-31'}],
   ['Agenda','ui-agenda-check','QA-A',{titulo:'UI Agenda Reuniao',cliente_id:'ui-crm-check',projeto_id:'ui-project-check',tarefa_id:'ui-task-check',responsavel_id:uiProfile.id,tipo:'reuniao',status:'agendado',data:'2026-12-31',hora_inicio:'09:00'}],
   ['Projeto','ui-project-other','QA-B',{nome_projeto:'UI Outro Tenant',cliente_id:'ui-crm-other',status:'planejamento'}],
   ['Contrato','ui-contract-other','QA-B',{nome_contrato:'UI Outro Tenant',cliente_id:'ui-crm-other',status_contrato:'ativo'}],
   ['Tarefa','ui-task-other','QA-B',{titulo:'UI Outro Tenant',cliente_id:'ui-crm-other',status:'pendente'}],
   ['Agenda','ui-agenda-other','QA-B',{titulo:'UI Outro Tenant',cliente_id:'ui-crm-other',data:'2026-12-31',hora_inicio:'09:00'}]
  ]){
   await q('INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,$2,$3,$4::jsonb)',[company,resource,id,JSON.stringify({id,empresa_id:company,arquivado:false,...fields})]);
  }
  const opUiLogin=await call('/pilot/staff/login',{body:{email:opUiEmail,password:opUiPassword}});
  assert.equal(opUiLogin.status,200);
  const opUiCookie=opUiLogin.headers['set-cookie'][0].split(';')[0];
  await checkOriginalOperationalReadsInChromium({origin,cert,chrome:process.env.NEXTOS_QA_ORIGINAL_CHROME,cookie:opUiCookie});
  // Exercise only the nominal project-task link on the throwaway database. Do
  // not loosen the generic Tarefa gate or reuse a real user against a fake API.
  const taskProjectId='ui-project-check',taskClientId='ui-crm-check',closedProjectId='ui-project-closed',otherProjectId='ui-project-other';
  const titles=['Vínculo Projeto Tarefa QA mobile','Vínculo Projeto Tarefa QA desktop'];
  const projectTaskLifecycleAuthorization={
   companyId:'QA-A',identityId:'qa-original-ui-admin',profileId:uiProfile.id,projectId:taskProjectId,
   profileDigest:(await q("SELECT encode(sha256(convert_to(payload::text,'UTF8')),'hex') AS digest FROM nextos_native.operational_profile WHERE company_id=$1 AND identity_id=$2",['QA-A','qa-original-ui-admin'])).rows[0].digest,
  };
  await q("INSERT INTO nextos_native.module_lifecycle_gate VALUES('QA-A','Tarefa',false)");
  await q("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES('QA-A','Projeto',$1,$2::jsonb)",[closedProjectId,JSON.stringify({
   id:closedProjectId,empresa_id:'QA-A',arquivado:false,nome_projeto:'UI Projeto encerrado',cliente_id:taskClientId,status:'concluido',
  })]);
  const standardHandler=handler;
  try{
   handler=await createUnifiedCandidate({...config,
    nativeStaffAssets:await loadNativeStaffUi({dist:process.env.NEXTOS_QA_ORIGINAL_UI_DIR}),
    operational:{...config.operational,projectTaskLifecycleAuthorization},
   });
   await checkOriginalProjectTaskLinkInChromium({origin,cert,chrome:process.env.NEXTOS_QA_ORIGINAL_CHROME,cookie:opUiCookie,
    projectId:taskProjectId,clientId:taskClientId,otherProjectId,closedProjectId,assigneeName:uiProfile.nome,titles,
   });
  }finally{handler=standardHandler;}
  const linked=(await q("SELECT record_id,company_id,payload FROM nextos_native.operational_record WHERE resource='Tarefa' AND payload->>'titulo'=ANY($1::text[])",[titles])).rows;
  assert.equal(linked.length,2);
  assert.deepEqual(linked.map(({payload})=>payload.titulo).sort(),[...titles].sort());
  for(const {company_id,payload} of linked){
   assert.equal(company_id,'QA-A');assert.equal(payload.projeto_id,taskProjectId);assert.equal(payload.cliente_id,taskClientId);
   assert.equal(payload.status,'pendente');assert.equal(payload.responsavel_id,uiProfile.id);
   assert.ok(!payload.ciclo_mensal_id);assert.ok(!payload.peca_conteudo_id);assert.ok(!payload.dependencias?.length);
  }
  assert.equal((await q("SELECT count(*)::int AS n FROM nextos_native.module_lifecycle_command WHERE company_id='QA-A' AND resource='Tarefa' AND action='create' AND actor_id='qa-original-ui-admin' AND record_id=ANY($1::text[]) AND command_id LIKE 'native_project_task:%'",[linked.map(r=>r.record_id)])).rows[0].n,2);
  assert.equal((await q("SELECT write_ready FROM nextos_native.module_lifecycle_gate WHERE company_id='QA-A' AND resource='Tarefa'")).rows[0].write_ready,false);
  console.log('NEXTOS_ORIGINAL_PROJECT_TASK_LINK_CHROMIUM_PG16_OK');
  const agendaTitle='Compromisso interno QA navegador',agendaDay=new Date().toISOString().slice(0,10);
  await q("INSERT INTO nextos_native.agenda_gate VALUES('QA-A',false)");
  try{
   handler=await createUnifiedCandidate({...config,
    nativeStaffAssets:await loadNativeStaffUi({dist:process.env.NEXTOS_QA_ORIGINAL_UI_DIR}),
    operational:{...config.operational,manualAgendaAuthorization:projectTaskLifecycleAuthorization},
   });
   await checkOriginalInternalAgendaInChromium({origin,cert,chrome:process.env.NEXTOS_QA_ORIGINAL_CHROME,cookie:opUiCookie,
    projectName:'UI Projeto Ativo',title:agendaTitle,day:agendaDay,
   });
   const rows=(await q("SELECT record_id,company_id,payload FROM nextos_native.operational_record WHERE payload->>'titulo'=$1",[agendaTitle])).rows;
   assert.equal(rows.length,1);
   const {record_id:agendaId,company_id:company,payload}=rows[0];
   assert.equal(company,'QA-A');assert.equal(payload.projeto_id,taskProjectId);assert.equal(payload.cliente_id,taskClientId);
   assert.equal(payload.responsavel_id,uiProfile.id);assert.equal(payload.data,agendaDay);
   assert.ok(!payload.ciclo_mensal_id&&!payload.tarefa_id&&!payload.peca_conteudo_id);
   assert.equal((await q("SELECT count(*)::int AS n FROM nextos_native.agenda_command WHERE company_id='QA-A' AND agenda_id=$1 AND action='create' AND command_id LIKE 'native_manual_agenda:%'",[agendaId])).rows[0].n,1);
   assert.equal((await q("SELECT count(*)::int AS n FROM nextos_native.calendar_sync_job WHERE company_id='QA-A' AND agenda_id=$1",[agendaId])).rows[0].n,0);
   assert.equal((await q("SELECT write_ready FROM nextos_native.agenda_gate WHERE company_id='QA-A'")).rows[0].write_ready,false);
   console.log('NEXTOS_ORIGINAL_INTERNAL_AGENDA_CHROMIUM_PG16_OK');
  }finally{
   handler=standardHandler;
   await q("DELETE FROM nextos_native.agenda_gate WHERE company_id='QA-A' AND NOT write_ready");
  }
  // Scope the signed edit only to this synthetic project piece in the disposable cluster.
  await q(await readFile(new URL('./native-project-piece-metadata-schema.sql',import.meta.url),'utf8'));
  await q(`GRANT SELECT ON nextos_native.project_piece_metadata_gate,nextos_native.project_piece_metadata_event TO qa_operational;
   GRANT INSERT(company_id,command_id,actor_id,piece_id,fingerprint,revision,title_changed,caption_changed) ON nextos_native.project_piece_metadata_event TO qa_operational;
   INSERT INTO nextos_native.project_piece_metadata_gate VALUES ('QA-A',true)`);
  const uiPieceId='ui-piece-signed',uiPieceName='QA Entrega nominal';
  const initial={title:'QA tema original',caption:'QA legenda original'};
  const updated={title:'QA tema atualizado',caption:'QA legenda atualizada'};
  const pieceFixture={id:uiPieceId,empresa_id:'QA-A',nome_peca:uiPieceName,cliente_id:taskClientId,projeto_id:taskProjectId,responsavel_id:uiProfile.id,
   tipo_de_peca:'reel',status_da_peca:'producao',arquivado:false,publicado:false,tema_titulo:initial.title,legenda_pronta:initial.caption};
  await q("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES('QA-A','PecaConteudo',$1,$2::jsonb)",[uiPieceId,JSON.stringify(pieceFixture)]);
  const {openNativeOperationalPolicy,projectPieceMetadataOperation}=await import('./native-operational-policy.mjs');
  const {privateKey:pieceKey,publicKey:pieceVerify}=generateKeyPairSync('ed25519');
  const startsAt=Math.floor(Date.now()/1000)-10,pieceOrigin='https://www.nextflowss.com',pieceDatabase='nextos_migration_p0_20261216';
  const {projectId:ignoredFixtureProject,...pieceNomination}=projectTaskLifecycleAuthorization;
  assert.equal(ignoredFixtureProject,taskProjectId);
  const policyBytes=Buffer.from(JSON.stringify({version:1,origin:pieceOrigin,database:pieceDatabase,startsAt,expiresAt:startsAt+900,
   grants:[{...pieceNomination,role:'admin',operation:projectPieceMetadataOperation,pieceId:uiPieceId}]}));
  const operationalPolicy=openNativeOperationalPolicy({origin:pieceOrigin,database:pieceDatabase,verifyKey:pieceVerify.export({format:'pem',type:'spki'}).toString(),
   envelope:{payload:policyBytes.toString('base64url'),signature:sign(null,Buffer.concat([Buffer.from('nextos.native-operational-policy.v1\0'),policyBytes]),pieceKey).toString('base64url')}});
  try{
   handler=await createUnifiedCandidate({...config,nativeStaffAssets:await loadNativeStaffUi({dist:process.env.NEXTOS_QA_ORIGINAL_UI_DIR}),
    operational:{...config.operational,operationalPolicy}});
   await checkOriginalPieceMetadataInChromium({origin,cert,chrome:process.env.NEXTOS_QA_ORIGINAL_CHROME,cookie:opUiCookie,pieceName:uiPieceName,
    initial,updated,projectId:taskProjectId});
   const check=(await q("SELECT payload,revision::int FROM nextos_native.operational_record WHERE company_id='QA-A' AND resource='PecaConteudo' AND record_id=$1",[uiPieceId])).rows[0];
   assert.equal(check.revision,2);
   assert.deepEqual(check.payload,{...pieceFixture,tema_titulo:updated.title,legenda_pronta:updated.caption,updated_date:check.payload.updated_date});
   assert.equal((await q("SELECT count(*)::int AS n FROM nextos_native.project_piece_metadata_event WHERE company_id='QA-A' AND piece_id=$1 AND actor_id='qa-original-ui-admin'",[uiPieceId])).rows[0].n,1);
   const concurrent=await Promise.all(['QA concorrente A','QA concorrente B'].map((title,i)=>op({
    operation:'update_project_piece_metadata',id:uiPieceId,expectedRevision:'2',commandId:'qa-ui-piece-race-'+i,data:{tema_titulo:title},
   },opUiCookie)));
   assert.deepEqual(concurrent.map(response=>response.status).sort(),[200,409]);
   assert.equal(concurrent.find(response=>response.status===409).body.code,'PIECE_REVISION_CHANGED');
   const afterRace=(await q("SELECT revision::int FROM nextos_native.operational_record WHERE company_id='QA-A' AND resource='PecaConteudo' AND record_id=$1",[uiPieceId])).rows[0];
   assert.equal(afterRace.revision,3);
   assert.equal((await q("SELECT count(*)::int AS n FROM nextos_native.project_piece_metadata_event WHERE company_id='QA-A' AND piece_id=$1",[uiPieceId])).rows[0].n,2);
   await assert.rejects(asRole('qa_operational').query('UPDATE nextos_native.project_piece_metadata_gate SET write_ready=false'),e=>e.code==='42501');
   await assert.rejects(asRole('qa_operational').query('DELETE FROM nextos_native.project_piece_metadata_event'),e=>e.code==='42501');
  }finally{handler=standardHandler;}
  assert.equal((await call('/pilot/staff/logout',{method:'POST',cookie:opUiCookie})).status,200);
 }
 // Exercise the workers under separate nonlogin, nonowner roles in the
 // disposable PostgreSQL cluster. No production grant or provider call.
 await q("CREATE ROLE nextos_scheduler NOLOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS; CREATE ROLE nextos_drive_worker NOLOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS");
 await q(await readFile(new URL('./native-worker-role-grants.sql',import.meta.url),'utf8'));
 for(const role of ['nextos_scheduler','nextos_drive_worker']){
  await assert.rejects(asRole(role).query('SELECT password_hash FROM nextos_auth.identity'),e=>e.code==='42501');
  await assert.rejects(asRole(role).query('UPDATE nextos_native.daily_maintenance_gate SET enabled=true'),e=>e.code==='42501');
  await assert.rejects(asRole(role).query('UPDATE nextos_native.cycle_drive_gate SET enabled=true'),e=>e.code==='42501');
  await assert.rejects(asRole(role).query('DELETE FROM nextos_native.operational_record'),e=>e.code==='42501');
  await assert.rejects(asRole(role).query('UPDATE nextos_native.operational_company SET payload=payload'),e=>e.code==='42501');
 }
 await assert.rejects(asRole('nextos_drive_worker').query('INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES ($1,$2,$3,$4)', ['x','Tarefa','x','{}']),e=>e.code==='42501');
 const {exerciseNativeMaintenance}=await import('./native-maintenance-qa.mjs');
 await exerciseNativeMaintenance({query:q,withTransaction:async fn=>{
  const c=await db.connect();
  try{await c.query('BEGIN');await c.query('SET LOCAL ROLE nextos_scheduler');const r=await fn(c);await c.query('COMMIT');return r;}
  catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 }});
 console.log('NEXTOS_ORIGINAL_DAILY_MAINTENANCE_PG16_OK');
 const {exerciseCycleDrive}=await import('./native-cycle-drive-qa.mjs');
 await exerciseCycleDrive({query:q,withConnection:async fn=>{
  const c=await db.connect();
  try{await c.query('SET ROLE nextos_drive_worker');return await fn(c);}finally{try{await c.query('RESET ROLE');c.release();}catch(e){c.release(true);throw e;}}
 }});
 console.log('NEXTOS_CYCLE_DRIVE_QUEUE_PG16_OK');
 console.log('NEXTOS_WORKER_ROLE_BOUNDARIES_PG16_OK');
 await q("INSERT INTO nextos_native.agenda_gate VALUES('QA-A',true)");
 const agendaLogin=await call('/pilot/staff/login',{body:{email,password:pw}});
 assert.equal(agendaLogin.status,200);
 const agendaCookie=agendaLogin.headers['set-cookie'][0].split(';')[0];
 const agendaCommand={operation:'command',resource:'Agenda',action:'create',commandId:'native-agenda-qa-001',data:{titulo:'Agenda nativa QA',tipo:'reuniao',ciclo_mensal_id:'op-cycle',responsavel_id:'op-profile',data:'2026-12-28',hora_inicio:'09:00',hora_fim:'10:00',status:'agendado'}};
 const agendaResult=await op(agendaCommand,agendaCookie);
 assert.equal(agendaResult.status,200,JSON.stringify(agendaResult.body));assert.equal(agendaResult.body.googleSync.queued,true);assert.equal(agendaResult.body.googleSync.synced,false);
 const agendaId=agendaResult.body.record.id;
 assert.equal((await op(agendaCommand,agendaCookie)).body.idempotentReplay,true);
 const editAgenda={operation:'command',resource:'Agenda',action:'update',id:agendaId,commandId:'native-agenda-qa-002',data:{hora_inicio:'10:00',hora_fim:'11:00'}};
 assert.equal((await op(editAgenda,agendaCookie)).status,200);
 assert.equal((await op({operation:'command',resource:'Agenda',action:'archive',id:agendaId,commandId:'native-agenda-qa-003',reason:'QA'},agendaCookie)).status,200);
 assert.equal((await op({operation:'command',resource:'Agenda',action:'restore',id:agendaId,commandId:'native-agenda-qa-004'},agendaCookie)).status,200);
 assert.deepEqual((await q('SELECT revision::int AS revision,status FROM nextos_native.calendar_sync_job WHERE company_id=$1 AND agenda_id=$2',['QA-A',agendaId])).rows,[{revision:4,status:'pending'}]);
 assert.equal((await op({operation:'get_record',resource:'Agenda',id:agendaId},agendaCookie)).body.record.hora_inicio,'10:00');
 assert.equal((await call('/pilot/staff/logout',{method:'POST',cookie:agendaCookie})).status,200);
 console.log('NEXTOS_NATIVE_AGENDA_COMMANDS_PG16_OK');
 // Verify CRM lifecycle on isolated PG16 under the restricted operational role.
 await q("UPDATE nextos_native.operational_profile SET payload=jsonb_set(payload,'{modulos_habilitados}','[\"contratos\",\"clientes\"]'::jsonb) WHERE profile_id='crm-op-profile'");
 const lifecycleLogin=await call('/pilot/staff/login',{body:{email:crmEmail,password:crmPassword}});
 assert.equal(lifecycleLogin.status,200);
 const lifecycleCookie=lifecycleLogin.headers['set-cookie'][0].split(';')[0];
 const lifecycle={operation:'command',resource:'Cliente',action:'create',commandId:'crm-life-qa-001',data:{nome:'Cadastro nativo QA',tipo_pessoa:'pf',status:'lead'}};
 const concurrent=await Promise.all([op(lifecycle,lifecycleCookie),op(lifecycle,lifecycleCookie)]);
 for(const result of concurrent)assert.equal(result.status,200,JSON.stringify(result.body));
 assert.deepEqual(concurrent.map(result=>Boolean(result.body.idempotentReplay)).sort(),[false,true]);
 const newClient=concurrent.find(result=>result.body.idempotentReplay!==true);
 assert.equal(concurrent[0].body.record.id,concurrent[1].body.record.id);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_native.crm_lifecycle_command WHERE company_id=$1 AND command_id=$2',['QA-A',lifecycle.commandId])).rows[0].n,1);
 assert.equal((await op(lifecycle,lifecycleCookie)).body.idempotentReplay,true);
 const newId=newClient.body.record.id;
 const getClient=()=>op({operation:'get_record',resource:'Cliente',id:newId},lifecycleCookie);
 const version=(await getClient()).body.record.native_revision;
 assert.equal(version,'1');
 const update={...lifecycle,action:'update',id:newId,commandId:'crm-life-qa-002',expectedRevision:version,data:{nome:'Cadastro atualizado QA'}};
 const renamed=await op(update,lifecycleCookie);
 assert.equal(renamed.status,200,JSON.stringify(renamed.body));
 const secondTab=await op({...update,commandId:'crm-life-qa-stale-tab',data:{nome:'Cadastro obsoleto QA'}},lifecycleCookie);
 assert.equal(secondTab.status,409,JSON.stringify(secondTab.body));assert.equal(secondTab.body.code,'CRM_VERSION_CONFLICT');
 assert.equal((await op(update,lifecycleCookie)).body.idempotentReplay,true);
 assert.equal((await getClient()).body.record.native_revision,'2');
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_native.crm_lifecycle_command WHERE company_id=$1 AND client_id=$2',['QA-A',newId])).rows[0].n,2);
 assert.equal((await op({operation:'command',resource:'Cliente',action:'archive',id:newId,commandId:'crm-life-qa-003'},lifecycleCookie)).status,403);
 assert.deepEqual((await q('SELECT display_name,archived FROM nextos_read_model.client_summary WHERE company_id=$1 AND client_id=$2',['QA-A',newId])).rows,[{display_name:'Cadastro atualizado QA',archived:false}]);
 assert.equal((await call('/pilot/staff/logout',{method:'POST',cookie:lifecycleCookie})).status,200);
 console.log('NEXTOS_NATIVE_CRM_LIFECYCLE_PG16_OK');
 await q("INSERT INTO nextos_native.module_lifecycle_gate VALUES('QA-A','Contrato',true)");
 const draftLogin=await call('/pilot/staff/login',{body:{email:crmEmail,password:crmPassword}});
 assert.equal(draftLogin.status,200);
 const draftCookie=draftLogin.headers['set-cookie'][0].split(';')[0];
 const draft={operation:'command',resource:'Contrato',action:'create',commandId:'native-contract-draft-qa-01',data:{nome_contrato:'Contrato nativo QA',cliente_id:newId,status_contrato:'proposta',valor_mensal:100}};
 const draftResult=await op(draft,draftCookie);assert.equal(draftResult.status,200,JSON.stringify(draftResult.body));
 assert.equal((await op(draft,draftCookie)).body.idempotentReplay,true);
 assert.equal((await op({...draft,action:'update',id:draftResult.body.record.id,commandId:'native-contract-draft-qa-02',data:{observacoes:'QA revisado'}},draftCookie)).status,200);
 assert.equal((await op({...draft,action:'update',id:draftResult.body.record.id,commandId:'native-contract-draft-qa-03',data:{status_contrato:'ativo'}},draftCookie)).status,409);
 assert.equal((await call('/pilot/staff/logout',{method:'POST',cookie:draftCookie})).status,200);
 console.log('NEXTOS_NATIVE_CONTRACT_DRAFT_PG16_OK');
 // Confirm the original project completion and internal expense on the actual
 // restricted PostgreSQL role, not a mocked Financeiro entity.
 const completionEmail='project-completion-qa@example.invalid',completionPassword=randomBytes(24).toString('hex'),completionActor='qa-project-admin';
 await q('INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES($1,$2,$3,true)',[completionActor,completionEmail,await hashPassword(completionPassword)]);
 await q('INSERT INTO nextos_auth.membership VALUES($1,$2,$3,true)',[completionActor,'QA-A','admin']);
 const completionProfile={id:'qa-project-admin-profile',empresa_id:'QA-A',user_id:completionActor,email_normalizado:completionEmail,nome:'Admin Projeto QA',status:'ativo',arquivado:false,papel:'admin',modulos_habilitados:['clientes','contratos','projetos','tarefas','ciclos','pecas','roteiros_ia','catalogo'],categorias_responsabilidade:[]};
 await q('INSERT INTO nextos_native.operational_profile VALUES($1,$2,$3,$4::jsonb)',['QA-A',completionActor,completionProfile.id,JSON.stringify(completionProfile)]);
 await q("INSERT INTO nextos_native.module_lifecycle_gate VALUES('QA-A','Projeto',true)");
 const completionLogin=await call('/pilot/staff/login',{body:{email:completionEmail,password:completionPassword}});
 assert.equal(completionLogin.status,200);
 const completionCookie=completionLogin.headers['set-cookie'][0].split(';')[0];
 const createProject={operation:'command',resource:'Projeto',action:'create',commandId:'qa-project-completion-01',data:{nome_projeto:'Projeto custo QA',cliente_id:newId,responsavel_id:completionProfile.id,status:'planejamento',custo_interno:49.25,prazo:'2027-01-05'}};
 const projectCreated=await op(createProject,completionCookie);assert.equal(projectCreated.status,200,JSON.stringify(projectCreated.body));
 const completedId=projectCreated.body.record.id;
 const complete={operation:'command',resource:'Projeto',action:'update',id:completedId,commandId:'qa-project-completion-02',expectedRevision:'1',data:{status:'concluido'}};
 assert.equal((await op(complete,completionCookie)).status,409);
 await q("INSERT INTO nextos_native.project_completion_gate VALUES('QA-A',true)");
 if(process.env.NEXTOS_QA_ORIGINAL_CHROME&&process.env.NEXTOS_QA_ORIGINAL_UI_DIR){
  const {checkOriginalProjectCompletionInChromium}=await import('./original-finance-browser-qa.mjs');
  const scope={origin,cert,chrome:process.env.NEXTOS_QA_ORIGINAL_CHROME,cookie:completionCookie};
  const browserProject=await op({...createProject,commandId:'qa-project-browser-01',data:{...createProject.data,nome_projeto:'Projeto concorrente QA',custo_interno:0}},completionCookie);
  assert.equal(browserProject.status,200,JSON.stringify(browserProject.body));
  const projectId=browserProject.body.record.id;
  await checkOriginalProjectCompletionInChromium({...scope,projectId,concurrentUpdate:async()=>{
   const update=await op({operation:'command',resource:'Projeto',action:'update',id:projectId,commandId:'qa-project-browser-02',data:{custo_interno:178.25}},completionCookie);
   assert.equal(update.status,200,JSON.stringify(update.body));
  },verifyRejected:async()=>{
   const persisted=(await q("SELECT payload FROM nextos_native.operational_record WHERE company_id='QA-A' AND resource='Projeto' AND record_id=$1",[projectId])).rows[0].payload;
   assert.equal(persisted.status,'planejamento');assert.equal(persisted.custo_interno,178.25);
   assert.equal((await q('SELECT count(*)::int AS n FROM nextos_native.project_completion_receipt WHERE project_id=$1',[projectId])).rows[0].n,0);
   assert.equal((await q("SELECT count(*)::int AS n FROM nextos_native.operational_record WHERE resource='Financeiro' AND payload->>'projeto_id'=$1",[projectId])).rows[0].n,0);
  }});
  const movements=(await q("SELECT payload FROM nextos_native.operational_record WHERE company_id='QA-A' AND resource='Financeiro' AND payload->>'projeto_id'=$1",[projectId])).rows;
  assert.deepEqual(movements.map(r=>r.payload.total_previsto),[178.25]);
  assert.deepEqual((await q('SELECT cost_cents::int AS cents,movement_id FROM nextos_native.project_completion_receipt WHERE project_id=$1',[projectId])).rows,[{cents:17825,movement_id:movements[0].payload.id}]);
  console.log('NEXTOS_ORIGINAL_PROJECT_STALE_FORM_CHROMIUM_PG16_OK');
 }
 const completed=await op(complete,completionCookie);assert.equal(completed.status,200,JSON.stringify(completed.body));
 assert.equal((await op(complete,completionCookie)).body.idempotentReplay,true);
 const costRows=(await q("SELECT payload FROM nextos_native.operational_record WHERE company_id='QA-A' AND resource='Financeiro' AND payload->>'projeto_id'=$1",[completedId])).rows;
 assert.equal(costRows.length,1);assert.equal(costRows[0].payload.total_previsto,49.25);
 assert.equal((await q('SELECT cost_cents::int AS n FROM nextos_native.project_completion_receipt WHERE project_id=$1',[completedId])).rows[0].n,4925);
 assert.equal((await q('SELECT status FROM nextos_read_model.project WHERE project_id=$1',[completedId])).rows[0].status,'concluido');
 const zeroProject=await op({...createProject,commandId:'qa-project-completion-03',data:{...createProject.data,nome_projeto:'Projeto legado QA',custo_interno:0}},completionCookie);
 assert.equal(zeroProject.status,200,JSON.stringify(zeroProject.body));
 const zeroId=zeroProject.body.record.id;
 const retained={...costRows[0].payload,id:'qa-project-legacy-movement',projeto_id:zeroId,chave_idempotencia:'custo-interno:projeto:'+zeroId};
 await q("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES('QA-A','Financeiro',$1,$2::jsonb)",[retained.id,JSON.stringify(retained)]);
 const blockedZero=await op({...complete,id:zeroId,commandId:'qa-project-completion-04'},completionCookie);
 assert.equal(blockedZero.status,409,JSON.stringify(blockedZero.body));assert.equal(blockedZero.body.code,'PROJECT_COST_RECONCILIATION_REQUIRED');
 assert.equal((await q('SELECT status FROM nextos_read_model.project WHERE project_id=$1',[zeroId])).rows[0].status,'planejamento');
 assert.deepEqual((await q("SELECT payload FROM nextos_native.operational_record WHERE company_id='QA-A' AND resource='Financeiro' AND record_id=$1",[retained.id])).rows[0].payload,retained);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_native.project_completion_receipt WHERE project_id=$1',[zeroId])).rows[0].n,0);
 console.log('NEXTOS_PROJECT_ZERO_COST_LEGACY_CONFLICT_PG16_OK');
 assert.equal((await call('/pilot/staff/logout',{method:'POST',cookie:completionCookie})).status,200);
 await assert.rejects(asRole('qa_operational').query('UPDATE nextos_native.project_completion_gate SET write_ready=true'),e=>e.code==='42501');
 console.log('NEXTOS_NATIVE_PROJECT_COMPLETION_COST_PG16_OK');

 const {exerciseCalendarQueue}=await import('./native-calendar-qa.mjs');
 await q('CREATE ROLE nextos_calendar_worker NOLOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS');
  await q(await readFile(new URL('./native-calendar-worker-grants.sql',import.meta.url),'utf8'));
  for(const denied of [
   'SELECT password_hash FROM nextos_auth.identity',
   'SELECT payload FROM nextos_native.operational_record',
   'SELECT payload FROM nextos_native.operational_company',
   'UPDATE nextos_native.agenda_gate SET write_ready=true',
   'UPDATE nextos_native.calendar_sync_gate SET enabled=true',
   'UPDATE nextos_native.calendar_sync_job SET revision=revision',
   'DELETE FROM nextos_native.calendar_sync_job',
   'UPDATE nextos_native.operational_record SET payload=payload'
  ])await assert.rejects(asRole('nextos_calendar_worker').query(denied),e=>e.code==='42501');
  assert.equal((await asRole('nextos_calendar_worker').query("SELECT count(*)::int AS n FROM nextos_native.calendar_agenda_source WHERE resource<>'Agenda'")).rows[0].n,0);
  await exerciseCalendarQueue({query:q,withConnection:async fn=>{
   const dbClient=await db.connect();
   try{await dbClient.query('SET ROLE nextos_calendar_worker');return await fn(dbClient);}finally{try{await dbClient.query('RESET ROLE');dbClient.release();}catch(e){dbClient.release(true);throw e;}}
  }});
 console.log('NEXTOS_NATIVE_CALENDAR_QUEUE_PG16_OK');
 // Separate pristine database within this throwaway cluster, never the
 // populated integration-test database or a production installation.
 await q('CREATE DATABASE nextos_migration_bootstrap_qa');
 const isolated=new pg.Client({host:'127.0.0.1',port:portNumber,database:'nextos_migration_bootstrap_qa',user:'nextos_qa_owner',password:(await readFile(secretFile,'utf8')).trim(),connectionTimeoutMillis:3000,statement_timeout:3000});
 try{
  await isolated.connect();
  for(const f of ['schema','staff-projects-schema','staff-clients-schema','native-crm-schema','native-crm-lifecycle-schema','staff-deliveries-schema','native-operational-schema','native-module-lifecycle-schema','native-project-completion-schema','native-push-schema','native-finance-schema','native-automation-schema','native-daily-scheduler-schema','native-maintenance-schema'])await isolated.query(await readFile(new URL('./'+f+'.sql',import.meta.url),'utf8'));
  const {exerciseOperationalBootstrap}=await import('./native-operational-bootstrap-qa.mjs');
  await exerciseOperationalBootstrap(isolated);
 }finally{await isolated.end().catch(()=>{});}
 console.log('NEXTOS_CANONICAL_BOOTSTRAP_PG16_OK');
 await exerciseNativeDriveVault(q,asRole('qa_drive_vault'));
 console.log('NEXTOS_DRIVE_CONSENT_VAULT_PG16_OK');
 await exerciseGoogleStaffEnrollment(q,asRole);
 console.log('NEXTOS_GOOGLE_STAFF_ENROLLMENT_SQL_PG16_OK');
 await q(await readFile(new URL('./native-staff-enrollment-flow-upgrade.sql',import.meta.url),'utf8'));
 await q("INSERT INTO nextos_auth.identity(id,email,enabled) VALUES ('enroll-ui','enroll-ui@example.invalid',true)");
 await q("INSERT INTO nextos_auth.membership VALUES ('enroll-ui','QA-A','operations',true)");
 await q(await readFile(new URL('./native-staff-invitation-issuer-schema.sql',import.meta.url),'utf8'));
 await q(`CREATE ROLE qa_google_invite_issuer NOLOGIN;
  GRANT USAGE ON SCHEMA nextos_auth TO qa_google_invite_issuer;
  GRANT EXECUTE ON FUNCTION nextos_auth.issue_google_staff_invitation(text,text,text,uuid),
   nextos_auth.revoke_google_staff_invitation(text,uuid) TO qa_google_invite_issuer;`);
 let deliveredInvite, declineDelivery=true;
 const issuer=createGoogleStaffInvitationIssuer({pool:asRole('qa_google_invite_issuer'),async deliver(item){
  if(declineDelivery)return false;
  assert.equal(deliveredInvite,undefined);deliveredInvite=item.code;return true;
 }});
 const recipient={identity:'enroll-ui',company:'QA-A'};
 assert.deepEqual(await issuer.issue(recipient),{status:'denied'});
 await q("INSERT INTO nextos_auth.google_invitation_issuance_scope VALUES('enroll-ui','QA-A',true)");
 assert.deepEqual(await issuer.issue({...recipient,company:'QA-B'}),{status:'denied'});
 await assert.rejects(asRole('qa_google_invite_issuer').query('SELECT token_hash FROM nextos_auth.google_staff_invitation'),e=>e.code==='42501');
 await assert.rejects(asRole('qa_google_enroll').query("SELECT nextos_auth.issue_google_staff_invitation('enroll-ui','QA-A',repeat('a',64),gen_random_uuid())"),e=>e.code==='42501');
 const failed=await issuer.issue(recipient);
 assert.equal(failed.status,'delivery_unconfirmed_revoked');
 assert.equal((await q('SELECT revoked_at IS NOT NULL AS revoked FROM nextos_auth.google_staff_invitation WHERE receipt_id=$1',[failed.receipt])).rows[0].revoked,true);
 declineDelivery=false;
 const outcomes=await Promise.all([issuer.issue(recipient),issuer.issue(recipient)]);
 assert.deepEqual(outcomes.map(x=>x.status).sort(),['delivered','denied']);
 const issued=outcomes.find(x=>x.status==='delivered');
 assert.equal(await issuer.revoke({company:'QA-B',receipt:issued.receipt}),false);
 const inviteSecret=deliveredInvite.split('.')[1];
 assert.equal((await q('SELECT token_hash FROM nextos_auth.google_staff_invitation WHERE receipt_id=$1',[issued.receipt])).rows[0].token_hash,
  createHash('sha256').update(inviteSecret).digest('hex'));
 console.log('NEXTOS_GOOGLE_STAFF_INVITATION_ISSUER_PG16_OK');
 const firstUrl='/auth/first-access/google';
 assert.equal((await call(firstUrl,{body:{invitation:'QA-A.'+inviteSecret}})).status,404);
 handler=await createUnifiedCandidate({...config,social:{...social,enrollmentPool:asRole('qa_google_enroll')}});
 assert.deepEqual((await call('/auth/providers')).body,{providers:['google'],firstAccess:true});
 providerSubject='fixture-new-google-user';
 const launch=async(path,opts)=>{
  const start=await call(path,opts);
  assert.equal(start.status,200);
  socialAuthorization=new URL(start.body.authorizeUrl);
  assert.ok(!socialAuthorization.href.includes(inviteSecret));
  const flowCookie=start.headers['set-cookie'][0].split(';')[0];
  const callback='/auth/callback/google?'+new URLSearchParams({state:socialAuthorization.searchParams.get('state'),code:'fixture-social-code'});
  return {flowCookie,callback};
 };
 const requestInvite={body:{invitation:'QA-A.'+inviteSecret}};
 let first=await launch(firstUrl,requestInvite);
 assert.equal(socialAuthorization.searchParams.get('scope'),'openid email');
 enrollmentClaims={email:'enroll-ui@example.invalid',email_verified:false};
 assert.equal((await call(first.callback,{cookie:first.flowCookie})).status,401);
 first=await launch(firstUrl,requestInvite);
 enrollmentClaims.email_verified=true;
 assert.equal((await call(first.callback)).status,401);
 const redeemed=await call(first.callback,{cookie:first.flowCookie});
 assert.equal(redeemed.status,200);
 assert.match(redeemed.body,/Conta vinculada/);
 assert.ok(redeemed.headers['set-cookie'].every(v=>!v.startsWith('__Host-nextos_staff=')));
 assert.equal((await call(first.callback,{cookie:first.flowCookie})).status,401);
 const ordinary=await launch('/auth/start/google',{method:'POST'});
 assert.equal(socialAuthorization.searchParams.get('scope'),'openid');
 enrollmentClaims={};
 const enrolled=await call(ordinary.callback,{cookie:ordinary.flowCookie});
 assert.equal(enrolled.status,200);
 const enrolledCookie=enrolled.headers['set-cookie'].find(s=>s.startsWith('__Host-nextos_staff=')).split(';')[0];
 assert.equal((await call('/pilot/staff/access?company=QA-A',{cookie:enrolledCookie})).body.role,'operations');
 assert.notEqual((await call('/pilot/staff/access?company=QA-B',{cookie:enrolledCookie})).status,200);
 assert.equal(await issuer.revoke({company:'QA-A',receipt:issued.receipt}),false);
 console.log('NEXTOS_GOOGLE_STAFF_FIRST_ACCESS_HTTPS_PG16_OK');
 // Distinct direct LOGIN roles, not owner connections with SET LOCAL ROLE.
 const {privateRoles,verifyPrivateRole,createPrivateHandler,closePrivatePools}=await import('./native-private-runtime.mjs');
 const realPools={};
 try{
  for(const [kind,role] of Object.entries(privateRoles)){
   const password=randomBytes(32).toString('hex');
   await q("CREATE ROLE "+role+" LOGIN NOINHERIT PASSWORD '"+password+"'");
   realPools[kind]=new pg.Pool({host:'127.0.0.1',port:portNumber,database:'nextos_staff_qa',user:role,password,max:1,connectionTimeoutMillis:3000,statement_timeout:3000});
  }
  await q(await readFile(new URL('./native-private-role-grants.sql',import.meta.url),'utf8'));
  for(const [kind,pool] of Object.entries(realPools))await verifyPrivateRole(pool,kind,'nextos_staff_qa');
  await assert.rejects(verifyPrivateRole(db,'operational','nextos_staff_qa'),/ROLE_INVALID/);
  // Catch a latent credential grant even when the audit role lacks schema USAGE.
  await assert.rejects(realPools.audit.query('SELECT password_hash FROM nextos_auth.identity'),e=>e.code==='42501');
  await q('GRANT SELECT(password_hash) ON nextos_auth.identity TO nextos_app_audit');
  try{
   await assert.rejects(verifyPrivateRole(realPools.audit,'audit','nextos_staff_qa'),/ROLE_INVALID/);
  }finally{await q('REVOKE SELECT(password_hash) ON nextos_auth.identity FROM nextos_app_audit');}
  await verifyPrivateRole(realPools.audit,'audit','nextos_staff_qa');
  await assert.rejects(realPools.operational.query('SELECT password_hash FROM nextos_auth.identity'),e=>e.code==='42501');
  await assert.rejects(realPools.operational.query("UPDATE nextos_native.operational_company SET read_ready=true"),e=>e.code==='42501');
  await assert.rejects(realPools.portal.query('SELECT token_hash FROM nextos_auth.session'),e=>e.code==='42501');
  const privateKeys=Object.fromEntries(['audit','limiter','identifier','portal','crm','operational'].map(k=>[k,randomBytes(32)]));
  handler=await createPrivateHandler({origin,pools:realPools,keys:privateKeys,google:{clientId:'qa.apps.googleusercontent.com',clientSecret:'qa-only-secret'},firstAccess:false,assets:{reactAssets:new Map()}});
  assert.equal((await call('/health/ready')).status,503);
  assert.deepEqual((await call('/auth/providers')).body,{providers:['google']});
  const signedIn=await call('/pilot/staff/login',{body:{email,password:pw}});
  assert.equal(signedIn.status,200);
  const privateCookie=signedIn.headers['set-cookie'].find(s=>s.startsWith('__Host-nextos_staff=')).split(';')[0];
  assert.equal((await call('/pilot/staff/access?company=QA-A',{cookie:privateCookie})).status,200);
  assert.notEqual((await call('/pilot/staff/access?company=QA-B',{cookie:privateCookie})).status,200);
  assert.equal((await call('/pilot/staff/logout',{method:'POST',cookie:privateCookie})).status,200);
  console.log('NEXTOS_PRIVATE_DIRECT_LOGIN_PG16_OK');
  // Real PostgreSQL role + HTTPS route regression for explicitly approved versions.
  // This is a disposable QA database and synthetic PDF content, never real approvals.
  await q(await readFile(new URL('./portal-client-versions-schema.sql',import.meta.url),'utf8'));
  await q(await readFile(new URL('./portal-client-versions-role-grants.sql',import.meta.url),'utf8'));
  await assert.rejects(realPools.portal.query('UPDATE nextos_portal_pilot.approved_client_pdf_version SET revoked_at=now()'),e=>e.code==='42501');
  await assert.rejects(realPools.operational.query('SELECT object_id FROM nextos_portal_pilot.approved_client_pdf_version'),e=>e.code==='42501');
  const {createPrivatePdfReader,derivePrivatePdfObjectId}=await import('./native-private-portal-pdf.mjs');
  const versionLink=derivedPortalLink(privateKeys.identifier,randomUUID());
  const versionLinkHash=createHash('sha256').update(versionLink).digest('hex');
  const versionPinHash=await portalCrypto.hashPortalPin(pin,'fixture-client',privateKeys.portal.toString('hex'));
  await q(`INSERT INTO nextos_portal_pilot.access_link
    (link_hash,company_id,client_id,scope_type,scope_id,pin_hash,expires_at,access_starts_on,access_ends_on,contract_state,enabled)
    VALUES($1,'QA-A','fixture-client','project','p01',$2,now()+interval '1 hour',current_date-1,current_date+3,'ativo',true)`,
    [versionLinkHash,versionPinHash]);
  const approved=Array.from({length:2},(_,i)=>{
   const bytes=Buffer.from('%PDF-1.7\\nQA version '+i);
   const entry={linkHash:versionLinkHash,empresaId:'QA-A',clientId:'fixture-client',scopeType:'project',scopeId:'p01',kind:'client',version:'qa-v'+i,sha256:createHash('sha256').update(bytes).digest('hex'),byteLength:bytes.length};
   return {bytes,entry:{...entry,objectId:derivePrivatePdfObjectId(entry)},versionId:randomUUID(),generation:'qa-generation-'+i,approvedAt:new Date(Date.UTC(2026,0,i+1)).toISOString()};
  });
  const addVersion=(company,v)=>q(`INSERT INTO nextos_portal_pilot.approved_client_pdf_version
   (link_hash,company_id,client_id,scope_type,scope_id,version_id,generation_id,source_version,object_id,approved_at)
   VALUES($1,$2,'fixture-client','project','p01',$3,$4,$5,$6,$7)`,
   [versionLinkHash,company,v.versionId,v.generation,v.entry.version,v.entry.objectId,v.approvedAt]);
  await assert.rejects(addVersion('QA-B',approved[0]),e=>e.code==='23503');
  for(const v of approved)await addVersion('QA-A',v);
  let privateReads=0;
  const versionReader=createPrivatePdfReader(approved.map(v=>v.entry),async id=>{privateReads++;return approved.find(v=>v.entry.objectId===id)?.bytes;});
  handler=await createPrivateHandler({origin,pools:realPools,keys:privateKeys,google:{clientId:'qa.apps.googleusercontent.com',clientSecret:'qa-only-secret'},firstAccess:false,assets:{reactAssets:new Map()},portalPdfVersions:true,readPrivatePdf:versionReader});
  const versionAccess='/pilot/portal/access?link='+versionLink;
  const versionRoute='/pilot/portal/client.pdf?link='+versionLink;
  assert.equal((await call(versionRoute+'&version='+approved[0].versionId)).status,403);
  const versionLogin=await call(portalPin,{body:{link:versionLink,pin}});
  assert.equal(versionLogin.status,200);
  const versionCookie=versionLogin.headers['set-cookie'].find(s=>s.startsWith('__Host-nextos_portal_pilot=')).split(';')[0];
  assert.deepEqual((await call(versionAccess,{cookie:versionCookie})).body,
   {authenticated:true,clientPdfAvailable:true,clientPdfVersions:[...approved].reverse().map(v=>({id:v.versionId,approvedAt:v.approvedAt}))});
  assert.equal((await call(versionRoute,{cookie:versionCookie})).status,403);
  assert.equal((await call(versionRoute+'&version='+randomUUID(),{cookie:versionCookie})).status,403);
  assert.equal((await call(versionRoute+'&version='+approved[0].versionId+'&version='+approved[1].versionId,{cookie:versionCookie})).status,403);
  assert.equal((await call(clientPdf+'&version='+approved[0].versionId,{cookie:versionCookie})).status,403);
  assert.equal(privateReads,0);
  for(const v of approved){
   const result=await call(versionRoute+'&version='+v.versionId,{cookie:versionCookie});
   assert.equal(result.status,200);assert.equal(result.body,v.bytes.toString());
   assert.equal(result.headers['cache-control'],'private, no-store');
  }
  assert.equal(privateReads,2);
  await q('UPDATE nextos_portal_pilot.approved_client_pdf_version SET revoked_at=now() WHERE link_hash=$1 AND version_id=$2',[versionLinkHash,approved[0].versionId]);
  assert.equal((await call(versionRoute+'&version='+approved[0].versionId,{cookie:versionCookie})).status,403);
  assert.equal(privateReads,2);
  assert.deepEqual((await call(versionAccess,{cookie:versionCookie})).body.clientPdfVersions,[{id:approved[1].versionId,approvedAt:approved[1].approvedAt}]);
  assert.equal((await call('/pilot/portal/leave',{method:'POST',cookie:versionCookie})).status,200);
  assert.equal((await call(versionRoute+'&version='+approved[1].versionId,{cookie:versionCookie})).status,403);
  assert.equal(privateReads,2);
  assert.equal((await call('/health/ready')).status,503);
  console.log('NEXTOS_PRIVATE_PORTAL_VERSIONS_HTTPS_PG16_OK');
 }finally{await closePrivatePools(realPools);}
 console.log('NEXTOS_UNIFIED_HTTPS_PG16_OK');
 console.log('OK: HTTPS local em '+qaHost+'; senha sem PIN; sessão SQL; isolamento; logout; auditoria; limitador; projetos somente leitura paginados; seletor de empresas por sessão, vínculo e permissão.');
 console.log((await q('select version()')).rows[0].version);
} finally { if(server?.listening) await new Promise(ok=>server.close(ok)); await db.end(); await rm(dir,{recursive:true,force:true}); }
