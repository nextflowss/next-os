import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createNativeOperationalHttp} from './native-operational-http.mjs';
import {createHash,createECDH,randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {planNativeCompanyIdentity,importNativeCompanyIdentity} from './native-company-identity.mjs';
import {createNativeClient} from './original-ui/native-client.mjs';
import {createNativeOperationalService} from './native-operational-service.mjs';
import {createPrivateHandler,privateRoles,checkPrivatePushOptOutRole,parsePrivateSettings} from './native-private-runtime.mjs';

const scopeId='tenant-a',otherId='tenant-b',token='T'.repeat(43);
const hash=createHash('sha256').update(token).digest('hex');
const make=(resource,id,company,fields={})=>({resource,id,company,payload:{id,empresa_id:company,arquivado:false,...fields}});
async function harness(t,{push,staffDisplayNameEdit}={}){
 const engine=new PGlite();t.after(()=>engine.close());
 const db={async query(sql,params){const result=await engine.query(sql,params);return {...result,rowCount:result.affectedRows??result.rows.length};}};
 for(const name of ['schema','staff-projects-schema','staff-clients-schema','native-crm-schema','native-crm-lifecycle-schema','native-operational-schema','native-module-lifecycle-schema','native-project-completion-schema','native-push-schema','native-finance-schema','native-finance-batch-schema','native-automation-schema','native-daily-scheduler-schema','native-maintenance-schema','native-agenda-schema'])
  await engine.exec(await readFile(new URL('./'+name+'.sql',import.meta.url),'utf8'));
 for(const [id,email,role] of [['prod','prod@example.invalid','operations'],['fin','fin@example.invalid','finance']]){
  await db.query('INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES($1,$2,$3,true)',[id,email,'scrypt.v1.'+'a'.repeat(32)+'.'+'b'.repeat(64)]);
  await db.query('INSERT INTO nextos_auth.membership VALUES ($1,$2,$3,true)',[id,scopeId,role]);
 }
 for(const company of [scopeId,otherId])
  await db.query('INSERT INTO nextos_native.operational_company(company_id,payload,read_ready,manual_task_ready) VALUES($1,$2::jsonb,true,true)',[company,JSON.stringify({id:company,nome:'Empresa teste',status:'ativa',arquivado:false,plano:'start'})]);
 for(const [identity,papel,modules] of [['prod','producao',['tarefas','ciclos']],['fin','financeiro',['financeiro']]]){
  const profile={id:'access-'+identity,empresa_id:scopeId,user_id:identity,email_normalizado:identity+'@example.invalid',status:'ativo',arquivado:false,papel,modulos_habilitados:modules,categorias_responsabilidade:[]};
  await db.query('INSERT INTO nextos_native.operational_profile VALUES($1,$2,$3,$4::jsonb)',[scopeId,identity,profile.id,JSON.stringify(profile)]);
 }
 await db.query('INSERT INTO nextos_native.operational_finance_gate VALUES($1,true)',[scopeId]);
 await db.query('INSERT INTO nextos_native.operational_automation_gate VALUES($1,true,true)',[scopeId]);
 const t2='F'.repeat(43);
 for(const [id,raw] of [['prod',token],['fin',t2]])
  await db.query("INSERT INTO nextos_auth.session(token_hash,identity_id,credential_version,expires_at) SELECT $1,id,credential_version,now()+interval '1 hour' FROM nextos_auth.identity WHERE id=$2",[createHash('sha256').update(raw).digest('hex'),id]);
 for(const item of [
  make('Tarefa','task',scopeId,{titulo:'Tarefa teste',status:'pendente',responsavel_id:'access-prod',tipo:'gravacao',orcamento:999}),
  make('Tarefa','not-mine',scopeId,{titulo:'Outra tarefa',status:'pendente',responsavel_id:'another'}),
  make('Tarefa','foreign-task',otherId,{titulo:'Privado',status:'pendente'}),
  make('CicloMensal','cycle',scopeId,{nome_ciclo:'Ciclo teste',status_do_ciclo:'ativo',responsavel_id:'access-prod',orcamento:99}),
  make('Contrato','contract',scopeId,{nome_contrato:'Contrato teste',cliente_id:'c1',status_contrato:'ativo',valor_mensal:500,custo_interno:80}),
  make('Financeiro','invoice',scopeId,{registro_financeiro:'Conta teste',natureza:'conta_receber',status_pagamento:'pendente',total_previsto:500,tipo_movimento:'entrada',total_baixado:0,saldo_aberto:500,data_vencimento:'2026-12-31'}),
  make('Financeiro','cash',scopeId,{registro_financeiro:'Caixa teste',natureza:'entrada_avulsa',total_previsto:300})
 ])await db.query('INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,$2,$3,$4::jsonb)',[item.company,item.resource,item.id,JSON.stringify(item.payload)]);
 const audit=[];let failAudit=false;
 const tx=async fn=>{await db.query('BEGIN');try{const value=await fn(db);await db.query('COMMIT');return value;}catch(e){await db.query('ROLLBACK').catch(()=>{});throw e;}};
 const poolsUsed=[];let displayOffline=false;
 let markerNomination,projectTaskNomination,manualAgendaNomination;
 const buildExecute=()=>createNativeOperationalService({withTransaction:fn=>{poolsUsed.push('operational');return tx(fn);},key:Buffer.alloc(32,7),push,crmDuplicateMarkerAuthorization:markerNomination,projectTaskLifecycleAuthorization:projectTaskNomination,manualAgendaAuthorization:manualAgendaNomination,
  withStaffDisplayTransaction:staffDisplayNameEdit?fn=>{poolsUsed.push('display');if(displayOffline)throw Error('offline');return tx(fn);}:undefined,record:async event=>{if(failAudit)throw Error('offline');audit.push(event);}});
 let execute=buildExecute();
 const call=async(body,raw=token)=>{const r=await execute({token:raw,body:Object.fromEntries(Object.entries({empresaId:scopeId,...body}).filter(([,v])=>v!==undefined))});return {status:r.status,body:await r.json()};};
 return {db,executeDirect:(body,raw)=>execute({body,token:raw}),setMarkerNomination:authorization=>{markerNomination=authorization;execute=buildExecute();},setProjectTaskNomination:authorization=>{projectTaskNomination=authorization;execute=buildExecute();},setManualAgendaNomination:authorization=>{manualAgendaNomination=authorization;execute=buildExecute();},exec:statement=>engine.exec(statement),call,finance:t2,audit,poolsUsed,displayOffline:()=>displayOffline=true,failAudit:()=>failAudit=true,restoreAudit:()=>failAudit=false};
}
test('original rules on native SQL preserve scoped tasks, cycles, contracts and finance',async t=>{
 const h=await harness(t);
 const prod=await h.call({operation:'list_resources',resources:['Tarefa','CicloMensal','Contrato','Financeiro'],allow_partial:true});
 assert.equal(prod.status,200);assert.equal(prod.body.resources.Tarefa.length,2);
 assert.equal(prod.body.resources.Tarefa.find(x=>x.id==='task').orcamento,undefined);
 assert.equal(prod.body.resources.CicloMensal[0].orcamento,undefined);
 assert.equal(prod.body.errors.Financeiro.status,403);
 assert.equal(prod.body.resources.Contrato.length,1);
 assert.equal(prod.body.resources.Contrato[0].custo_interno,undefined);
 assert.equal((await h.call({operation:'get_record',resource:'Tarefa',id:'foreign-task'})).status,404);
 assert.equal((await h.call({empresaId:otherId,operation:'list_resources',resources:['Tarefa']})).status,403);
 const fin=await h.call({operation:'list_resources',resources:['Financeiro','Contrato']},h.finance);
 assert.equal(fin.status,200);
 assert.deepEqual(fin.body.resources.Financeiro.map(x=>x.id),['invoice']);
 assert.equal(fin.body.resources.Contrato[0].valor_mensal,500);
 assert.equal(fin.body.resources.Contrato[0].custo_interno,undefined);
 assert.equal((await h.call({operation:'command',resource:'Financeiro',action:'update',id:'invoice',data:{total_previsto:1}},h.finance)).status,503);
});
test('cycle auxiliary native reads succeed without unsupported AI while permissions and tenant boundaries remain intact',async t=>{
 const h=await harness(t);
 for(const [resource,id,company] of [['Catalogo','native-service',scopeId],['Catalogo','foreign-service',otherId],
  ['PecaConteudo','native-delivery',scopeId]]){
  const item=make(resource,id,company);
  await h.db.query('INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,$2,$3,$4::jsonb)',
   [company,resource,id,JSON.stringify(item.payload)]);
 }
 const list=(resources,overrides={})=>h.call({operation:'list_resources',allow_partial:true,resources,...overrides});
 const allowed=['Catalogo','Contrato','PecaConteudo'];
 for(const names of [[...allowed,'ConversaIA'],['ConversaIA']]){
  const denied=await list(names);
  assert.equal(denied.status,400);
  assert.equal(denied.body.code,'NATIVE_RESOURCE_NOT_AVAILABLE');
  assert.equal(denied.body.resources,undefined);
 }
 const result=await list([...allowed,'Financeiro']);
 assert.equal(result.status,200);
 assert.deepEqual(result.body.resources.Catalogo.map(row=>row.id),['native-service']);
 assert.deepEqual(result.body.resources.Contrato.map(row=>row.id),['contract']);
 assert.deepEqual(result.body.resources.PecaConteudo.map(row=>row.id),['native-delivery']);
 assert.equal(result.body.resources.Contrato[0].custo_interno,undefined);
 assert.equal(result.body.errors.Financeiro.status,403);
 assert.equal((await list(allowed,{empresaId:otherId})).status,403);
});

test('manual task status uses original responsibility and status rules with SQL persistence and receipt',async t=>{
 const h=await harness(t);
 const command={operation:'command',resource:'Tarefa',action:'update',id:'task',commandId:'task-command-001',data:{status_manual_ativo:true,status:'concluida'}};
 assert.equal((await h.call({...command,id:'not-mine',commandId:'task-command-002'})).status,403);
 const r=await h.call(command);assert.equal(r.status,200);assert.equal(r.body.record.status,'concluida');assert.equal(r.body.record.concluida,true);assert.equal(r.body.auditRecorded,true);
 assert.equal((await h.call(command)).body.idempotentReplay,true);
 assert.equal((await h.call({...command,data:{status_manual_ativo:true,status:'pendente'}})).status,409);
 const {rows}=await h.db.query("SELECT payload FROM nextos_native.operational_record WHERE record_id='task'");assert.equal(rows[0].payload.status,'concluida');assert.equal(rows[0].payload.orcamento,999);assert.equal(rows[0].payload.responsavel_id,'access-prod');
 assert.equal((await h.db.query('SELECT count(*)::int AS n FROM nextos_native.operational_task_command')).rows[0].n,1);
 h.failAudit();const failure=await h.call({...command,commandId:'task-command-003',data:{status_manual_ativo:true,status:'pendente'}});
 assert.equal(failure.status,503);
 assert.equal((await h.db.query("SELECT payload FROM nextos_native.operational_record WHERE record_id='task'")).rows[0].payload.status,'concluida');
});

test('native settlement uses original ledger rules and atomic replay for partial Pix and total cash',async t=>{
 const h=await harness(t);
 const command={operation:'settle_financial',id:'invoice',commandId:'finance-command-001',data:{valor:120,data_pagamento:'2026-12-14',metodo_pagamento:'pix',observacao:'fixture-private-note'}};
 assert.equal((await h.call(command)).status,403);
 await h.db.query("UPDATE nextos_native.operational_finance_gate SET settlement_ready=false");
 assert.equal((await h.call(command,h.finance)).status,503);
 await h.db.query("UPDATE nextos_native.operational_finance_gate SET settlement_ready=true");
 assert.equal((await h.call({...command,empresaId:otherId},h.finance)).status,403);
 assert.equal((await h.call({...command,data:{...command.data,valor:501}},h.finance)).status,409);
 const first=await h.call(command,h.finance);
 assert.equal(first.status,200,JSON.stringify(first.body));assert.equal(first.body.record.total_baixado,120);assert.equal(first.body.record.saldo_aberto,380);
 assert.equal(first.body.settlement.baixa_tipo,'parcial');assert.equal(first.body.settlement.metodo_pagamento,'pix');assert.equal(first.body.idempotentReplay,false);
 const replay=await h.call(command,h.finance);assert.equal(replay.status,200);assert.equal(replay.body.idempotentReplay,true);assert.equal(replay.body.settlement.id,first.body.settlement.id);
 assert.equal((await h.call({...command,data:{...command.data,valor:130}},h.finance)).status,409);
 const total={...command,commandId:'finance-command-002',data:{valor:380,data_pagamento:'2026-12-14',metodo_pagamento:'dinheiro'}};
 h.failAudit();
 assert.equal((await h.call(total,h.finance)).status,503);
 assert.equal((await h.db.query("SELECT payload FROM nextos_native.operational_record WHERE record_id='invoice'")).rows[0].payload.saldo_aberto,380);
 assert.equal((await h.db.query('SELECT count(*)::int AS n FROM nextos_native.operational_finance_command')).rows[0].n,1);
 assert.equal((await h.db.query("SELECT count(*)::int AS n FROM nextos_native.operational_record WHERE payload->>'financeiro_origem_id'='invoice'")).rows[0].n,1);
 h.restoreAudit();
 const last=await h.call(total,h.finance);assert.equal(last.status,200,JSON.stringify(last.body));assert.equal(last.body.record.status_pagamento,'pago');assert.equal(last.body.record.saldo_aberto,0);assert.equal(last.body.settlement.baixa_tipo,'total');
 assert.equal((await h.call(total,h.finance)).body.idempotentReplay,true);
 const receipts=(await h.db.query('SELECT * FROM nextos_native.operational_finance_command')).rows;
 assert.equal(receipts.length,2);assert.ok(!JSON.stringify(receipts).includes('fixture-private-note'));assert.ok(!JSON.stringify(receipts).includes(h.finance));
 assert.equal((await h.db.query("SELECT revision::int AS revision FROM nextos_native.operational_record WHERE record_id='invoice'")).rows[0].revision,3);
 const history=await h.call({operation:'list_financial_settlements',id:'invoice'},h.finance);
 assert.equal(history.status,200);assert.equal(history.body.settlements.length,2);
 assert.ok(history.body.settlements.every(entry=>entry.arquivado===false&&entry.financeiro_origem_id==='invoice'&&entry.status_pagamento==='pago'));
 assert.deepEqual(new Set(history.body.settlements.map(x=>x.metodo_pagamento)),new Set(['pix','dinheiro']));
});

test('native reversal reopens balance, preserves original cash history and rolls back audit failures',async t=>{
 const h=await harness(t);
 const pay={operation:'settle_financial',id:'invoice',commandId:'reversal-payment-001',data:{valor:120,data_pagamento:'2026-12-14',metodo_pagamento:'pix'}};
 const first=await h.call(pay,h.finance);assert.equal(first.status,200,JSON.stringify(first.body));
 const second=await h.call({...pay,commandId:'reversal-payment-002',data:{...pay.data,valor:380,metodo_pagamento:'dinheiro'}},h.finance);
 assert.equal(second.status,200,JSON.stringify(second.body));
 const sourceBefore=(await h.db.query("SELECT payload FROM nextos_native.operational_record WHERE record_id='invoice'")).rows[0].payload;
 const movementBefore=(await h.db.query("SELECT payload FROM nextos_native.operational_record WHERE record_id=$1",[first.body.settlement.id])).rows[0].payload;
 const reverse={operation:'reverse_financial',id:'invoice',commandId:'reversal-command-001',data:{movementId:first.body.settlement.id,data_estorno:'2026-12-14'}};
 assert.equal((await h.call(reverse)).status,403);
 assert.equal((await h.call({...reverse,empresaId:otherId},h.finance)).status,403);
 assert.equal((await h.call({...reverse,data:{...reverse.data,movementId:'nonexistent'}},h.finance)).status,404);
 assert.equal((await h.call({...reverse,data:{...reverse.data,data_estorno:'2026-02-31'}},h.finance)).status,400);
 h.failAudit();assert.equal((await h.call(reverse,h.finance)).status,503);
 assert.deepEqual((await h.db.query("SELECT payload FROM nextos_native.operational_record WHERE record_id='invoice'")).rows[0].payload,sourceBefore);
 assert.equal((await h.db.query('SELECT count(*)::int AS n FROM nextos_native.operational_finance_command')).rows[0].n,2);
 h.restoreAudit();
 const result=await h.call(reverse,h.finance);
 assert.equal(result.status,200,JSON.stringify(result.body));
 assert.equal(result.body.record.status_pagamento,'parcial');assert.equal(result.body.record.saldo_aberto,120);
 assert.equal(result.body.record.total_baixado,380);
 assert.equal(result.body.settlement.baixa_tipo,'estorno');
 assert.equal(result.body.settlement.baixa_estorno_de_id,first.body.settlement.id);
 assert.equal(result.body.settlement.natureza,'saida_avulsa');assert.equal(result.body.settlement.total_previsto,120);assert.equal(result.body.settlement.metodo_pagamento,'pix');
 assert.deepEqual((await h.db.query("SELECT payload FROM nextos_native.operational_record WHERE record_id=$1",[first.body.settlement.id])).rows[0].payload,movementBefore);
 const replay=await h.call(reverse,h.finance);assert.equal(replay.status,200);assert.equal(replay.body.idempotentReplay,true);assert.equal(replay.body.settlement.id,result.body.settlement.id);
 assert.equal((await h.call({...reverse,commandId:'reversal-command-002'},h.finance)).status,409);
 assert.equal((await h.call({...reverse,data:{...reverse.data,data_estorno:'2026-12-15'}},h.finance)).status,409);
 assert.equal((await h.db.query("SELECT revision::int AS revision FROM nextos_native.operational_record WHERE record_id='invoice'")).rows[0].revision,4);
 const history=await h.call({operation:'list_financial_settlements',id:'invoice'},h.finance);
 assert.equal(history.status,200);assert.equal(history.body.settlements.length,3);
 const last=await h.call({...reverse,commandId:'reversal-command-003',data:{...reverse.data,movementId:second.body.settlement.id}},h.finance);
 assert.equal(last.status,200,JSON.stringify(last.body));assert.equal(last.body.record.total_baixado,0);assert.equal(last.body.record.saldo_aberto,500);
 assert.equal(last.body.record.status_pagamento,'pendente');
});

test('native batch reuses original allocation, mixed methods, atomic rollback and stable retry',async t=>{
 const h=await harness(t);
 const original={id:'invoice-early',empresa_id:scopeId,arquivado:false,registro_financeiro:'Conta antiga',natureza:'conta_receber',status_pagamento:'pendente',total_previsto:100,tipo_movimento:'entrada',total_baixado:0,saldo_aberto:100,data_vencimento:'2026-12-01'};
 await h.db.query("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,'Financeiro',$2,$3::jsonb)",[scopeId,original.id,JSON.stringify(original)]);
 const batch={operation:'settle_financial_batch',batchId:'batch-fixture-001',date:'2026-12-14',accounts:[
  {id:'invoice',natureza:'conta_receber',saldo_aberto:500,data_vencimento:'2026-12-31'},
  {id:original.id,natureza:'conta_receber',saldo_aberto:100,data_vencimento:'2026-12-01'}
 ],methods:[{method:'dinheiro',amount:50},{method:'pix',amount:200}]};
 assert.equal((await h.call(batch)).status,403);
 assert.equal((await h.call({...batch,empresaId:otherId},h.finance)).status,403);
 assert.equal((await h.call({...batch,methods:[{method:'pix',amount:700}]},h.finance)).status,400);
 assert.equal((await h.call({...batch,accounts:[...batch.accounts,batch.accounts[0]]},h.finance)).status,400);
 assert.equal((await h.call({...batch,accounts:[{...batch.accounts[0],saldo_aberto:501},batch.accounts[1]]},h.finance)).status,409);
 // First two allocated movements belong to the oldest invoice; the final
 // account has a corrupt stored total but matching balance. All writes roll back.
 await h.db.query("UPDATE nextos_native.operational_record SET payload=jsonb_set(payload,'{total_previsto}','1'::jsonb) WHERE record_id='invoice'");
 assert.equal((await h.call(batch,h.finance)).status,409);
 assert.equal((await h.db.query('SELECT count(*)::int AS n FROM nextos_native.operational_finance_command')).rows[0].n,0);
 assert.equal((await h.db.query("SELECT revision::int AS n FROM nextos_native.operational_record WHERE record_id=$1",[original.id])).rows[0].n,1);
 await h.db.query("UPDATE nextos_native.operational_record SET payload=jsonb_set(payload,'{total_previsto}','500'::jsonb) WHERE record_id='invoice'");
 h.failAudit();assert.equal((await h.call(batch,h.finance)).status,503);h.restoreAudit();
 assert.equal((await h.db.query('SELECT count(*)::int AS n FROM nextos_native.operational_finance_batch')).rows[0].n,0);
 const done=await h.call(batch,h.finance);
 assert.equal(done.status,200,JSON.stringify(done.body));
 assert.deepEqual(done.body.summary,{accounts:2,lines:3,totalCents:60000,receivedCents:25000,remainingCents:35000});
 assert.deepEqual(done.body.results.map(x=>[x.record.id,x.settlement.total_previsto,x.settlement.metodo_pagamento]),[[original.id,50,'dinheiro'],[original.id,50,'pix'],['invoice',150,'pix']]);
 assert.equal((await h.db.query("SELECT payload FROM nextos_native.operational_record WHERE record_id='invoice'")).rows[0].payload.saldo_aberto,350);
 assert.equal((await h.db.query("SELECT payload FROM nextos_native.operational_record WHERE record_id=$1",[original.id])).rows[0].payload.status_pagamento,'pago');
 const again=await h.call({...batch,accounts:[...batch.accounts].reverse()},h.finance);assert.equal(again.status,200,JSON.stringify(again.body));assert.equal(again.body.idempotentReplay,true);
 assert.deepEqual(again.body.results.map(x=>x.settlement.id),done.body.results.map(x=>x.settlement.id));
 assert.equal((await h.call({...batch,methods:[{method:'pix',amount:250}]},h.finance)).status,409);
 assert.equal((await h.db.query('SELECT count(*)::int AS n FROM nextos_native.operational_finance_command')).rows[0].n,3);
 assert.equal((await h.db.query("SELECT revision::int AS n FROM nextos_native.operational_record WHERE record_id='invoice'")).rows[0].n,2);
});

async function automationFixture(h){
 const client={id:'c1',empresa_id:scopeId,nome:'Cliente teste',tipo_pessoa:'pf',status:'ativo',arquivado:false};
 await h.db.query('INSERT INTO nextos_native.client(company_id,client_id,payload) VALUES($1,$2,$3::jsonb)',[scopeId,client.id,JSON.stringify(client)]);
 const contract={id:'contract',empresa_id:scopeId,nome_contrato:'Contrato teste',cliente_id:'c1',status_contrato:'ativo',arquivado:false,valor_mensal:500,tipo_valor:'total',numero_parcelas:2,dia_vencimento:15,data_inicio:'2026-12-14',data_fim:'2027-01-31',condicoes_pagamento:'2 parcelas mensais iguais conforme o vencimento cadastrado.',verba_anuncio:50};
 await h.db.query("UPDATE nextos_native.operational_record SET payload=$1::jsonb WHERE record_id='contract'",[JSON.stringify(contract)]);
 const comm='C'.repeat(43),profile={id:'access-comm',empresa_id:scopeId,user_id:'comm',email_normalizado:'comm@example.invalid',nome:'Comercial teste',status:'ativo',arquivado:false,papel:'comercial',modulos_habilitados:['contratos'],categorias_responsabilidade:[]};
 await h.db.query("INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES('comm','comm@example.invalid',$1,true)",['scrypt.v1.'+'a'.repeat(32)+'.'+'b'.repeat(64)]);
 await h.db.query("INSERT INTO nextos_auth.membership VALUES ('comm',$1,'commercial',true)",[scopeId]);
 await h.db.query('INSERT INTO nextos_native.operational_profile VALUES($1,$2,$3,$4::jsonb)',[scopeId,'comm',profile.id,JSON.stringify(profile)]);
 await h.db.query("INSERT INTO nextos_auth.session(token_hash,identity_id,credential_version,expires_at) SELECT $1,id,credential_version,now()+interval '1 hour' FROM nextos_auth.identity WHERE id='comm'",[createHash('sha256').update(comm).digest('hex')]);
 return {comm,contract};
}
test('native contract generation derives amounts and dates, preserves payments and refuses destructive reconciliation',async t=>{
 const h=await harness(t),{comm,contract}=await automationFixture(h);
 const cmd={operation:'generate_contract_financial',contractId:contract.id,commandId:'contract-schedule-001'};
 assert.equal((await h.call(cmd,h.finance)).status,403);
 await h.db.query("UPDATE nextos_native.operational_automation_gate SET contract_schedule_ready=false");
 assert.equal((await h.call(cmd,comm)).status,503);
 await h.db.query("UPDATE nextos_native.operational_automation_gate SET contract_schedule_ready=true");
 assert.equal((await h.call({...cmd,installments:[]},comm)).status,400);
 h.failAudit();assert.equal((await h.call(cmd,comm)).status,503);h.restoreAudit();
 assert.equal((await h.db.query("SELECT count(*)::int AS n FROM nextos_native.operational_record WHERE resource='Financeiro' AND payload->>'contrato_id'='contract'")).rows[0].n,0);
 const created=await h.call(cmd,comm);assert.equal(created.status,200,JSON.stringify(created.body));
 assert.equal(created.body.summary.created,2);assert.equal(created.body.summary.expectedTotal,550);assert.equal(created.body.auditRecorded,true);
 const rows=(await h.db.query("SELECT payload FROM nextos_native.operational_record WHERE resource='Financeiro' AND payload->>'contrato_id'='contract' ORDER BY payload->>'data_vencimento'")).rows.map(x=>x.payload);
 assert.deepEqual(rows.map(x=>[x.data_vencimento,x.total_previsto]),[['2026-12-15',300],['2027-01-15',250]]);
 assert.equal((await h.call(cmd,comm)).body.idempotentReplay,true);
 assert.equal((await h.call({...cmd,commandId:'contract-schedule-002'},comm)).body.summary.created,0);
 const settled=await h.call({operation:'settle_financial',id:rows[0].id,commandId:'contract-paid-001',data:{valor:100,data_pagamento:'2026-12-14',metodo_pagamento:'pix'}},h.finance);
 assert.equal(settled.status,200,JSON.stringify(settled.body));
 const before=(await h.db.query("SELECT payload FROM nextos_native.operational_record WHERE resource='Financeiro' AND payload->>'contrato_id'='contract' ORDER BY record_id")).rows;
 const changed=await h.call({...cmd,commandId:'contract-schedule-003'},comm);
 assert.equal(changed.status,409);assert.deepEqual((await h.db.query("SELECT payload FROM nextos_native.operational_record WHERE resource='Financeiro' AND payload->>'contrato_id'='contract' ORDER BY record_id")).rows,before);
 await h.db.query("UPDATE nextos_native.operational_record SET payload=jsonb_set(payload,'{status_contrato}','\"pausado\"'::jsonb) WHERE record_id='contract'");
 assert.equal((await h.call({...cmd,commandId:'contract-schedule-004'},comm)).status,409);
});
test('native task recurrence reuses calendar and responsible rules, retries without duplication',async t=>{
 const h=await harness(t);
 const cmd={operation:'create_recurring_tasks',sourceTaskId:'task',commandId:'recurrence-fixture-001',data:{frequency:'monthly',interval:1,start_date:'2027-01-31',end_date:'2027-03-31',day_of_month:31}};
 assert.equal((await h.call(cmd)).status,409); // recording workflow is not repeatable
 await h.db.query("UPDATE nextos_native.operational_record SET payload=jsonb_set(payload,'{tipo}','\"outro\"'::jsonb) WHERE record_id='task'");
 assert.equal((await h.call(cmd)).status,403); // do not clone a budget as production
 await h.db.query("UPDATE nextos_native.operational_record SET payload=payload-'orcamento' WHERE record_id='task'");
 assert.equal((await h.call(cmd)).body.code,'OPERATIONAL_FIELD_REQUIRED');
 await h.db.query("UPDATE nextos_native.operational_record SET payload=payload||$1::jsonb WHERE record_id='task'",[JSON.stringify({prioridade:'normal',ciclo_mensal_id:'cycle'})]);
 assert.equal((await h.call({...cmd,sourceTaskId:'not-mine'})).status,403);
 assert.equal((await h.call({...cmd,empresaId:otherId})).status,403);
 h.failAudit();assert.equal((await h.call(cmd)).status,503);h.restoreAudit();
 assert.equal((await h.db.query("SELECT count(*)::int AS n FROM nextos_native.operational_record WHERE resource='Tarefa' AND payload ? 'prazo'")).rows[0].n,0);
 const r=await h.call(cmd);assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.summary.created,3);
 assert.deepEqual(r.body.records.map(x=>x.prazo),['2027-01-31','2027-02-28','2027-03-31']);
 assert.ok(r.body.records.every(x=>x.status==='pendente'&&x.responsavel_id==='access-prod'&&x.orcamento===undefined));
 const receipt=(await h.db.query("SELECT event_count,created_ids FROM nextos_native.operational_automation_command WHERE kind='task_recurrence'")).rows[0];
 assert.equal(receipt.event_count,6);assert.equal(receipt.created_ids.length,3);
 const retry=await h.call(cmd);assert.equal(retry.status,200,JSON.stringify(retry.body));assert.equal(retry.body.idempotentReplay,true);assert.equal(retry.body.summary.created,0);
 assert.equal((await h.call({...cmd,commandId:'recurrence-fixture-002'})).body.summary.created,0);
 assert.equal((await h.call({...cmd,data:{...cmd.data,end_date:'2027-04-30'}})).status,409);
 assert.equal((await h.db.query("SELECT count(*)::int AS n FROM nextos_native.operational_record WHERE resource='Tarefa' AND payload ? 'prazo'")).rows[0].n,3);
 await h.db.query("UPDATE nextos_native.operational_record SET payload=jsonb_set(payload,'{ciclo_mensal_id}','\"cycle\"'::jsonb) WHERE record_id='task'");
 await h.db.query("UPDATE nextos_native.operational_record SET payload=jsonb_set(payload,'{contrato_id}','\"contract\"'::jsonb) WHERE record_id='cycle'");
 await h.db.query("UPDATE nextos_native.operational_record SET payload=jsonb_set(payload,'{status_contrato}','\"pausado\"'::jsonb) WHERE record_id='contract'");
 assert.equal((await h.call({...cmd,commandId:'recurrence-fixture-003'})).body.code,'AUTOMATION_PARENT_CLOSED');
 const setContractWindow=async fields=>h.db.query("UPDATE nextos_native.operational_record SET payload=payload||$1::jsonb WHERE record_id='contract'",[JSON.stringify(fields)]);
 await setContractWindow({status_contrato:'ativo',data_inicio:'2027-01-01',data_fim:'2027-02-28'});
 const outside=await h.call({...cmd,commandId:'recurrence-fixture-004'});
 assert.equal(outside.status,409);assert.equal(outside.body.code,'RECURRENCE_OUTSIDE_CONTRACT_WINDOW');
 const before=await h.call({...cmd,commandId:'recurrence-fixture-005',data:{...cmd.data,start_date:'2026-12-31',end_date:'2027-01-31'}});
 assert.equal(before.status,409);assert.equal(before.body.code,'RECURRENCE_OUTSIDE_CONTRACT_WINDOW');
 await setContractWindow({data_fim:'2027-04-31'});
 assert.equal((await h.call({...cmd,commandId:'recurrence-fixture-006'})).body.code,'RECURRENCE_CONTRACT_WINDOW_INVALID');
 assert.equal((await h.db.query("SELECT count(*)::int AS n FROM nextos_native.operational_record WHERE resource='Tarefa' AND payload ? 'prazo'")).rows[0].n,3);
 assert.equal((await h.db.query("SELECT count(*)::int AS n FROM nextos_native.operational_automation_command WHERE command_id IN ('recurrence-fixture-004','recurrence-fixture-005','recurrence-fixture-006')")).rows[0].n,0);
 await setContractWindow({data_fim:'2027-04-30'});
 const active=await h.call({...cmd,commandId:'recurrence-fixture-007',data:{...cmd.data,start_date:'2027-04-30',end_date:'2027-04-30'}});
 assert.equal(active.status,200,JSON.stringify(active.body));assert.equal(active.body.summary.created,1);
 assert.equal(active.body.records[0].prazo,'2027-04-30');
});

