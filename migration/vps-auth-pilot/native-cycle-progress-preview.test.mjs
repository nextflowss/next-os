import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createNativeOperationalService} from './native-operational-service.mjs';
import {createNativeClient} from './original-ui/native-client.mjs';

const company='company-a',other='company-b',owned='P'.repeat(43),unowned='U'.repeat(43),fin='F'.repeat(43);
const request={operation:'preview_cycle_progress',empresaId:company,id:'cycle'};
async function harness(t){
 const db=new PGlite();t.after(()=>db.close());
 const query=(sql,params)=>db.query(sql,params);
 for(const name of ['schema','staff-projects-schema','staff-clients-schema','native-crm-schema','native-operational-schema','native-cycle-progress-preview-schema'])
  await db.exec(await readFile(new URL('./'+name+'.sql',import.meta.url),'utf8'));
 for(const tenant of [company,other])await query('INSERT INTO nextos_native.operational_company VALUES($1,$2::jsonb,true,false)',[tenant,JSON.stringify({id:tenant,plano:'start',nome:'Teste',status:'ativa',arquivado:false})]);
 for(const [who,token,role,papel,modules] of [['owner',owned,'operations','producao',['ciclos','pecas','tarefas']],['unowned',unowned,'operations','producao',['ciclos','tarefas']],['finance',fin,'finance','financeiro',['financeiro']]]){
  const email=who+'@example.invalid';
  await query('INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES($1,$2,$3,true)',[who,email,'scrypt.v1.'+'a'.repeat(32)+'.'+'b'.repeat(64)]);
  await query('INSERT INTO nextos_auth.membership VALUES($1,$2,$3,true)',[who,company,role]);
  const profile={id:'access-'+who,empresa_id:company,user_id:who,email_normalizado:email,papel,status:'ativo',arquivado:false,modulos_habilitados:modules,categorias_responsabilidade:[]};
  await query('INSERT INTO nextos_native.operational_profile VALUES($1,$2,$3,$4::jsonb)',[company,who,profile.id,JSON.stringify(profile)]);
  await query("INSERT INTO nextos_auth.session SELECT $1,id,credential_version,now()+interval '1 hour' FROM nextos_auth.identity WHERE id=$2",[createHash('sha256').update(token).digest('hex'),who]);
 }
 const put=(r,id,fields={},tenant=company)=>query('INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES ($1,$2,$3,$4::jsonb)',[tenant,r,id,JSON.stringify({id,empresa_id:tenant,cliente_id:'client',arquivado:false,...fields})]);
 await query('INSERT INTO nextos_native.cycle_progress_preview_gate(company_id) VALUES($1)',[company]);
 await put('CicloMensal','cycle',{status_do_ciclo:'planejamento',status_override_ativo:true,percentual_do_ciclo:17,total_tarefas:9,tarefas_concluidas:1,saude_do_ciclo:'bom',responsavel_id:'access-owner'});
 await put('CicloMensal','foreign',{status_do_ciclo:'concluido',responsavel_id:'access-owner'},other);
 await put('Tarefa','done',{ciclo_mensal_id:'cycle',status:'concluida'});
 await put('Tarefa','blocked',{ciclo_mensal_id:'cycle',status:'pendente',dependencias:['missing']});
 await put('Tarefa','cancelled',{ciclo_mensal_id:'cycle',status:'cancelada'});
 await put('Tarefa','archived',{ciclo_mensal_id:'cycle',status:'concluida',arquivado:true});
 await put('Tarefa','same-cycle-code',{ciclo_mensal_id:'cycle',status:'concluida'},other);
 await put('PecaConteudo','piece',{ciclo_mensal_id:'cycle',status_da_peca:'producao'});
 await put('Agenda','cancelled-agenda',{ciclo_mensal_id:'cycle',status:'cancelado'});
 await db.exec("CREATE ROLE fixture_preview; GRANT USAGE ON SCHEMA nextos_auth,nextos_native TO fixture_preview; GRANT SELECT ON nextos_auth.identity,nextos_auth.membership,nextos_auth.session,nextos_native.operational_company,nextos_native.operational_profile,nextos_native.operational_record,nextos_native.cycle_progress_preview_gate TO fixture_preview;");
 const tx=async fn=>{await query('BEGIN READ ONLY');try{await query('SET LOCAL ROLE fixture_preview');const value=await fn({query});await query('COMMIT');return value;}catch(e){await query('ROLLBACK').catch(()=>{});throw e;}};
 let recordFailed=false;
 const execute=createNativeOperationalService({withTransaction:tx,key:Buffer.alloc(32,3),record:async()=>{if(recordFailed)throw Error('Fixture audit unavailable');}});
 const lookup=(body=request,token=owned)=>execute({token,body});
 const call=async(body,token)=>{const res=await lookup(body,token);return {status:res.status,body:await res.json()};};
 const enable=()=>query('UPDATE nextos_native.cycle_progress_preview_gate SET preview_ready=true WHERE company_id=$1',[company]);
 const snapshot=async()=>JSON.stringify((await query('SELECT company_id,resource,record_id,payload,revision FROM nextos_native.operational_record ORDER BY company_id,resource,record_id')).rows);
 return {query,call,lookup,enable,put,snapshot,auditFail:()=>{recordFailed=true;}};
}
test('native same-origin read recalculates original progress/health from a complete single-tenant graph, without touching records',async t=>{
 const h=await harness(t);
 assert.equal((await h.call()).status,503);
 await h.enable();
 const before=await h.snapshot();
 const client=createNativeClient({transport:(path,opt)=>{
  assert.equal(path,'/api/v1/native/authorized-data');assert.equal(opt.credentials,'same-origin');
  return h.lookup(JSON.parse(opt.body));
 }});
 const value=(await client.functions.invoke('nextosAuthorizedData',request)).data;
 assert.equal(value.previewOnly,true);
 assert.equal(value.revision,'1');
 assert.deepEqual(value.persisted,{status:'planejamento',statusOverride:true,percentual:17,totalTasks:9,completedTasks:1,health:'bom'});
 assert.deepEqual(value.calculated,{automaticStatus:'em_andamento',percentual:50,totalTasks:2,completedTasks:1,totalPieces:1,completedPieces:0,health:'critico',blocked:1,overdue:0,reason:'activity_in_progress'});
 assert.equal(await h.snapshot(),before);
 assert.equal((await h.query("SELECT count(*)::int AS n FROM nextos_native.operational_record WHERE resource='Financeiro'")).rows[0].n,0);
 h.auditFail();assert.equal((await h.call()).status,503);assert.equal(await h.snapshot(),before);
});
test('does not cross tenants, accept client-calculated input, bypass responsibility or read incomplete graphs',async t=>{
 const h=await harness(t);await h.enable();
 assert.equal((await h.call(request,fin)).status,403);
 assert.equal((await h.call(request,unowned)).status,403);
 assert.equal((await h.call({...request,empresaId:other})).status,403);
 assert.equal((await h.call({...request,id:'foreign'})).status,404);
 assert.equal((await h.call({...request,percentual:100})).status,400);
 assert.equal((await h.call({...request,operation:'recalculate_cycle'})).status,503);
 await h.put('Tarefa','invalid',{ciclo_mensal_id:'cycle',peca_conteudo_id:'orphan',status:'pendente'});
 assert.equal((await h.call()).body.code,'CYCLE_GRAPH_REVIEW_REQUIRED');
 await h.query("DELETE FROM nextos_native.operational_record WHERE record_id='invalid'");
 await h.query(`INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload)
  SELECT $1,'Tarefa','generated-'||n,jsonb_build_object('id','generated-'||n,'empresa_id',$1::text,'cliente_id','client','ciclo_mensal_id','cycle','arquivado',false)
  FROM generate_series(1,496) n`,[company]);
 assert.equal((await h.call()).body.code,'PRODUCTION_SCOPE_LIMIT');
});
