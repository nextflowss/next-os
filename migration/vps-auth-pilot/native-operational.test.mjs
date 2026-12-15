import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createNativeOperationalService} from './native-operational-service.mjs';

const scopeId='tenant-a',otherId='tenant-b',token='T'.repeat(43);
const hash=createHash('sha256').update(token).digest('hex');
const make=(resource,id,company,fields={})=>({resource,id,company,payload:{id,empresa_id:company,arquivado:false,...fields}});
async function harness(t){
 const engine=new PGlite();t.after(()=>engine.close());
 const db={async query(sql,params){const result=await engine.query(sql,params);return {...result,rowCount:result.affectedRows??result.rows.length};}};
 for(const name of ['schema','staff-projects-schema','staff-clients-schema','native-crm-schema','native-operational-schema','native-finance-schema','native-finance-batch-schema'])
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
 const execute=createNativeOperationalService({withTransaction:tx,key:Buffer.alloc(32,7),record:async event=>{if(failAudit)throw Error('offline');audit.push(event);}});
 const call=async(body,raw=token)=>{const r=await execute({token:raw,body:{empresaId:scopeId,...body}});return {status:r.status,body:await r.json()};};
 return {db,call,finance:t2,audit,failAudit:()=>failAudit=true,restoreAudit:()=>failAudit=false};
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