test('original React session and workspace bridge only returns ready linked profiles',async t=>{
 const h=await harness(t);
 const session=await h.call({operation:'native_session',empresaId:undefined});
 assert.equal(session.status,200);
 assert.deepEqual(session.body.user,{id:'prod',email:'prod@example.invalid',role:'user'});
 const workspaces=await h.call({operation:'native_workspaces',empresaId:undefined});
 assert.equal(workspaces.status,200);assert.deepEqual(workspaces.body.workspaces.map(w=>w.empresaId),[scopeId]);
 const profile=await h.call({operation:'resolve_current_access'});
 assert.equal(profile.status,200);assert.equal(profile.body.allowed,true);assert.equal(profile.body.accessProfile.empresa_id,scopeId);assert.equal(profile.body.accessProfile.papel,'producao');assert.equal(profile.body.nativeAdmin,false);
 assert.equal((await h.call({operation:'resolve_current_access',empresaId:otherId})).status,403);
 assert.equal((await h.call({operation:'native_session',empresaId:undefined},'Z'.repeat(43))).status,401);
 assert.equal((await h.call({operation:'native_workspaces'})).status,400);
 h.failAudit();assert.equal((await h.call({operation:'native_session',empresaId:undefined})).status,503);h.restoreAudit();
 await h.db.query("UPDATE nextos_native.operational_company SET read_ready=false WHERE company_id=$1",[scopeId]);
 assert.equal((await h.call({operation:'native_session',empresaId:undefined})).status,401);
});

