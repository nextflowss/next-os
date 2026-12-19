import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {openNativeOperationalPolicy,projectPieceMetadataOperation,cyclePieceMetadataOperation} from './native-operational-policy.mjs';
import {createNativeOperationalService} from './native-operational-service.mjs';
import {createNativeClient} from './original-ui/native-client.mjs';

const tenant='company-a',another='company-b',raw='P'.repeat(43),fin='F'.repeat(43),team='T'.repeat(43),admin='A'.repeat(43);
const ids={update:'update_project_piece_metadata',read:'get_project_piece_metadata'};
const command={operation:ids.update,id:'photo',commandId:'piece-change-001',expectedRevision:'1',data:{tema_titulo:'Título confirmado',legenda_pronta:'Texto privado para o entregável'}};
const read={operation:ids.read,id:'photo'};
export async function harness(t,{cycle=false}={}){
 let query,exec;
 if(process.env.NEXTOS_QA_PIECE_REAL_PG==='1'){
  // Refuse every existing or non-local database; only the dedicated ephemeral CI instance participates.
  const {Client}=(await import('pg')).default;
  const qaPort=Number(process.env.NEXTOS_QA_PIECE_PORT),marker=process.env.NEXTOS_QA_PIECE_MARKER;
  assert.ok(Number.isSafeInteger(qaPort)&&qaPort>1024&&qaPort<65536&&/^[a-f0-9]{48}$/.test(marker??''));
  const password=(await readFile(process.env.NEXTOS_QA_PASSWORD_FILE,'utf8')).trim();
  assert.match(password,/^[a-f0-9]{64}$/);
  const database=cycle?'nextos_migration_cycle_qa_piece':'nextos_project_piece_disposable_qa';
  const client=new Client({host:'127.0.0.1',port:qaPort,database,user:'nextos_qa_owner',password});
  await client.connect();t.after(()=>client.end());
  query=(sql,params)=>client.query(sql,params);exec=sql=>client.query(sql);
  const identity=(await query(`SELECT current_database() AS name, current_setting('server_version_num')::int AS version,
    (SELECT count(*)::int FROM pg_namespace WHERE nspname IN ('nextos_auth','nextos_native','nextos_read_model')) AS existing`)).rows[0];
  assert.equal(identity.name,database);
  assert.ok(identity.version>=160000&&identity.version<170000);
  assert.equal(identity.existing,0);
  assert.deepEqual((await query('SELECT marker FROM public.nextos_project_piece_disposable_marker')).rows,[{marker}]);
 }else{
  assert.equal(cycle,false,'Real PostgreSQL required for the cycle role');
  const {PGlite}=await import('@electric-sql/pglite');
  const pg=new PGlite();t.after(()=>pg.close());exec=sql=>pg.exec(sql);
  query=async(sql,params)=>{const result=await pg.query(sql,params);return {...result,rowCount:result.affectedRows??result.rows.length};};
 }
 for(const name of ['schema','staff-projects-schema','staff-clients-schema','native-crm-schema','native-operational-schema','native-project-piece-metadata-schema'])
  await exec(await readFile(new URL('./'+name+'.sql',import.meta.url),'utf8'));
 for(const company of [tenant,another]){
  await query('INSERT INTO nextos_native.operational_company VALUES($1,$2::jsonb,true,false)',[company,JSON.stringify({id:company,plano:'start',nome:'Teste',status:'ativa',arquivado:false})]);
  const client={id:'client',empresa_id:company,arquivado:false,nome:'Cliente de teste',tipo_pessoa:'pf',status:'ativo'};
  await query('INSERT INTO nextos_native.client(company_id,client_id,payload) VALUES ($1,$2,$3::jsonb)',[company,'client',JSON.stringify(client)]);
 }
 for(const [who,tok,member,papel,modulos] of [['operator',raw,'operations','producao',['pecas']],['team',team,'operations','producao',['pecas']],['finance',fin,'finance','financeiro',['financeiro']],['admin',admin,'admin','admin',cycle?['pecas','tarefas','ciclos']:['pecas']]]){
  const email=who+'@example.invalid';
  await query('INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES($1,$2,$3,true)',[who,email,'scrypt.v1.'+'a'.repeat(32)+'.'+'b'.repeat(64)]);
  await query('INSERT INTO nextos_auth.membership VALUES($1,$2,$3,true)',[who,tenant,member]);
  const profile={id:'access-'+who,empresa_id:tenant,user_id:who,email_normalizado:email,papel,status:'ativo',arquivado:false,modulos_habilitados:modulos,categorias_responsabilidade:[]};
  await query('INSERT INTO nextos_native.operational_profile VALUES($1,$2,$3,$4::jsonb)',[tenant,who,profile.id,JSON.stringify(profile)]);
  await query("INSERT INTO nextos_auth.session SELECT $1,id,credential_version,now()+interval '1 hour' FROM nextos_auth.identity WHERE id=$2",[createHash('sha256').update(tok).digest('hex'),who]);
 }
 // Owner enables only the fixture tenant explicitly; DDL itself never opens the gate.
 await query('INSERT INTO nextos_native.project_piece_metadata_gate(company_id) VALUES($1)',[tenant]);
 const put=(resource,id,fields={},company=tenant)=>query('INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES ($1,$2,$3,$4::jsonb)',[company,resource,id,JSON.stringify({id,empresa_id:company,cliente_id:'client',arquivado:false,...fields})]);
 await put('Contrato','recurring',{status_contrato:'ativo',tipo_valor:'mensal'});
 await put('Projeto','project',{status:'em_andamento',responsavel_id:'access-operator'});
 await put('Projeto','different-project',{status:'em_andamento',responsavel_id:'access-team'});
 await put('Projeto','recurring-project',{status:'em_andamento',responsavel_id:'access-operator',contrato_id:'recurring'});
 const p={nome_peca:'Galeria',tipo_de_peca:'foto',projeto_id:'project',responsavel_id:'access-team',status_da_peca:'producao',publicado:false,tema_titulo:'Original',legenda_pronta:'Original',link_do_arquivo:'https://drive.example.invalid/folders/confirmed',link_brutos:'private',quantidade_total:15,quantidade_concluida:7,status_override_ativo:true,prazo:'2026-12-30',created_date:'2026-12-01T00:00:00Z'};
 await put('PecaConteudo','photo',p);
 await put('PecaConteudo','second-photo',p);
 await put('PecaConteudo','cycle-photo',{...p,ciclo_mensal_id:'cycle'});
 await put('PecaConteudo','unowned',{...p,projeto_id:'different-project'});
 await put('PecaConteudo','monthly',{...p,projeto_id:'recurring-project'});
 await put('PecaConteudo','approved',{...p,status_da_peca:'aprovado'});
 await put('PecaConteudo','foreign',p,another);
 await exec("CREATE ROLE fixture_app; GRANT USAGE ON SCHEMA nextos_auth,nextos_native TO fixture_app; GRANT SELECT ON nextos_auth.identity,nextos_auth.membership,nextos_auth.session,nextos_native.operational_company,nextos_native.operational_profile,nextos_native.operational_record,nextos_native.client,nextos_native.project_piece_metadata_gate,nextos_native.project_piece_metadata_event TO fixture_app; GRANT UPDATE(payload,revision) ON nextos_native.operational_record TO fixture_app; GRANT INSERT(company_id,command_id,actor_id,piece_id,fingerprint,revision,title_changed,caption_changed) ON nextos_native.project_piece_metadata_event TO fixture_app;");
 let auditFails=false;
 const tx=async fn=>{await query('BEGIN');try{await query('SET LOCAL ROLE fixture_app');const value=await fn({query});await query('COMMIT');return value;}catch(e){await query('ROLLBACK').catch(()=>{});throw e;}};
 if(cycle){
  await exec('CREATE ROLE nextos_app_operational NOLOGIN; GRANT nextos_app_operational TO fixture_app');
  await exec(await readFile(new URL('./native-cycle-release-schema.sql',import.meta.url),'utf8'));
  const {calculatePiece}=await import('../../base44/shared/production-piece-calculation.ts');
  const {calculateCycle,legacyCycleHealth}=await import('../../base44/shared/production-cycle-calculation.ts');
  const clock=new Date(),day=offset=>new Date(clock.getTime()+offset*86400000).toISOString().slice(0,10);
  const canonical={empresa_id:tenant,cliente_id:'client',arquivado:false};
  const cyclePayload={...canonical,id:'cycle-live',contrato_id:'cycle-contract',periodo_inicio:day(-5),periodo_fim:day(5),status_do_ciclo:'em_andamento',status_override_ativo:true};
  const piece={...canonical,id:'cycle-existing',ciclo_mensal_id:cyclePayload.id,nome_peca:'QA Ciclo',tipo_de_peca:'reel',
   responsavel_id:'access-admin',prazo:day(3),status_da_peca:'producao',publicado:false,status_override_ativo:true,tema_titulo:'Inicial',legenda_pronta:'Inicial'};
  const task={...canonical,id:'cycle-task',ciclo_mensal_id:cyclePayload.id,peca_conteudo_id:piece.id,tipo:'gravacao',status:'pendente',prazo:day(2)};
  const computed=calculatePiece(piece,[task]);
  Object.assign(piece,{status_automatico_calculado:computed.status,status_recalculo_hash:computed.hash});
  const c=calculateCycle(cyclePayload,[task],[piece],[],clock);
  Object.assign(cyclePayload,{status_automatico_calculado:c.status,status_recalculo_hash:c.hash,
   total_tarefas:c.totalTasks,tarefas_concluidas:c.completedTasks,percentual_do_ciclo:c.percentual,saude_do_ciclo:legacyCycleHealth(c.health)});
  await put('Contrato','cycle-contract',{status_contrato:'ativo',tipo_valor:'mensal',data_inicio:day(-10),data_fim:day(10)});
  await put('CicloMensal',cyclePayload.id,cyclePayload);
  await put('PecaConteudo',piece.id,piece);
  await put('Tarefa',task.id,task);
  await query(`INSERT INTO nextos_native.cycle_reconciliation_gate(company_id,cycle_id,actor_id,profile_id,enabled)
   VALUES($1,'cycle-live','admin','access-admin',false)`,[tenant]);
 }
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 const startsAt=1800000000,expiresAt=startsAt+3600;
 const origin='https://www.nextflowss.com',database='nextos_migration_p0_20261216';
 let now=startsAt*1000;
 const grants=[];
 for(const [who,role,pieces] of [
  ['operator','producao',['photo','unowned','foreign']],['team','producao',['photo','second-photo']],
  ['admin','admin',['monthly','cycle-photo','approved']],
 ]){
  const profileId='access-'+who;
  const {rows}=await query(`SELECT encode(sha256(convert_to(payload::text,'UTF8')),'hex') AS digest
     FROM nextos_native.operational_profile WHERE company_id=$1 AND identity_id=$2`,[tenant,who]);
  for(const pieceId of pieces)grants.push({companyId:tenant,identityId:who,profileId,profileDigest:rows[0].digest,role,
   operation:projectPieceMetadataOperation,pieceId});
 }
 if(cycle){
  const digest=grants.find(g=>g.identityId==='admin').profileDigest;
  grants.push({companyId:tenant,identityId:'admin',profileId:'access-admin',profileDigest:digest,role:'admin',
   operation:cyclePieceMetadataOperation,cycleId:'cycle-live',pieceId:'cycle-existing'});
 }
 const bytes=Buffer.from(JSON.stringify({version:1,origin,database,startsAt,expiresAt,grants}));
 const operationalPolicy=openNativeOperationalPolicy({origin,database,now:()=>now,verifyKey:publicKey.export({format:'pem',type:'spki'}).toString(),
  envelope:{payload:bytes.toString('base64url'),signature:sign(null,Buffer.concat([Buffer.from('nextos.native-operational-policy.v1\0'),bytes]),privateKey).toString('base64url')}});
 const serviceOptions={withTransaction:tx,key:Buffer.alloc(32,3),record:async()=>{if(auditFails)throw Error('test audit unavailable');}};
 const execute=createNativeOperationalService({...serviceOptions,operationalPolicy});
 const withoutPolicy=createNativeOperationalService(serviceOptions);
 const request=(body,token)=>execute({token,body:{empresaId:tenant,...body}});
 const call=async(body,token=raw)=>{const r=await request(body,token);return {status:r.status,body:await r.json()};};
 const payload=async(id='photo',company=tenant)=>(await query("SELECT payload,revision::text FROM nextos_native.operational_record WHERE company_id=$1 AND resource='PecaConteudo' AND record_id=$2",[company,id])).rows[0];
 return {query,request,call,payload,tx,withoutPolicy:body=>withoutPolicy({token:raw,body:{empresaId:tenant,...body}}),
  enable:()=>query('UPDATE nextos_native.project_piece_metadata_gate SET write_ready=true WHERE company_id=$1',[tenant]),
  expire:()=>{now=expiresAt*1000;},audit:v=>{auditFails=v;}};
}
test('default closed, tenant/project owner edits via native UI transport and refetch confirms canonical metadata only',async t=>{
 const h=await harness(t);
 assert.equal((await h.call(command)).status,503);
 assert.equal((await h.call({...read})).status,503);
 await h.enable();
 assert.equal((await h.withoutPolicy(command)).status,503);
 assert.equal((await h.call({...read,id:'second-photo'})).status,403);
 assert.equal((await h.call({...command,id:'second-photo'})).status,403);
 assert.equal((await h.call({operation:'list_related_records',resource:'PecaConteudo',field:'projeto_id',value:'project'})).status,200);
 const client=createNativeClient({transport:(path,init)=>{
  assert.equal(path,'/api/v1/native/authorized-data');assert.equal(init.credentials,'same-origin');
  return h.request(JSON.parse(init.body),raw);
 }});
 const snapshot=await h.payload();
 const initial=(await client.functions.invoke('nextosAuthorizedData',{...read,empresaId:tenant})).data;
 assert.deepEqual(initial,{record:{id:'photo',tema_titulo:'Original',legenda_pronta:'Original'},revision:'1'});
 const updated=(await client.functions.invoke('nextosAuthorizedData',{...command,empresaId:tenant})).data;
 assert.equal(updated.revision,'2');assert.equal(updated.auditRecorded,true);
 const result=(await h.call(read)).body;
 assert.deepEqual(result,{record:{id:'photo',...command.data},revision:'2'});
 const stored=await h.payload();
 assert.deepEqual(stored.payload,{...snapshot.payload,...command.data,updated_date:stored.payload.updated_date});
 assert.equal(stored.revision,'2');
 const receipts=(await h.query('SELECT actor_id,piece_id,fingerprint,title_changed,caption_changed FROM nextos_native.project_piece_metadata_event')).rows;
 assert.equal(receipts.length,1);assert.equal(receipts[0].actor_id,'operator');assert.equal(receipts[0].piece_id,'photo');
 assert.ok(receipts[0].title_changed&&receipts[0].caption_changed);
 assert.ok(!JSON.stringify(receipts).includes(command.data.legenda_pronta));
 const changedProfile={key:'categorias_responsabilidade',value:['edicao']};
 await h.query('UPDATE nextos_native.operational_profile SET payload=jsonb_set(payload,ARRAY[$1::text],$2::jsonb) WHERE company_id=$3 AND identity_id=$4',
  [changedProfile.key,JSON.stringify(changedProfile.value),tenant,'operator']);
 assert.equal((await h.call(read)).status,503);
 assert.equal((await h.call({...command,commandId:'piece-change-003',expectedRevision:'2'})).status,503);
 assert.equal((await h.payload()).revision,'2');
 h.expire();
 assert.equal((await h.call(read)).status,403);
 await assert.rejects(()=>h.tx(({query})=>query("UPDATE nextos_native.project_piece_metadata_gate SET write_ready=true")),{code:'42501'});
 await assert.rejects(()=>h.tx(({query})=>query("DELETE FROM nextos_native.project_piece_metadata_event")),{code:'42501'});
});
test('denied writers, other tenants, recurring or cycle links and terminal pieces leave no writes',async t=>{
 const h=await harness(t);await h.enable();
 const before=await h.payload();
 assert.equal((await h.call(command,fin)).status,403);
 assert.equal((await h.call({...command,id:'unowned'})).status,403);
 assert.equal((await h.call({...command,empresaId:another})).status,403);
 assert.equal((await h.call({...command,id:'foreign'})).status,404);
 assert.equal((await h.call({...command,data:{tema_titulo:'\ud800'}})).status,400);
 for(const id of ['monthly','cycle-photo','approved'])assert.equal((await h.call({...command,id},admin)).status,409);
 for(const policyField of ['link_do_arquivo','quantidade_total','quantidade_concluida','status_da_peca','projeto_id','publicado','cliente_id','responsavel_id'])
  assert.equal((await h.call({...command,data:{[policyField]:'fixture'}})).status,400);
 assert.deepEqual(await h.payload(),before);
 assert.equal((await h.query('SELECT count(*)::int AS n FROM nextos_native.project_piece_metadata_event')).rows[0].n,0);
});
test('same-key replay is stable, stale forms rejected, audit failure rolls back and active responsibility is rechecked',async t=>{
 const h=await harness(t);await h.enable();
 const first=await h.call(command,team);assert.equal(first.status,200,JSON.stringify(first.body));
 const replay=await h.call(command,team);assert.equal(replay.body.idempotentReplay,true);
 assert.equal((await h.call({...command,id:'second-photo'},team)).body.code,'COMMAND_REPLAY_CONFLICT');
 assert.equal((await h.call({...command,data:{tema_titulo:'outro'}},team)).body.code,'COMMAND_REPLAY_CONFLICT');
 const second={...command,commandId:'piece-change-002',data:{tema_titulo:'Depois'}};
 assert.equal((await h.call(second,team)).body.code,'PIECE_REVISION_CHANGED');
 h.audit(true);
 assert.equal((await h.call({...second,expectedRevision:'2'},team)).status,503);
 h.audit(false);assert.equal((await h.payload()).revision,'2');
 assert.equal((await h.query('SELECT count(*)::int AS n FROM nextos_native.project_piece_metadata_event')).rows[0].n,1);
 assert.equal((await h.call({...second,expectedRevision:'2'},team)).body.revision,'3');
 assert.deepEqual((await h.call(command,team)).body.record,{id:'photo',tema_titulo:'Depois',legenda_pronta:command.data.legenda_pronta});
 await h.query('UPDATE nextos_auth.membership SET enabled=false WHERE identity_id=$1 AND company_id=$2',['team',tenant]);
 assert.equal((await h.call(command,team)).status,403);
 assert.equal((await h.call(read,team)).status,403);
 assert.equal((await h.payload()).revision,'3');
});