test('original responsible directory and script evidence preserve role, plan and tenant projections',async t=>{
 const h=await harness(t);
 const directory=await h.call({operation:'list_responsible_directory',resource:'Tarefa'});
 assert.equal(directory.status,200);
 assert.deepEqual(directory.body.profiles.map(x=>x.id).sort(),['access-fin','access-prod']);
 assert.ok(directory.body.profiles.every(x=>x.email===undefined&&x.email_normalizado===undefined&&x.whatsapp_numero_autorizado===undefined));
 assert.ok(directory.body.profiles.find(x=>x.id==='access-prod').eligibleResources.includes('Tarefa'));
 assert.equal((await h.call({operation:'list_responsible_directory',resource:'Tarefa'},h.finance)).status,403);
 assert.equal((await h.call({operation:'list_responsible_directory',resource:'Tarefa',empresaId:otherId})).status,403);
 assert.equal((await h.call({operation:'list_responsible_directory',resource:'UsuarioAcesso'})).status,400);
 await h.db.query("UPDATE nextos_auth.membership SET enabled=false WHERE identity_id='fin' AND company_id=$1",[scopeId]);
 assert.deepEqual((await h.call({operation:'list_responsible_directory',resource:'Tarefa'})).body.profiles.map(x=>x.id),['access-prod']);
 h.failAudit();assert.equal((await h.call({operation:'list_responsible_directory',resource:'Tarefa'})).status,503);h.restoreAudit();
 for(const [id,company] of [['script-owned',scopeId],['script-foreign',otherId]]){
  await h.db.query("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,'RoteiroGeracao',$2,$3::jsonb)",[company,id,JSON.stringify({id,empresa_id:company,ciclo_mensal_id:'cycle',quantidade_roteiros:2,titulos:['A','B'],fixture_private:'not projected'})]);
 }
 assert.equal((await h.call({operation:'list_resources',resources:['RoteiroGeracao']})).status,403);
 await h.db.query("UPDATE nextos_native.operational_profile SET payload=jsonb_set(payload,'{modulos_habilitados}','[\"tarefas\",\"ciclos\",\"roteiros_ia\"]'::jsonb) WHERE profile_id='access-prod'");
 const scripts=await h.call({operation:'list_resources',resources:['RoteiroGeracao'],filters:{RoteiroGeracao:{ciclo_mensal_id:'cycle'}}});
 assert.equal(scripts.status,200,JSON.stringify(scripts.body));assert.deepEqual(scripts.body.resources.RoteiroGeracao.map(r=>r.id),['script-owned']);
 assert.equal(scripts.body.resources.RoteiroGeracao[0].fixture_private,undefined);
 assert.equal((await h.call({operation:'get_record',resource:'RoteiroGeracao',id:'script-foreign'})).status,404);
});

test('native Agenda creates, edits, archives and restores with atomic calendar queue and stable replay',async t=>{
 const h=await harness(t);
 await h.db.query('INSERT INTO nextos_native.agenda_gate VALUES($1,true)',[scopeId]);
 await h.db.query("UPDATE nextos_native.operational_record SET payload=payload||$1::jsonb WHERE company_id=$2 AND record_id='task'",[JSON.stringify({ciclo_mensal_id:'cycle'}),scopeId]);
 const body={operation:'command',resource:'Agenda',action:'create',commandId:'agenda-test-001',data:{titulo:'Reuniao teste',tipo:'reuniao',ciclo_mensal_id:'cycle',tarefa_id:'task',responsavel_id:'access-prod',data:'2026-12-28',hora_inicio:'09:00',hora_fim:'10:00',status:'agendado'}};
 assert.equal((await h.call(body,h.finance)).status,403);
 assert.equal((await h.call({...body,empresaId:otherId})).status,403);
 assert.equal((await h.call({...body,data:{...body.data,tarefa_id:'foreign-task'}})).status,400);
 assert.equal((await h.call({...body,data:{...body.data,hora_fim:'08:00'}})).status,422);
 h.failAudit();assert.equal((await h.call(body)).status,503);h.restoreAudit();
 assert.equal((await h.db.query('SELECT count(*)::int AS n FROM nextos_native.calendar_sync_job')).rows[0].n,0);
 const result=await h.call(body);assert.equal(result.status,200,JSON.stringify(result.body));
 const id=result.body.record.id;
 assert.equal(result.body.record.status,'agendado');assert.equal(result.body.googleSync.queued,true);assert.equal(result.body.googleSync.synced,false);
 const replay=await h.call(body);assert.equal(replay.status,200,JSON.stringify(replay.body));assert.equal(replay.body.record.id,id);assert.equal(replay.body.idempotentReplay,true);
 assert.equal((await h.call({...body,data:{...body.data,titulo:'Outro'}})).status,409);
 const edit={operation:'command',resource:'Agenda',action:'update',id,commandId:'agenda-test-002',data:{hora_inicio:'10:30',hora_fim:'11:30'}};
 assert.equal((await h.call(edit)).status,200);
 assert.equal((await h.call({operation:'get_record',resource:'Agenda',id})).body.record.hora_inicio,'10:30');
 assert.equal((await h.db.query('SELECT revision::int AS rev,attempts,status FROM nextos_native.calendar_sync_job')).rows[0].rev,2);
 assert.equal((await h.call({operation:'command',resource:'Agenda',action:'archive',id,commandId:'agenda-test-003',reason:'Teste'})).status,200);
 assert.equal((await h.call({operation:'get_record',resource:'Agenda',id})).body.record.arquivado,true);
 assert.equal((await h.call({...edit,commandId:'agenda-test-005'})).status,409);
 assert.equal((await h.call({operation:'command',resource:'Agenda',action:'restore',id,commandId:'agenda-test-004'})).status,200);
 const row=(await h.db.query("SELECT payload,revision::int AS rev FROM nextos_native.operational_record WHERE resource='Agenda'")).rows[0];
 assert.equal(row.rev,4);assert.equal(row.payload.arquivado,false);assert.equal(row.payload.hora_inicio,'10:30');assert.equal(row.payload.tarefa_id,'task');
 assert.equal((await h.db.query("SELECT payload FROM nextos_native.operational_record WHERE record_id='task'")).rows[0].payload.status,'pendente');
 assert.deepEqual((await h.db.query('SELECT revision::int AS rev,status,attempts FROM nextos_native.calendar_sync_job')).rows,[{rev:4,status:'pending',attempts:0}]);
 assert.equal((await h.db.query('SELECT count(*)::int AS n FROM nextos_native.agenda_command')).rows[0].n,4);
});

test('original CRM lifecycle writes canonical and listing atomically with grants and durable replay',async t=>{
 const h=await harness(t),adminToken='A'.repeat(43),commercialToken='C'.repeat(43);
 for(const [actor,role,papel,raw] of [['crm-admin','admin','admin',adminToken],['crm-commercial','commercial','comercial',commercialToken]]){
  const email=actor+'@example.invalid',profile={id:'profile-'+actor,empresa_id:scopeId,user_id:actor,email_normalizado:email,status:'ativo',arquivado:false,papel,modulos_habilitados:['clientes'],categorias_responsabilidade:[]};
  await h.db.query('INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES($1,$2,$3,true)',[actor,email,'scrypt.v1.'+'a'.repeat(32)+'.'+'b'.repeat(64)]);
  await h.db.query('INSERT INTO nextos_auth.membership VALUES($1,$2,$3,true)',[actor,scopeId,role]);
  await h.db.query('INSERT INTO nextos_native.operational_profile VALUES($1,$2,$3,$4::jsonb)',[scopeId,actor,profile.id,JSON.stringify(profile)]);
  await h.db.query("INSERT INTO nextos_auth.session(token_hash,identity_id,credential_version,expires_at) SELECT $1,id,credential_version,now()+interval '1 hour' FROM nextos_auth.identity WHERE id=$2",[createHash('sha256').update(raw).digest('hex'),actor]);
  await h.db.query('INSERT INTO nextos_read_model.staff_client_grant VALUES($1,$2)',[scopeId,actor]);
  await h.db.query('INSERT INTO nextos_native.crm_write_grant VALUES($1,$2)',[scopeId,actor]);
 }
 await h.db.query('INSERT INTO nextos_native.crm_gate VALUES($1,false)',[scopeId]);
 const create={operation:'command',resource:'Cliente',action:'create',commandId:'crm-lifecycle-001',data:{nome:'Cliente teste',tipo_pessoa:'pf',status:'lead'}};
 assert.equal((await h.call(create,adminToken)).status,503);
 await h.db.query('UPDATE nextos_native.crm_gate SET write_ready=true WHERE company_id=$1',[scopeId]);
 assert.equal((await h.call(create)).status,403);
 assert.equal((await h.call({...create,empresaId:otherId},adminToken)).status,403);
 assert.equal((await h.call({...create,data:{...create.data,status:'ativo'}},adminToken)).status,422);
 const result=await h.call(create,commercialToken);assert.equal(result.status,200,JSON.stringify(result.body));
 const id=result.body.record.id;
 assert.equal((await h.call(create,commercialToken)).body.idempotentReplay,true);
 assert.equal((await h.call({...create,data:{...create.data,nome:'Diferente'}},commercialToken)).status,409);
 assert.equal(result.body.record.native_revision,'1');
 const snapshot={operation:'get_record',resource:'Cliente',id};
 assert.equal((await h.call(snapshot,commercialToken)).body.record.native_revision,'1');
 assert.equal((await h.call({operation:'list_resources',resources:['Cliente']},commercialToken)).body.resources.Cliente.find(row=>row.id===id).native_revision,'1');
 const edit={operation:'command',resource:'Cliente',action:'update',id,commandId:'crm-lifecycle-002',data:{nome:'Nome atualizado'}};
 const omitted=await h.call(edit,commercialToken);
 assert.equal(omitted.status,409);assert.equal(omitted.body.code,'CRM_VERSION_REQUIRED');
 for(const expectedRevision of [1,'0','01','9223372036854775808'])assert.equal((await h.call({...edit,expectedRevision},commercialToken)).status,400);
 const versioned={...edit,expectedRevision:'1'};
 h.failAudit();assert.equal((await h.call(versioned,commercialToken)).status,503);h.restoreAudit();
 assert.equal((await h.db.query('SELECT display_name FROM nextos_read_model.client_summary WHERE client_id=$1',[id])).rows[0].display_name,'Cliente teste');
 const edited=await h.call(versioned,commercialToken);assert.equal(edited.status,200,JSON.stringify(edited.body));assert.equal(edited.body.record.native_revision,'2');
 const obsolete=await h.call({...versioned,commandId:'crm-stale-second-tab-01',data:{nome:'Nome obsoleto'}},commercialToken);
 assert.equal(obsolete.status,409);assert.equal(obsolete.body.code,'CRM_VERSION_CONFLICT');
 assert.equal((await h.call({...versioned,expectedRevision:'2'},commercialToken)).body.code,'COMMAND_REPLAY_CONFLICT');
 const same=await h.call(versioned,commercialToken);assert.equal(same.status,200);assert.equal(same.body.idempotentReplay,true);assert.equal(same.body.record.native_revision,'2');
 const archive={operation:'command',resource:'Cliente',action:'archive',id,commandId:'crm-lifecycle-003',data:{arquivado:true,arquivado_por:'forged',motivo_arquivamento:'QA'}};
 assert.equal((await h.call(archive,commercialToken)).status,403);
 const archived=await h.call(archive,adminToken);assert.equal(archived.status,200,JSON.stringify(archived.body));assert.equal(archived.body.record.arquivado_por,'crm-admin');
 assert.equal((await h.call({...versioned,expectedRevision:'3',commandId:'crm-lifecycle-004'},adminToken)).status,409);
 const restore={operation:'command',resource:'Cliente',action:'restore',id,commandId:'crm-lifecycle-005',data:{arquivado:false,arquivado_em:'',arquivado_por:'',motivo_arquivamento:''}};
 const restored=await h.call(restore,adminToken);assert.equal(restored.status,200,JSON.stringify(restored.body));assert.equal(restored.body.record.arquivado,false);
 assert.deepEqual((await h.db.query('SELECT display_name,archived FROM nextos_read_model.client_summary WHERE client_id=$1',[id])).rows,[{display_name:'Nome atualizado',archived:false}]);
 assert.equal((await h.db.query('SELECT revision::int AS n FROM nextos_native.client WHERE client_id=$1',[id])).rows[0].n,4);
 assert.equal((await h.db.query('SELECT count(*)::int AS n FROM nextos_native.crm_lifecycle_command')).rows[0].n,4);
});

test('bounded contract, project and task lifecycle uses original authorization, projections and audit',async t=>{
 const h=await harness(t),adminToken='M'.repeat(43),actor='module-admin',profileId='access-module-admin',email=actor+'@example.invalid';
 await h.db.query('INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES($1,$2,$3,true)',[actor,email,'scrypt.v1.'+'a'.repeat(32)+'.'+'b'.repeat(64)]);
 await h.db.query('INSERT INTO nextos_auth.membership VALUES($1,$2,$3,true)',[actor,scopeId,'admin']);
 await h.db.query('INSERT INTO nextos_native.operational_profile VALUES($1,$2,$3,$4::jsonb)',[scopeId,actor,profileId,JSON.stringify({id:profileId,empresa_id:scopeId,user_id:actor,email_normalizado:email,nome:'Admin QA',status:'ativo',arquivado:false,papel:'admin',modulos_habilitados:['clientes','contratos','projetos','tarefas','ciclos'],categorias_responsabilidade:[]})]);
 await h.db.query("INSERT INTO nextos_auth.session(token_hash,identity_id,credential_version,expires_at) SELECT $1,id,credential_version,now()+interval '1 hour' FROM nextos_auth.identity WHERE id=$2",[createHash('sha256').update(adminToken).digest('hex'),actor]);
 await h.db.query('INSERT INTO nextos_native.client(company_id,client_id,payload) VALUES($1,$2,$3::jsonb)',[scopeId,'module-client',JSON.stringify({id:'module-client',empresa_id:scopeId,nome:'Cliente QA',tipo_pessoa:'pf',status:'lead',arquivado:false})]);
 const cmd=(resource,action,commandId,data,id)=>({operation:'command',resource,action,commandId,data,id});
 const contract=cmd('Contrato','create','module-contract-01',{nome_contrato:'Contrato QA',cliente_id:'module-client',status_contrato:'proposta',valor_mensal:100});
 assert.equal((await h.call(contract,adminToken)).status,503);
 for(const resource of ['Contrato','Projeto'])await h.db.query('INSERT INTO nextos_native.module_lifecycle_gate VALUES($1,$2,true)',[scopeId,resource]);
 assert.equal((await h.call({...contract,empresaId:otherId},adminToken)).status,403);
 const saved=await h.call(contract,adminToken);assert.equal(saved.status,200,JSON.stringify(saved.body));
 assert.equal((await h.call(contract,adminToken)).body.idempotentReplay,true);
 const contractId=saved.body.record.id;
 assert.equal((await h.call(cmd('Contrato','update','module-contract-02',{status_contrato:'ativo'},contractId),adminToken)).status,409);
 const edited=await h.call(cmd('Contrato','update','module-contract-03',{observacoes:'Revisado'},contractId),adminToken);assert.equal(edited.status,200,JSON.stringify(edited.body));
 const project=cmd('Projeto','create','module-project-01',{nome_projeto:'Projeto QA',cliente_id:'module-client',responsavel_id:profileId,status:'planejamento'});
 const ps=await h.call(project,adminToken);assert.equal(ps.status,200,JSON.stringify(ps.body));const projectId=ps.body.record.id;
 assert.equal((await h.call(project,adminToken)).body.idempotentReplay,true);
 const pe=cmd('Projeto','update','module-project-02',{nome_projeto:'Projeto editado'},projectId);
 h.failAudit();assert.equal((await h.call(pe,adminToken)).status,503);h.restoreAudit();
 assert.equal((await h.db.query('SELECT title FROM nextos_read_model.project WHERE project_id=$1',[projectId])).rows[0].title,'Projeto QA');
 assert.equal((await h.call(pe,adminToken)).status,200);
 assert.equal((await h.call(cmd('Projeto','update','module-project-03',{status:'concluido'},projectId),adminToken)).status,409);
 const task=cmd('Tarefa','create','module-task-01',{titulo:'Tarefa QA',projeto_id:projectId,cliente_id:'module-client',tipo:'outro',status:'pendente',prioridade:'normal',prazo:'2027-01-04',responsavel_id:profileId,concluida:false});
 await h.db.query("INSERT INTO nextos_native.module_lifecycle_gate VALUES($1,'Tarefa',true)",[scopeId]);
 assert.equal((await h.call(task,adminToken)).status,503);
 for(const [resource,id,tag] of [['Projeto',projectId,'project'],['Contrato',contractId,'contract']]){
  const archived=await h.call(cmd(resource,'archive','module-'+tag+'-archive',{arquivado:true,arquivado_por:'forged'},id),adminToken);
  assert.equal(archived.status,200,JSON.stringify(archived.body));assert.equal(archived.body.record.arquivado_por,actor);
  const restored=await h.call(cmd(resource,'restore','module-'+tag+'-restore',{arquivado:false},id),adminToken);
  assert.equal(restored.status,200,JSON.stringify(restored.body));assert.equal(restored.body.record.arquivado,false);
 }
 assert.deepEqual((await h.db.query('SELECT title,archived FROM nextos_read_model.project WHERE project_id=$1',[projectId])).rows,[{title:'Projeto editado',archived:false}]);
 assert.equal((await h.db.query('SELECT count(*)::int AS n FROM nextos_native.module_lifecycle_command WHERE responsible_after=$1',[profileId])).rows[0].n,1);
 // Explicit second gate: the original fixed-cost expense and project transition
 // must either both persist with their receipts or both roll back.
 const editCost=cmd('Projeto','update','module-project-cost-01',{custo_interno:0},projectId);
 assert.equal((await h.call(editCost,adminToken)).status,200);
 const projectRevision=async id=>(await h.call({operation:'list_resources',resources:['Projeto']},adminToken)).body.resources.Projeto.find(row=>row.id===id).native_revision;
 const staleRevision=await projectRevision(projectId);
 const currentCost=cmd('Projeto','update','module-project-cost-new',{custo_interno:125.75},projectId);
 assert.equal((await h.call(currentCost,adminToken)).status,200);
 const close={...cmd('Projeto','update','module-project-cost-02',{status:'concluido'},projectId),expectedRevision:await projectRevision(projectId)};
 assert.equal((await h.call(close,adminToken)).status,409);
 await h.db.query('INSERT INTO nextos_native.project_completion_gate VALUES($1,true)',[scopeId]);
 const {expectedRevision:_,...missingRevision}=close;
 assert.equal((await h.call(missingRevision,adminToken)).body.code,'PROJECT_REVISION_REQUIRED');
 const stale=await h.call({...close,expectedRevision:staleRevision,data:{status:'concluido',custo_interno:0}},adminToken);
 assert.equal(stale.status,409);
 assert.equal(stale.body.code,'PROJECT_REVISION_CHANGED');
 assert.equal((await h.db.query("SELECT payload FROM nextos_native.operational_record WHERE resource='Projeto' AND record_id=$1",[projectId])).rows[0].payload.custo_interno,125.75);
 h.failAudit();assert.equal((await h.call(close,adminToken)).status,503);h.restoreAudit();
 assert.equal((await h.db.query("SELECT count(*)::int AS n FROM nextos_native.operational_record WHERE resource='Financeiro' AND payload->>'projeto_id'=$1",[projectId])).rows[0].n,0);
 assert.equal((await h.db.query('SELECT status FROM nextos_read_model.project WHERE project_id=$1',[projectId])).rows[0].status,'planejamento');
 const closed=await h.call(close,adminToken);assert.equal(closed.status,200,JSON.stringify(closed.body));
 assert.equal(closed.body.record.status,'concluido');
 assert.equal((await h.call(close,adminToken)).body.idempotentReplay,true);
 const note=await h.call(cmd('Projeto','update','module-project-cost-03',{observacoes:'Encerrado QA'},projectId),adminToken);assert.equal(note.status,200,JSON.stringify(note.body));
 assert.equal((await h.call(cmd('Projeto','update','module-project-cost-04',{custo_interno:200},projectId),adminToken)).status,409);
 assert.equal((await h.call(cmd('Projeto','update','module-project-cost-05',{status:'em_andamento'},projectId),adminToken)).status,409);
 const expenses=(await h.db.query("SELECT payload FROM nextos_native.operational_record WHERE resource='Financeiro' AND payload->>'projeto_id'=$1",[projectId])).rows;
 assert.equal(expenses.length,1);assert.equal(expenses[0].payload.total_previsto,125.75);assert.equal(expenses[0].payload.status_pagamento,'pago');
 const rec=(await h.db.query('SELECT cost_cents::int AS cents,movement_id FROM nextos_native.project_completion_receipt WHERE project_id=$1',[projectId])).rows;
 assert.deepEqual(rec,[{cents:12575,movement_id:expenses[0].payload.id}]);
 assert.equal((await h.db.query('SELECT status FROM nextos_read_model.project WHERE project_id=$1',[projectId])).rows[0].status,'concluido');

 const zero=await h.call(cmd('Projeto','create','module-project-zero-01',{
  nome_projeto:'Projeto legado sem custo',cliente_id:'module-client',responsavel_id:profileId,status:'planejamento',custo_interno:0
 }),adminToken);assert.equal(zero.status,200,JSON.stringify(zero.body));
 const zeroId=zero.body.record.id,oldExpense={...expenses[0].payload,id:'project-cost-legacy-zero',projeto_id:zeroId,chave_idempotencia:'custo-interno:projeto:'+zeroId};
 await h.db.query("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,'Financeiro',$2,$3::jsonb)",
  [scopeId,oldExpense.id,JSON.stringify(oldExpense)]);
 const blockedZero=await h.call({...cmd('Projeto','update','module-project-zero-02',{status:'concluido'},zeroId),expectedRevision:await projectRevision(zeroId)},adminToken);
 assert.equal(blockedZero.status,409,JSON.stringify(blockedZero.body));
 assert.equal(blockedZero.body.code,'PROJECT_COST_RECONCILIATION_REQUIRED');
 assert.equal((await h.db.query('SELECT status FROM nextos_read_model.project WHERE project_id=$1',[zeroId])).rows[0].status,'planejamento');
 assert.deepEqual((await h.db.query("SELECT payload FROM nextos_native.operational_record WHERE company_id=$1 AND resource='Financeiro' AND record_id=$2",[scopeId,oldExpense.id])).rows[0].payload,oldExpense);
 assert.equal((await h.db.query('SELECT count(*)::int AS n FROM nextos_native.project_completion_receipt WHERE project_id=$1',[zeroId])).rows[0].n,0);
 const clean=await h.call(cmd('Projeto','create','module-project-zero-03',{
  nome_projeto:'Projeto novo sem custo',cliente_id:'module-client',responsavel_id:profileId,status:'planejamento',custo_interno:0
 }),adminToken);assert.equal(clean.status,200,JSON.stringify(clean.body));
 const cleanId=clean.body.record.id;
 const closedZero=await h.call({...cmd('Projeto','update','module-project-zero-04',{status:'concluido'},cleanId),expectedRevision:await projectRevision(cleanId)},adminToken);
 assert.equal(closedZero.status,200,JSON.stringify(closedZero.body));
 assert.deepEqual((await h.db.query('SELECT cost_cents::int AS cents,movement_id FROM nextos_native.project_completion_receipt WHERE project_id=$1',[cleanId])).rows,[{cents:0,movement_id:null}]);

});

test('native Push registers authorized devices and stores encrypted credentials',async t=>{
 const ecdh=createECDH('prime256v1');ecdh.generateKeys();
 const publicKey=ecdh.getPublicKey().toString('base64url'),h=await harness(t,{push:{key:Buffer.alloc(32,8),publicKey}});
 const cmd=(pushOperation,other={})=>({operation:'native_push',pushOperation,...other});
 assert.deepEqual((await h.call(cmd('config'))).body,{configured:false,publicKey:'',canUnsubscribe:true});
 const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/qa-device',keys:{p256dh:publicKey,auth:randomBytes(16).toString('base64url')}};
 assert.equal((await h.call(cmd('subscribe',{subscription}))).status,503);
 await h.db.query('INSERT INTO nextos_native.push_gate VALUES($1,true)',[scopeId]);
 assert.deepEqual((await h.call(cmd('config'))).body,{configured:true,publicKey,canUnsubscribe:true});
 assert.equal((await h.call(cmd('subscribe',{subscription:{...subscription,endpoint:'https://127.0.0.1/admin'}}))).status,400);
 assert.equal((await h.call(cmd('subscribe',{subscription:{...subscription,keys:{...subscription.keys,auth:'bad'}}}))).status,400);
 const first=await h.call(cmd('subscribe',{subscription}));assert.equal(first.status,200,JSON.stringify(first.body));
 const replay=await h.call(cmd('subscribe',{subscription}));assert.equal(replay.body.subscriptionId,first.body.subscriptionId);
 assert.equal((await h.call(cmd('subscribe',{subscription}),h.finance)).status,409);
 assert.equal((await h.call(cmd('unsubscribe',{endpoint:subscription.endpoint}),h.finance)).body.updated,0);
 const rows=(await h.db.query('SELECT * FROM nextos_native.push_subscription')).rows;
 assert.equal(rows.length,1);assert.equal(rows[0].active,true);
 assert.ok(!JSON.stringify(rows).includes(subscription.endpoint));assert.ok(!JSON.stringify(rows).includes(subscription.keys.auth));
 h.failAudit();assert.equal((await h.call(cmd('unsubscribe',{endpoint:subscription.endpoint}))).status,503);h.restoreAudit();
 assert.equal((await h.db.query('SELECT active FROM nextos_native.push_subscription')).rows[0].active,true);
 await h.db.query('UPDATE nextos_native.push_gate SET enabled=false WHERE company_id=$1',[scopeId]);
 assert.equal((await h.call(cmd('subscribe',{subscription}))).status,503);
 assert.equal((await h.call(cmd('unsubscribe',{endpoint:subscription.endpoint}))).body.updated,1);
 assert.equal((await h.call(cmd('unsubscribe',{endpoint:subscription.endpoint}))).body.updated,0);
});


test('private runtime performs authenticated push opt-out without allowing enrollment, even with a true gate',async t=>{
 const key=randomBytes(32);
 const ecdh=createECDH('prime256v1');ecdh.generateKeys();
 const publicKey=ecdh.getPublicKey().toString('base64url');
 const h=await harness(t,{push:{key,publicKey}});
 const endpoint='https://fcm.googleapis.com/fcm/send/existing-test-device';
 const cmd=(pushOperation,extra={})=>({operation:'native_push',empresaId:scopeId,pushOperation,...extra});
 await h.db.query('INSERT INTO nextos_native.push_gate VALUES($1,true)',[scopeId]);
 const subscription={endpoint,keys:{p256dh:publicKey,auth:randomBytes(16).toString('base64url')}};
 assert.equal((await h.call(cmd('subscribe',{subscription}))).status,200);
 const origin='https://nextflowss.com',database='nextos_migration_p0_20261216';
 assert.equal(parsePrivateSettings({database,port:18443}).pushOptOut,undefined);
 assert.equal(parsePrivateSettings({database,port:18443,pushOptOut:true}).pushOptOut,true);
 for(const invalid of [{database:'nextos',pushOptOut:true},{database,pushOptOut:'true'},{database:'nextos_migration_sales_push',salesSandbox:true,pushOptOut:true}])
  assert.throws(()=>parsePrivateSettings({port:18443,...invalid}),/CONFIG_INVALID/);
 const pools=Object.fromEntries(Object.keys(privateRoles).map(role=>[role,{query:async()=>assert.fail(role+' unexpectedly used')}]));
 const scopes=[];
 pools.operational={query:h.db.query,connect:async()=>({...h.db,release(broken){scopes.push(broken);}})};
 pools.audit={query:async()=>({rowCount:1})};
 const keys=Object.fromEntries(['audit','limiter','identifier','portal','crm','operational'].map(name=>[name,randomBytes(32)]));
 const configuration={origin,pools,keys,google:{clientId:'fixture.apps.googleusercontent.com',clientSecret:'fixture-unused'}};
 await assert.rejects(createPrivateHandler({...configuration,pushOptOutKey:keys.operational}),/CONFIG_INVALID/);
 // The DB owner cannot pass the opt-out preflight: it can write the gate.
 await assert.rejects(checkPrivatePushOptOutRole(h.db),/ROLE_INVALID/);
 const sql=statement=>h.db.query(statement);
 await sql('CREATE ROLE nextos_runtime_push_optout NOINHERIT');
 await sql('GRANT USAGE ON SCHEMA nextos_native,nextos_auth TO nextos_runtime_push_optout');
 await sql('GRANT SELECT ON nextos_auth.session, nextos_auth.membership TO nextos_runtime_push_optout');
 await sql('GRANT SELECT(id,email,enabled,credential_version) ON nextos_auth.identity TO nextos_runtime_push_optout');
 await sql('GRANT SELECT ON nextos_native.operational_company,nextos_native.operational_profile TO nextos_runtime_push_optout');
 await sql('GRANT SELECT(company_id,identity_id,endpoint_hash,active),UPDATE(active,disabled_at,last_seen_at) ON nextos_native.push_subscription TO nextos_runtime_push_optout');
 await sql('SET ROLE nextos_runtime_push_optout');
 const enabled=await createPrivateHandler({...configuration,pushOptOutKey:key});
 const closed=await createPrivateHandler(configuration);
 async function request(handler,body,raw=token){
  const path=body?'/api/v1/native/authorized-data':'/health/ready';
  const headers={host:'nextflowss.com',origin,'content-type':'application/json'};
  if(raw)headers.cookie='__Host-nextos_staff='+raw;
  const request={method:body?'POST':'GET',url:path,headers,socket:{encrypted:true},resume(){},async *iterator(){yield Buffer.from(JSON.stringify(body));}};
  const output={};
  await handler(request,{writeHead(status){output.status=status;this.headersSent=true;},end(data){output.body=JSON.parse(data);}});
  return output;
 }
 assert.equal((await request(enabled)).status,503);
 assert.deepEqual((await request(closed,cmd('config'))).body,{configured:false,publicKey:''});
 assert.deepEqual((await request(enabled,cmd('config'))).body,{configured:false,publicKey:'',canUnsubscribe:true});
 assert.equal((await request(enabled,cmd('subscribe',{subscription}))).status,503);
 assert.equal((await request(enabled,cmd('unsubscribe',{endpoint}),null)).status,401);
 assert.equal((await request(enabled,{...cmd('unsubscribe',{endpoint}),empresaId:otherId})).status,403);
 assert.deepEqual((await request(enabled,cmd('unsubscribe',{endpoint}),h.finance)).body,{ok:true,updated:0});
 assert.deepEqual((await request(enabled,cmd('unsubscribe',{endpoint}))).body,{ok:true,updated:1});
 assert.deepEqual((await request(enabled,cmd('unsubscribe',{endpoint}))).body,{ok:true,updated:0});
 assert.deepEqual((await sql('SELECT active FROM nextos_native.push_subscription')).rows,[{active:false}]);
 assert.ok(scopes.every(broken=>broken===false));
 await sql('RESET ROLE');
 assert.deepEqual((await sql('SELECT enabled FROM nextos_native.push_gate')).rows,[{enabled:true}]);
 await sql('GRANT UPDATE(enabled) ON nextos_native.push_gate TO nextos_runtime_push_optout');
 await sql('SET ROLE nextos_runtime_push_optout');
 await assert.rejects(createPrivateHandler({...configuration,pushOptOutKey:key}),/ROLE_INVALID/);
 await sql('RESET ROLE');
 await sql('REVOKE UPDATE(enabled) ON nextos_native.push_gate FROM nextos_runtime_push_optout');
 await sql('GRANT UPDATE(identity_id) ON nextos_native.push_subscription TO nextos_runtime_push_optout');
 await sql('SET ROLE nextos_runtime_push_optout');
 await assert.rejects(createPrivateHandler({...configuration,pushOptOutKey:key}),/ROLE_INVALID/);
 await sql('RESET ROLE');
});


test('original native /os branding and proposal issuer read reconciled PostgreSQL rows with tenant and legal scope',async t=>{
 const h=await harness(t);
 const canonical={id:'issuer-record',empresa_id:scopeId,config_key:'next_legal_contracting_party',
  nome_fantasia:'Next Teste',razao_social:'Next Teste Ltda',logo_url:'/next-logo-black.webp',
  cpf_cnpj:'00.000.000/0001-00',endereco:'Rua Exemplo',token:'excluded-canonical-private-property'};
 const reviewed={expectedSources:{[scopeId]:canonical.id,[otherId]:null},source:[canonical]};
 const [primary,empty]=planNativeCompanyIdentity(reviewed);
 assert.deepEqual(empty,{company_id:otherId,source_id:null,payload:{}});
 assert.ok(!Object.hasOwn(primary.payload,'token'));
 for(const row of [{...canonical,empresa_id:otherId},{...canonical,logo_url:'javascript:bad'},
  {...canonical,logo_url:'//elsewhere.invalid/logo.png'},{...canonical,logo_url:'https://user:pass@elsewhere.invalid/logo.png'}])
  assert.throws(()=>planNativeCompanyIdentity({...reviewed,source:[row]}),/NOT_RECONCILED/);
 assert.throws(()=>planNativeCompanyIdentity({...reviewed,source:[canonical,canonical]}),/NOT_RECONCILED/);
 assert.throws(()=>planNativeCompanyIdentity({...reviewed,source:[]}),/NOT_RECONCILED/);
 await h.exec('CREATE ROLE nextos_app_operational NOINHERIT');
 await h.exec(await readFile(new URL('./native-company-identity.sql',import.meta.url),'utf8'));
 const db='nextos_migration_branding';
 // PGlite holds its test schema in template1. Restrict this override to the
 // isolated target identity check; the import and ACLs execute actual SQL.
 const operator={query:(sql,args)=>sql==='SELECT current_database() AS database'?Promise.resolve({rows:[{database:db}]}):h.db.query(sql,args)};
 await assert.rejects(importNativeCompanyIdentity({db:operator,database:'nextos',...reviewed}),/NOT_RECONCILED/);
 await assert.rejects(importNativeCompanyIdentity({db:h.db,database:db,...reviewed}),/NOT_RECONCILED/);
 assert.deepEqual(await importNativeCompanyIdentity({db:operator,database:db,...reviewed}),{matched:2,inserted:2});
 assert.deepEqual(await importNativeCompanyIdentity({db:operator,database:db,...reviewed}),{matched:2,inserted:0});
 await assert.rejects(importNativeCompanyIdentity({db:operator,database:db,...reviewed,source:[{...canonical,razao_social:'wrong'}]}),/NOT_RECONCILED/);
 const sql=statement=>h.db.query(statement);
 await sql('GRANT USAGE ON SCHEMA nextos_native,nextos_auth TO nextos_app_operational');
 await sql('GRANT SELECT ON nextos_auth.session,nextos_auth.membership TO nextos_app_operational');
 await sql('GRANT SELECT(id,email,enabled,credential_version) ON nextos_auth.identity TO nextos_app_operational');
 await sql('GRANT SELECT ON nextos_native.operational_company,nextos_native.operational_profile TO nextos_app_operational');
 const origin='https://nextflowss.com',companyIdentityRead=true;
 const pools=Object.fromEntries(Object.keys(privateRoles).map(role=>[role,{query:async()=>assert.fail(role+' unexpectedly used')}]));
 pools.operational={query:h.db.query,connect:async()=>({...h.db,release(){}})};
 let audited=0,availableAudit=true;
 pools.audit={query:async()=>{if(!availableAudit)throw Error('offline');audited++;return {rowCount:1};}};
 const keys=Object.fromEntries(['audit','limiter','identifier','portal','crm','operational'].map(name=>[name,randomBytes(32)]));
 const configuration={origin,pools,keys,google:{clientId:'fixture.apps.googleusercontent.com',clientSecret:'unused'}};
 const settings={database:db,port:18443};
 assert.equal(parsePrivateSettings(settings).companyIdentityRead,undefined);
 assert.equal(parsePrivateSettings({...settings,companyIdentityRead:true}).companyIdentityRead,true);
 assert.throws(()=>parsePrivateSettings({...settings,database:'nextos',companyIdentityRead:true}),/CONFIG_INVALID/);
 await assert.rejects(createPrivateHandler({...configuration,companyIdentityRead}),/ROLE_INVALID/);
 await sql('SET ROLE nextos_app_operational');
 const open=await createPrivateHandler({...configuration,companyIdentityRead});
 const closed=await createPrivateHandler(configuration);
 let readinessStatus;
 await open({method:'GET',url:'/health/ready',headers:{host:'nextflowss.com'},socket:{encrypted:true}},
  {writeHead(status){readinessStatus=status;},end(){}});
 assert.equal(readinessStatus,503);
 const sessionCookie=raw=>raw?'__Host-nextos_staff='+raw:'';
 const client=(handler,raw=token)=>createNativeClient({transport:async(path,init)=>{
  assert.equal(path,'/api/v1/native/authorized-data');assert.equal(init.credentials,'same-origin');
  const request={method:init.method,url:path,headers:{...Object.fromEntries(new Headers(init.headers)),host:'nextflowss.com',origin,cookie:sessionCookie(raw)},socket:{encrypted:true},resume(){},
   async *iterator(){yield Buffer.from(init.body);}};
  let status,headers,result;
  await handler(request,{writeHead(s,h){status=s;headers=h;this.headersSent=true;},end(data){result=data;}});
  return new Response(result,{status,headers});
 }});
 const args=(operation,empresaId=scopeId)=>[ 'nextosAuthorizedData',{operation,empresaId}];
 const branding='get_company_branding',proposal='get_proposal_company_identity';
 const staff=client(open),fin=client(open,h.finance);
 assert.deepEqual((await staff.functions.invoke(...args(branding))).data.companyBranding,
  {nome_fantasia:canonical.nome_fantasia,razao_social:canonical.razao_social,logo_url:canonical.logo_url});
 assert.deepEqual((await fin.functions.invoke(...args(branding))).data.companyBranding,primary.payload);
 await assert.rejects(staff.functions.invoke(...args(proposal)),{status:403});
 await assert.rejects(staff.functions.invoke(...args(branding,otherId)),{status:403});
 await assert.rejects(client(open,null).functions.invoke(...args(branding)),{status:401});
 await assert.rejects(client(closed).functions.invoke(...args(branding)),{status:503});
 availableAudit=false;
 await assert.rejects(staff.functions.invoke(...args(branding)),{status:503});
 availableAudit=true;
 await sql('RESET ROLE');
 await sql("UPDATE nextos_auth.membership SET role='commercial' WHERE identity_id='prod' AND company_id='tenant-a'");
 await sql("UPDATE nextos_native.operational_profile SET payload=payload||'{\"papel\":\"comercial\",\"modulos_habilitados\":[\"propostas_ia\"]}' WHERE identity_id='prod'");
 await sql("INSERT INTO nextos_auth.membership VALUES ('prod','tenant-b','commercial',true)");
 await sql("INSERT INTO nextos_native.operational_profile SELECT 'tenant-b',identity_id,'brand-empty',payload||'{\"id\":\"brand-empty\",\"empresa_id\":\"tenant-b\"}' FROM nextos_native.operational_profile WHERE identity_id='prod' AND company_id='tenant-a'");
 await sql('SET ROLE nextos_app_operational');
 assert.deepEqual((await staff.functions.invoke(...args(proposal))).data.companyIdentity,primary.payload);
 assert.deepEqual((await staff.functions.invoke(...args(branding,otherId))).data.companyBranding,{});
 assert.ok(audited>=4);
 await sql('RESET ROLE');
 await sql("DELETE FROM nextos_native.operational_company_identity WHERE company_id='tenant-b'");
 await sql('GRANT UPDATE(payload) ON nextos_native.operational_company_identity TO nextos_app_operational');
 await sql('SET ROLE nextos_app_operational');
 await assert.rejects(staff.functions.invoke(...args(branding,otherId)),{status:503});
 await assert.rejects(createPrivateHandler({...configuration,companyIdentityRead}),/ROLE_INVALID/);
 await sql('RESET ROLE');
});

test('admin roster lists active staff and staged profiles only in the selected company',async t=>{
 const h=await harness(t), op={operation:'list_access_profiles'};
 assert.equal((await h.call(op)).status,403);
 const adminToken='A'.repeat(43);
 const add=async(id,role,papel,company,enabled,arquivado=false,categories=[])=>{
  const profile={id:'access-'+id,user_id:id,empresa_id:company,nome:id,email_normalizado:id+'@example.invalid',
   papel,status:'ativo',arquivado,modulos_habilitados:papel==='admin'?['usuarios']:['tarefas'],categorias_responsabilidade:categories,
   observacoes:'private-fixture',whatsapp_numero_autorizado:'private-phone'};
  await h.db.query('INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES($1,$2,$3,$4)',[id,profile.email_normalizado,'scrypt.v1.'+'a'.repeat(32)+'.'+'b'.repeat(64),enabled]);
  await h.db.query('INSERT INTO nextos_auth.membership VALUES($1,$2,$3,$4)',[id,company,role,enabled]);
  await h.db.query('INSERT INTO nextos_native.operational_profile VALUES($1,$2,$3,$4::jsonb)',[company,id,profile.id,JSON.stringify(profile)]);
 };
 await add('manager','admin','admin',scopeId,true);
 await add('confirmed','operations','producao',scopeId,true,false,['gravacao','edicao','gravacao','private-category',['programacao']]);
 await add('pending','operations','producao',scopeId,false,false,['edicao']);
 await add('pending-without-category','operations','producao',scopeId,false,false,null);
 await add('archived','operations','producao',scopeId,false,true,['investidor']);
 await add('foreign','operations','producao',otherId,true,false,['trafego_pago']);
 await h.db.query("INSERT INTO nextos_auth.session SELECT $1,id,credential_version,now()+interval '1 hour' FROM nextos_auth.identity WHERE id='manager'",[createHash('sha256').update(adminToken).digest('hex')]);
 const r=await h.call(op,adminToken);
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.readOnly,true);
 assert.equal(r.body.profiles.find(x=>x.id==='access-prod').status,'ativo');
 const profile=id=>r.body.profiles.find(x=>x.id==='access-'+id);
 assert.equal(profile('confirmed').status,'ativo');
 assert.deepEqual(profile('confirmed').responsibilityCategories,['gravacao','edicao']);
 assert.ok(profile('confirmed').effectiveModules.includes('tarefas'));
 assert.equal(profile('pending').status,'pendente_ativacao');
 assert.deepEqual(profile('pending').responsibilityCategories,['edicao']);
 assert.deepEqual(profile('pending').effectiveModules,[]);
 assert.equal(profile('pending-without-category').status,'pendente_ativacao');
 assert.equal(profile('pending-without-category').responsibilityCategories,null);
 assert.ok(!JSON.stringify(r.body).match(/private-fixture|private-phone|private-category|programacao|investidor|trafego_pago|access-foreign|access-archived|password|scrypt/));
 assert.equal((await h.call({...op,empresaId:otherId},adminToken)).status,403);
 assert.equal((await h.call({...op,empresaId:undefined},adminToken)).status,400);
 h.failAudit();assert.equal((await h.call(op,adminToken)).status,503);h.restoreAudit();
 await h.db.query("UPDATE nextos_auth.session SET expires_at=now() WHERE identity_id='manager'");
 assert.equal((await h.call(op,adminToken)).status,403);
});
test('opt-in name projection never changes the signed roster and rejects stale, foreign or ineligible edits',async t=>{
 const h=await harness(t,{staffDisplayNameEdit:true}), adminToken='A'.repeat(43);
 const roster={operation:'list_access_profiles'};
 const operation={operation:'set_access_display_name',profileId:'access-prod',displayName:' Produção Revisada ',expectedRevision:0};
 const sql=statement=>h.db.query(statement);
 const seeded=async()=>((await sql("SELECT payload FROM nextos_native.operational_profile WHERE profile_id='access-prod'")).rows[0].payload);
 for(const {id,company,role,enabled} of [
  {id:'manager',company:scopeId,role:'admin',enabled:true}, {id:'held',company:scopeId,role:'operations',enabled:false},
  {id:'outside',company:otherId,role:'operations',enabled:true}
 ]){
  const email=id+'@example.invalid',profileId='access-'+id;
  const profile={id:profileId,user_id:id,empresa_id:company,nome:id,email_normalizado:email,papel:role==='admin'?'admin':'producao',
   status:'ativo',arquivado:false,modulos_habilitados:role==='admin'?['usuarios']:['tarefas'],categorias_responsabilidade:[]};
  await h.db.query('INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES($1,$2,$3,$4)',[id,email,'scrypt.v1.'+'a'.repeat(32)+'.'+'b'.repeat(64),enabled]);
  await h.db.query('INSERT INTO nextos_auth.membership VALUES($1,$2,$3,$4)',[id,company,role,enabled]);
  await h.db.query('INSERT INTO nextos_native.operational_profile VALUES($1,$2,$3,$4::jsonb)',[company,id,profileId,JSON.stringify(profile)]);
 }
 await h.db.query("INSERT INTO nextos_auth.session SELECT $1,id,credential_version,now()+interval '1 hour' FROM nextos_auth.identity WHERE id='manager'",[createHash('sha256').update(adminToken).digest('hex')]);
 const signedScope=async()=>((await sql(`SELECT p.profile_id,encode(sha256(convert_to(p.payload::text,'UTF8')),'hex') AS digest,
  i.credential_version,i.email,i.enabled AS identity_enabled,m.role,m.enabled AS member_enabled
  FROM nextos_native.operational_profile p
  JOIN nextos_auth.identity i ON i.id=p.identity_id
  JOIN nextos_auth.membership m ON m.company_id=p.company_id AND m.identity_id=p.identity_id
  WHERE p.company_id='tenant-a' AND p.profile_id IN ('access-prod','access-held') ORDER BY p.profile_id`)).rows);
 const original=await seeded();
 const approvalsBefore=await signedScope();
 assert.equal(approvalsBefore.length,2);
 assert.equal(approvalsBefore.find(p=>p.profile_id==='access-held').identity_enabled,false);
 const fallback=await h.call(roster,adminToken);
 assert.equal(fallback.status,200);
 assert.ok(fallback.body.profiles.every(p=>!Object.hasOwn(p,'displayNameRevision')));
 await h.exec(await readFile(new URL('./native-staff-display-schema.sql',import.meta.url),'utf8'));
 await h.exec(`CREATE ROLE fixture_staff_display;
 GRANT USAGE ON SCHEMA nextos_auth,nextos_native TO fixture_staff_display;
 GRANT SELECT ON nextos_auth.session,nextos_auth.membership,nextos_native.operational_company,nextos_native.operational_profile TO fixture_staff_display;
 GRANT SELECT(id,email,enabled,credential_version) ON nextos_auth.identity TO fixture_staff_display;
 GRANT SELECT(company_id,profile_id,revision,display_name),INSERT(company_id,profile_id,revision,display_name)
   ON nextos_native.staff_display_revision TO fixture_staff_display;
 GRANT SELECT(company_id,profile_id,revision),INSERT(company_id,profile_id,revision,actor_ref)
   ON nextos_native.staff_display_event TO fixture_staff_display;
 SET ROLE fixture_staff_display;`);
 const initial=await h.call(roster,adminToken);
 assert.equal(h.poolsUsed.at(-1),'display');
 assert.equal(initial.body.profiles.find(p=>p.id==='access-prod').displayNameRevision,0);
 assert.ok(!Object.hasOwn(initial.body.profiles.find(p=>p.id==='access-held'),'displayNameRevision'));
 assert.equal((await h.call(operation)).status,403);
 assert.equal((await h.call({...operation,empresaId:otherId},adminToken)).status,403);
 for(const profileId of ['access-outside','access-manager','access-held'])
  assert.equal((await h.call({...operation,profileId},adminToken)).status,404);
 assert.equal((await h.call({...operation,displayName:'Bad\u202E name'},adminToken)).status,400);
 assert.equal((await h.call({...operation,papel:'admin'},adminToken)).status,400);
 const applied=await h.call(operation,adminToken);
 assert.equal(h.poolsUsed.at(-1),'display');
 assert.equal(applied.status,200,JSON.stringify(applied.body));
 assert.deepEqual(applied.body,{profileId:'access-prod',displayName:'Produção Revisada',displayNameRevision:1});
 const reloaded=(await h.call(roster,adminToken)).body.profiles.find(p=>p.id==='access-prod');
 assert.equal(reloaded.nome,'Produção Revisada');
 assert.equal(reloaded.displayNameRevision,1);
 assert.equal((await h.call({...operation,displayName:'Obsoleto'},adminToken)).status,409);
 h.failAudit();
 assert.equal((await h.call({...operation,displayName:'Rejeitado',expectedRevision:1},adminToken)).status,503);
 h.restoreAudit();
 await assert.rejects(sql("INSERT INTO nextos_native.staff_display_revision VALUES('tenant-a','access-prod',2,'Not audited')"),{code:'23503'});
 await assert.rejects(sql("UPDATE nextos_native.staff_display_revision SET display_name='bypass' WHERE revision=1"),{code:'42501'});
 await assert.rejects(sql("UPDATE nextos_native.operational_profile SET payload='{}' WHERE profile_id='access-prod'"),{code:'42501'});
 await assert.rejects(sql("UPDATE nextos_auth.membership SET enabled=true WHERE identity_id='held'"),{code:'42501'});
 await sql('RESET ROLE');
 const event=(await sql('SELECT actor_ref,revision FROM nextos_native.staff_display_event')).rows;
 assert.equal(event.length,1);assert.equal(event[0].revision,1);assert.match(event[0].actor_ref,/^[a-f0-9]{64}$/);
 assert.deepEqual(await seeded(),original);
 assert.deepEqual(await signedScope(),approvalsBefore);
 const counts=(await sql('SELECT count(*)::int AS c FROM nextos_native.staff_display_revision')).rows;
 assert.equal(counts[0].c,1);
 assert.equal((await sql("SELECT enabled FROM nextos_auth.membership WHERE identity_id='held'")).rows[0].enabled,false);
 h.displayOffline();
 const fallbackAfter=(await h.call(roster,adminToken)).body.profiles.find(p=>p.id==='access-prod');
 assert.deepEqual(h.poolsUsed.slice(-2),['display','operational']);
 assert.equal(fallbackAfter.nome,original.nome??'');
 assert.equal(Object.hasOwn(fallbackAfter,'displayNameRevision'),false);
 const attempts=h.poolsUsed.length;
 assert.equal((await h.call({...operation,expectedRevision:1},adminToken)).status,503);
 assert.deepEqual(h.poolsUsed.slice(attempts),['display']);

});

test('without opt-in the service does not attempt display writes', async t=>{
 const h=await harness(t);
 const reply=await h.call({operation:'set_access_display_name',profileId:'access-prod',displayName:'Never written',expectedRevision:0});
 assert.equal(reply.status,503);
});

test('CRM duplicate marker is opt-in and only an existing reviewed company admin can alter it',async t=>{
 const h=await harness(t);
 const adminToken='A'.repeat(43),limitedToken='L'.repeat(43),commercialToken='C'.repeat(43),otherAdminToken='B'.repeat(43);
 for(const [actor,role,papel,modules,raw] of [['marker-admin','admin','admin',['clientes'],adminToken],
  ['marker-limited','admin','admin',['projetos'],limitedToken],['marker-commercial','commercial','comercial',['clientes'],commercialToken],
  ['marker-other-admin','admin','admin',['clientes'],otherAdminToken]]){
  const email=actor+'@example.invalid',profile={id:'profile-'+actor,empresa_id:scopeId,user_id:actor,email_normalizado:email,status:'ativo',arquivado:false,papel,modulos_habilitados:modules,categorias_responsabilidade:[]};
  await h.db.query('INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES($1,$2,$3,true)',[actor,email,'scrypt.v1.'+'a'.repeat(32)+'.'+'b'.repeat(64)]);
  await h.db.query('INSERT INTO nextos_auth.membership VALUES($1,$2,$3,true)',[actor,scopeId,role]);
  await h.db.query('INSERT INTO nextos_native.operational_profile VALUES($1,$2,$3,$4::jsonb)',[scopeId,actor,profile.id,JSON.stringify(profile)]);
  await h.db.query("INSERT INTO nextos_auth.session(token_hash,identity_id,credential_version,expires_at) SELECT $1,id,credential_version,now()+interval '1 hour' FROM nextos_auth.identity WHERE id=$2",[createHash('sha256').update(raw).digest('hex'),actor]);
 }
 const profileDigest=(await h.db.query("SELECT encode(sha256(convert_to(payload::text,'UTF8')),'hex') AS digest FROM nextos_native.operational_profile WHERE company_id=$1 AND identity_id='marker-admin'",[scopeId])).rows[0].digest;
 const authorization={companyId:scopeId,identityId:'marker-admin',profileId:'profile-marker-admin',profileDigest};
 h.setMarkerNomination(authorization);
 const before={id:'fixture-marker',empresa_id:scopeId,tipo_pessoa:'pj',status:'ativo',nome:'Cliente fictício',email:'fixture@example.invalid',
  driveFolderId:'fixture-drive',observacoes:'original',created_date:'2026-01-01T10:00:00Z',arquivado:false,cpf:'placeholder'};
 await h.db.query('INSERT INTO nextos_native.crm_gate VALUES($1,false)',[scopeId]);
 await h.db.query('INSERT INTO nextos_native.client(company_id,client_id,payload) VALUES($1,$2,$3::jsonb)',[scopeId,before.id,JSON.stringify(before)]);
 await h.db.query('INSERT INTO nextos_read_model.client_summary VALUES($1,$2,$3,$4,$5,false)',[scopeId,before.id,before.nome,before.tipo_pessoa,before.status]);
 const read={operation:'get_crm_duplicate_marker',id:before.id};
 const cmd={operation:'set_crm_duplicate_marker',id:before.id,expectedRevision:'1',value:true,commandId:'11111111-1111-4111-8111-111111111111'};
 assert.deepEqual(await h.call(read,adminToken),{status:200,body:{clientId:before.id,value:false,revision:'1'}});
 assert.equal((await h.call({operation:'resolve_current_access'},adminToken)).body.nativeCrmDuplicateMarker,true);
 assert.equal((await h.call({operation:'resolve_current_access'},commercialToken)).body.nativeCrmDuplicateMarker,undefined);
 assert.equal((await h.call(cmd,limitedToken)).status,403);
 assert.equal((await h.call(cmd,commercialToken)).status,403);
 assert.equal((await h.call(cmd,otherAdminToken)).status,403);
 assert.equal((await h.call(cmd)).status,403);
 assert.equal((await h.call({...cmd,empresaId:otherId},adminToken)).status,503);
 assert.equal((await h.call({...cmd,status:'lead'},adminToken)).status,400);
 assert.equal((await h.call({...cmd,value:'true'},adminToken)).status,400);
 await h.db.query('UPDATE nextos_native.operational_company SET read_ready=false WHERE company_id=$1',[scopeId]);
 assert.equal((await h.call(cmd,adminToken)).status,403);
 await h.db.query('UPDATE nextos_native.operational_company SET read_ready=true WHERE company_id=$1',[scopeId]);
 await h.db.query('UPDATE nextos_native.crm_gate SET write_ready=true WHERE company_id=$1',[scopeId]);
 assert.equal((await h.call(cmd,adminToken)).status,403);
 await h.db.query('UPDATE nextos_native.crm_gate SET write_ready=false WHERE company_id=$1',[scopeId]);
 h.setMarkerNomination({...authorization,profileId:'profile-marker-other-admin'});
 assert.equal((await h.call(cmd,adminToken)).status,403);
 h.setMarkerNomination({...authorization,profileDigest:'0'.repeat(64)});
 assert.equal((await h.call(cmd,adminToken)).status,403);
 h.setMarkerNomination(authorization);
 await h.db.query("UPDATE nextos_auth.membership SET enabled=false WHERE company_id=$1 AND identity_id='marker-admin'",[scopeId]);
 assert.equal((await h.call(cmd,adminToken)).status,403);
 await h.db.query("UPDATE nextos_auth.membership SET enabled=true WHERE company_id=$1 AND identity_id='marker-admin'",[scopeId]);
 await h.db.query("UPDATE nextos_native.operational_profile SET payload=jsonb_set(payload,'{status}','\"suspenso\"'::jsonb) WHERE company_id=$1 AND identity_id='marker-admin'",[scopeId]);
 assert.equal((await h.call(cmd,adminToken)).status,403);
 await h.db.query("UPDATE nextos_native.operational_profile SET payload=jsonb_set(payload,'{status}','\"ativo\"'::jsonb) WHERE company_id=$1 AND identity_id='marker-admin'",[scopeId]);
 await h.db.query("UPDATE nextos_read_model.client_summary SET display_name='diverged'");
 assert.equal((await h.call(cmd,adminToken)).status,503);
 await h.db.query('UPDATE nextos_read_model.client_summary SET display_name=$1',[before.nome]);
 h.failAudit();
 assert.equal((await h.call(cmd,adminToken)).status,503);
 h.restoreAudit();
 assert.deepEqual((await h.call(read,adminToken)).body,{clientId:before.id,value:false,revision:'1'});
 assert.equal((await h.db.query('SELECT count(*)::int AS n FROM nextos_native.crm_lifecycle_command')).rows[0].n,0);
 const saved=await h.call(cmd,adminToken);
 assert.equal(saved.status,200,JSON.stringify(saved.body));
 assert.deepEqual(saved.body,{clientId:before.id,value:true,revision:'2',recordedRevision:'2',replayed:false});
 const canonical=(await h.db.query('SELECT payload,revision::text FROM nextos_native.client WHERE client_id=$1',[before.id])).rows[0];
 assert.deepEqual(canonical,{payload:{...before,duplicidade_sinalizada:true},revision:'2'});
 const list=await h.call({operation:'list_resources',resources:['Cliente']},adminToken);
 assert.equal(list.body.resources.Cliente.find(c=>c.id===before.id).duplicidade_sinalizada,true);
 const retry=await h.call(cmd,adminToken);
 assert.equal(retry.body.replayed,true);
 assert.equal(retry.body.recordedRevision,'2');
 await h.db.query("UPDATE nextos_native.operational_profile SET payload=payload||jsonb_build_object('fixture_changed',true) WHERE company_id=$1 AND identity_id='marker-admin'",[scopeId]);
 assert.equal((await h.call(cmd,adminToken)).status,403); // Still active and Admin; the reviewed payload digest no longer matches.
 assert.equal((await h.call({operation:'resolve_current_access'},adminToken)).body.nativeCrmDuplicateMarker,undefined);
 await h.db.query("UPDATE nextos_native.operational_profile SET payload=payload-'fixture_changed' WHERE company_id=$1 AND identity_id='marker-admin'",[scopeId]);
 assert.equal((await h.call({...cmd,commandId:'22222222-2222-4222-8222-222222222222'},adminToken)).status,409);
 assert.equal((await h.call({...cmd,value:false,expectedRevision:'2',commandId:'33333333-3333-4333-8333-333333333333'},adminToken)).status,200);
 const late=(await h.call(cmd,adminToken)).body;
 assert.deepEqual(late,{clientId:before.id,value:false,revision:'3',recordedRevision:'2',replayed:true});
 assert.equal((await h.call({operation:'command',resource:'Cliente',action:'create',commandId:'broad-crm-disabled',data:{nome:'Fixture lead',tipo_pessoa:'pf',status:'lead'}},adminToken)).status,503);
 assert.equal((await h.call({operation:'command',resource:'Cliente',action:'update',id:before.id,commandId:'native_crm_marker:'+cmd.commandId,data:{nome:'Não deve mudar'}},adminToken)).status,400);
 assert.deepEqual((await h.db.query('SELECT display_name,person_type,status,archived FROM nextos_read_model.client_summary')).rows,
 [{display_name:before.nome,person_type:before.tipo_pessoa,status:before.status,archived:false}]);
 assert.equal((await h.db.query('SELECT count(*)::int AS n FROM nextos_native.crm_lifecycle_command')).rows[0].n,2);
 assert.equal((await h.db.query('SELECT count(*)::int AS n FROM nextos_native.crm_write_grant')).rows[0].n,0);
 assert.equal((await h.db.query('SELECT count(*)::int AS n FROM nextos_read_model.staff_client_grant')).rows[0].n,0);
 await h.db.query("UPDATE nextos_auth.identity SET enabled=false WHERE id='marker-admin'");
 assert.equal((await h.call(cmd,adminToken)).status,403); // Previously valid session/replay is insufficient.
 h.setMarkerNomination(undefined);
 assert.equal((await h.call(cmd,adminToken)).status,503); // Feature-specific withdrawal also fails closed.
 assert.deepEqual((await h.db.query('SELECT write_ready FROM nextos_native.crm_gate')).rows,[{write_ready:false}]);
});

test('CRM marker stays off by default and launcher accepts only a nominal reviewed scope in Google-only mode',async t=>{
 const h=await harness(t);
 assert.equal((await h.call({operation:'get_crm_duplicate_marker',id:'bounded'})).status,503);
 assert.equal((await h.call({operation:'set_crm_duplicate_marker',id:'bounded',value:true,expectedRevision:'1',
  commandId:'11111111-1111-4111-8111-111111111111'})).status,503);
 assert.deepEqual(h.poolsUsed,[]);
 const base={database:'nextos_migration_crm_marker_qa',port:18462};
 const authorization={companyId:scopeId,identityId:'actor',profileId:'profile',profileDigest:'a'.repeat(64)};
 assert.equal(parsePrivateSettings(base).crmDuplicateMarkerAuthorization,undefined);
 assert.deepEqual(parsePrivateSettings({...base,googleOnly:true,crmDuplicateMarkerAuthorization:authorization}).crmDuplicateMarkerAuthorization,authorization);
 for(const extra of [{googleOnly:false},{database:'nextos'},{firstAccess:true},{salesPreview:true},{crmDuplicateMarkerCompany:scopeId},
  {crmDuplicateMarkerAuthorization:'*'},{crmDuplicateMarkerAuthorization:{...authorization,profileDigest:'*'}},
  {crmDuplicateMarkerAuthorization:{...authorization,unknown:false}}])
  assert.throws(()=>parsePrivateSettings({...base,googleOnly:true,crmDuplicateMarkerAuthorization:authorization,...extra}),/PRIVATE_RUNTIME_CONFIG_INVALID/);
});

async function taskRoute(h,body,{token:cookie=token,origin='https://www.nextflowss.com',https=true,reqHost='www.nextflowss.com'}={}){
 const handler=createNativeOperationalHttp({origin:'https://www.nextflowss.com',execute:({body:payload,token:raw})=>h.executeDirect(payload,raw)});
 const req=Readable.from([Buffer.from(JSON.stringify({empresaId:scopeId,...body}))]);
 Object.assign(req,{url:'/api/v1/native/authorized-data',method:'POST',socket:{encrypted:https},
  headers:{host:reqHost,origin,'content-type':'application/json',cookie:cookie?'__Host-nextos_staff='+cookie:''}});
 const reply={};
 const res={writeHead(status,headers){Object.assign(reply,{status,headers});this.headersSent=true;},end(value){reply.body=JSON.parse(value);}};
 await handler(req,res,()=>assert.fail('Task route did not match'));
 return reply;
}

test('nominal pending project task authorization keeps generic gates off, persists once and rolls back',async t=>{
 const h=await harness(t);
 const client={id:'c1',empresa_id:scopeId,nome:'Cliente teste',tipo_pessoa:'pf',status:'ativo',arquivado:false};
 await h.db.query('INSERT INTO nextos_native.client(company_id,client_id,payload) VALUES($1,$2,$3::jsonb)',[scopeId,client.id,JSON.stringify(client)]);
 for(const projectId of ['project','other-project']){
  const project=make('Projeto',projectId,scopeId,{nome_projeto:'Projeto teste',cliente_id:'c1',status:'planejamento',tipo_projeto:'servico_avulso'});
  await h.db.query('INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,$2,$3,$4::jsonb)',[project.company,project.resource,project.id,JSON.stringify(project.payload)]);
 }
 const idFor=n=>`12345678-0000-4000-8000-${String(n).padStart(12,'0')}`;
 const data={titulo:'Projeto / pendente QA',ciclo_mensal_id:'',projeto_id:'project',cliente_id:'c1',peca_conteudo_id:'',template_tarefa_id:'',
   link_arquivo:'',ordem:0,prazo:'2026-12-22',prioridade:'normal',produto:'',responsavel:'',responsavel_id:'access-prod',
   responsaveis_ids:['access-prod'],status:'pendente',tipo:'outro',checklist:'',dependencias:[],descricao:'Notas QA',concluida:false};
 const cmd={resource:'Tarefa',operation:'command',action:'create',commandId:idFor(1),data};
 await h.db.query("INSERT INTO nextos_native.module_lifecycle_gate VALUES($1,'Tarefa',true)",[scopeId]);
 assert.equal((await h.call(cmd)).status,503);
 const digestSql="SELECT encode(sha256(convert_to(payload::text,'UTF8')),'hex') AS digest FROM nextos_native.operational_profile WHERE company_id=$1 AND identity_id='prod'";
 const profileDigest=(await h.db.query(digestSql,[scopeId])).rows[0].digest;
 const nominal={companyId:scopeId,identityId:'prod',profileId:'access-prod',projectId:'project',profileDigest};
 h.setProjectTaskNomination(nominal);
 assert.equal((await h.call(cmd)).status,503);
 await h.db.query("UPDATE nextos_native.module_lifecycle_gate SET write_ready=false WHERE company_id=$1 AND resource='Tarefa'",[scopeId]);
 for(const denied of [{comentario_ia:''},{tipo:'gravacao'},{status:'concluida'},{projeto_id:'other-project'},{ciclo_mensal_id:'cycle'},
   {responsavel_id:'other'},{orcamento:10},{link_arquivo:'https://example.invalid'},{dependencias:['x']}])
  assert.ok([400,403].includes((await h.call({...cmd,data:{...data,...denied}})).status),JSON.stringify(denied));
 assert.equal((await h.call({...cmd,empresaId:otherId})).status,403);
 assert.equal((await h.call(cmd,h.finance)).status,403);
 h.setProjectTaskNomination({...nominal,identityId:'other'});
 assert.equal((await h.call(cmd)).status,403);
 h.setProjectTaskNomination({...nominal,profileDigest:'c'.repeat(64)});
 assert.equal((await h.call(cmd)).status,503);
 h.setProjectTaskNomination(nominal);

 const denials=async()=>assert.equal((await h.call(cmd)).body.code,'PROJECT_TASK_PROJECT_UNAVAILABLE');
 const canonical=state=>h.db.query('UPDATE nextos_native.client SET payload=$3::jsonb WHERE company_id=$1 AND client_id=$2',
   [scopeId,client.id,JSON.stringify(state)]);
 const {arquivado:_,...legacy}=client;
 await canonical(legacy);await denials(); // Absent field and no projection.
 const projection=(company,name,archived)=>h.db.query(
   `INSERT INTO nextos_read_model.client_summary VALUES($1,$2,$3,$4,$5,$6)
      ON CONFLICT(company_id,client_id) DO UPDATE SET display_name=excluded.display_name,archived=excluded.archived`,
   [company,client.id,name,client.tipo_pessoa,client.status,archived]);
 await projection(otherId,client.nome,false);await denials(); // Another tenant is never evidence.
 await projection(scopeId,client.nome,true);await denials();
 await projection(scopeId,'Nome divergente',false);await denials();
 await projection(scopeId,client.nome,false);
 await assert.rejects(canonical({...legacy,arquivado:null}),error=>error.code==='23514');
 await canonical({...legacy,arquivado:true});await denials();
 await canonical(legacy);
 assert.equal((await h.db.query("SELECT count(*)::int AS n FROM nextos_native.module_lifecycle_command WHERE resource='Tarefa'")).rows[0].n,0);

 assert.equal((await taskRoute(h,cmd,{token:null})).status,401);
 assert.equal((await taskRoute(h,cmd,{origin:'https://nextflowss.com'})).status,403);
 assert.equal((await taskRoute(h,cmd,{https:false})).status,403);
 const first=await taskRoute(h,cmd); assert.equal(first.status,200,JSON.stringify(first.body));
 assert.equal(first.headers['Cache-Control'],'private, no-store');
 assert.equal(first.body.auditRecorded,true);
 const id=first.body.record.id;
 const replay=await h.call(cmd); assert.equal(replay.status,200,JSON.stringify(replay.body)); assert.equal(replay.body.record.id,id); assert.equal(replay.body.idempotentReplay,true);
 assert.equal((await h.call({...cmd,data:{...data,descricao:'Intent different'}})).status,409);
 const edit={...cmd,id,action:'update',commandId:idFor(2),data:{descricao:'Persistiu em PG16'}};
 const result=await h.call(edit); assert.equal(result.status,200,JSON.stringify(result.body));
 assert.equal((await h.call(edit)).body.idempotentReplay,true);
 assert.equal((await h.call({...edit,action:'archive',commandId:idFor(3),data:{arquivado:true}})).status,403);
 assert.equal((await h.call({...edit,action:'restore',commandId:idFor(4),data:{arquivado:false}})).status,403);
 assert.equal((await h.call({...edit,commandId:idFor(5),data:{status:'concluida'}})).status,403);
 // An imported, pending row that matches the visible fields is still not a
 // task created inside this release: its scoped create receipt is missing.
 const imported=make('Tarefa','imported',scopeId,{...data,created_by:'prod'});
 await h.db.query('INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,$2,$3,$4::jsonb)',[imported.company,imported.resource,imported.id,JSON.stringify(imported.payload)]);
 assert.equal((await h.call({...edit,id:imported.id,commandId:idFor(6)})).status,409);
 h.failAudit();
 assert.equal((await h.call({...edit,commandId:idFor(7),data:{descricao:'Nao pode persistir'}})).status,503);
 h.restoreAudit();
 const {rows}=await h.db.query("SELECT payload,revision::int FROM nextos_native.operational_record WHERE company_id=$1 AND resource='Tarefa' AND payload->>'projeto_id'='project' AND record_id<>'imported'",[scopeId]);
 assert.equal(rows.length,1); assert.equal(rows[0].payload.descricao,'Persistiu em PG16'); assert.equal(rows[0].payload.status,'pendente'); assert.equal(rows[0].revision,2);
 assert.equal((await h.db.query("SELECT count(*)::int AS n FROM nextos_native.module_lifecycle_command WHERE resource='Tarefa'")).rows[0].n,2);
 assert.deepEqual((await h.db.query('SELECT payload FROM nextos_native.client WHERE company_id=$1 AND client_id=$2',[scopeId,client.id])).rows,[{payload:legacy}]);
 await h.db.query("UPDATE nextos_auth.membership SET enabled=false WHERE company_id=$1 AND identity_id='prod'",[scopeId]);
 assert.equal((await h.call(edit)).status,403);
});


test('nominal local Agenda persists once without opening its Calendar gate',async t=>{
 const h=await harness(t);
 const profileDigest=(await h.db.query("SELECT encode(sha256(convert_to(payload::text,'UTF8')),'hex') AS digest FROM nextos_native.operational_profile WHERE identity_id='prod'")).rows[0].digest;
 const nomination={companyId:scopeId,identityId:'prod',profileId:'access-prod',projectId:'agenda-project',profileDigest};
 await h.db.query('INSERT INTO nextos_native.agenda_gate VALUES($1,false)',[scopeId]);
 const client=make('Cliente','agenda-client',scopeId,{nome:'Cliente QA',tipo_pessoa:'pf',status:'ativo'});
 await h.db.query('INSERT INTO nextos_native.client(company_id,client_id,payload) VALUES($1,$2,$3::jsonb)',[scopeId,client.id,JSON.stringify(client.payload)]);
 const project=make('Projeto','agenda-project',scopeId,{titulo:'Projeto QA',status:'em_andamento',cliente_id:client.id});
 await h.db.query("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,'Projeto',$2,$3::jsonb)",[scopeId,project.id,JSON.stringify(project.payload)]);
 const data={titulo:'Reunião interna QA',tipo:'reuniao',cliente_id:client.id,projeto_id:project.id,responsavel_id:'access-prod',data:'2026-12-28',hora_inicio:'09:00',hora_fim:'10:00',status:'agendado'};
 const body={operation:'command',resource:'Agenda',action:'create',commandId:'agenda-local:4b103e31-97d8-421c-8d35-3e6c0a5584de',data};
 assert.equal((await h.call(body)).status,503);
 assert.equal((await h.call({operation:'resolve_current_access'})).body.nativeManualAgenda,undefined);
 h.setManualAgendaNomination({...nomination,profileDigest:'0'.repeat(64)});
 assert.equal((await h.call(body)).status,503);
 h.setManualAgendaNomination(nomination);
 assert.deepEqual((await h.call({operation:'resolve_current_access'})).body.nativeManualAgenda,{projectId:project.id,profileId:'access-prod'});
 assert.equal((await h.call({operation:'resolve_current_access'},h.finance)).body.nativeManualAgenda,undefined);
 await h.db.query('UPDATE nextos_native.agenda_gate SET write_ready=true');
 assert.equal((await h.call({operation:'resolve_current_access'})).body.nativeManualAgenda,undefined);
 assert.equal((await h.call(body)).status,503);
 await h.db.query('UPDATE nextos_native.agenda_gate SET write_ready=false');
 assert.equal((await h.call(body,h.finance)).status,403);
 assert.equal((await h.call({...body,empresaId:otherId})).status,403);
 assert.equal((await h.call({...body,data:{...data,responsavel_id:'access-fin'}})).status,409);
 assert.equal((await h.call({...body,data:{...data,projeto_id:'another-project'}})).status,409);
 assert.equal((await h.call({...body,data:{...data,tarefa_id:'task'}})).status,409);
 assert.equal((await h.call({...body,data:{...data,hora_fim:'08:00'}})).status,422);
 h.failAudit();assert.equal((await h.call(body)).status,503);h.restoreAudit();
 assert.equal((await h.db.query("SELECT count(*)::int AS n FROM nextos_native.operational_record WHERE resource='Agenda'")).rows[0].n,0);
 const first=await h.call(body);
 assert.equal(first.status,200,JSON.stringify(first.body));
 assert.deepEqual(first.body.googleSync,{attempted:false,synced:false,queued:false,status:'local_only'});
 const id=first.body.record.id;
 assert.equal((await h.call({operation:'get_record',resource:'Agenda',id})).body.record.titulo,data.titulo);
 const replay=await h.call(body);assert.equal(replay.status,200,JSON.stringify(replay.body));assert.equal(replay.body.record.id,id);
 assert.equal(replay.body.idempotentReplay,true);
 assert.equal((await h.call({...body,data:{...data,titulo:'different'}})).status,409);
 assert.equal((await h.call({...body,action:'update',id,commandId:'agenda-local:bb103e31-97d8-421c-8d35-3e6c0a5584de',data:{titulo:'different'}})).status,403);
 assert.equal((await h.db.query('SELECT count(*)::int AS n FROM nextos_native.calendar_sync_job')).rows[0].n,0);
 assert.equal((await h.db.query('SELECT count(*)::int AS n FROM nextos_native.agenda_command')).rows[0].n,1);
 h.setManualAgendaNomination(undefined);
 await h.db.query('UPDATE nextos_native.agenda_gate SET write_ready=true');
 // A stale local-only request is never eligible for reclassification as an external write.
 assert.equal((await h.call(body)).status,503);
 assert.equal((await h.db.query('SELECT count(*)::int AS n FROM nextos_native.calendar_sync_job')).rows[0].n,0);
});
