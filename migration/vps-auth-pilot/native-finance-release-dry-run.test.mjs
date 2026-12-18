import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {createNativeOperationalService} from './native-operational-service.mjs';
import {financeReleaseQaDatabase,financeReleaseQaRole,financeReleaseQaTransactionRole,nativeFinanceReleaseIntentDigest,nativeFinanceReleaseProfileDigest} from './native-finance-release.mjs';

const testTime=()=>new Date();
const qaDate='2026-12-18';
const companyId='QA-FINANCE-A';
const member='qa-finance-a';
const profile={id:'qa-profile',empresa_id:companyId,user_id:member,email_normalizado:'finance@example.invalid',papel:'financeiro',modulos_habilitados:['financeiro'],categorias_responsabilidade:[],status:'ativo',arquivado:false};
const base={empresaId:companyId,id:'qa-invoice'};
const single={...base,operation:'settle_financial',commandId:'qa-payment-01',data:{valor:25,data_pagamento:qaDate,metodo_pagamento:'pix'}};
const reverse={...base,operation:'reverse_financial',commandId:'qa-reversal-01',data:{movementId:'qa-movement',data_estorno:qaDate}};
const batch={operation:'settle_financial_batch',empresaId:companyId,batchId:'qa-batch-01',date:qaDate,accounts:[{id:'qa-invoice',natureza:'conta_receber',saldo_aberto:25,data_vencimento:qaDate}],methods:[{method:'pix',amount:25}]};
const token='A'.repeat(43);
const sha=s=>createHash('sha256').update(s).digest('hex');
const testDbIdentity={database:financeReleaseQaDatabase,role:financeReleaseQaRole,version:160016,read_only:true,gate_can_read:true,gate_cannot_write:true};
const txDbIdentity={...testDbIdentity,role:financeReleaseQaTransactionRole,read_only:false};
const nominate=(body,p=profile,from=-3000,to=300000)=>({
 companyId,identityId:p.user_id,profileId:p.id,profileDigest:nativeFinanceReleaseProfileDigest(p),operation:body.operation,
 intentDigest:nativeFinanceReleaseIntentDigest(body),startsAt:new Date(testTime().getTime()+from).toISOString(),expiresAt:new Date(testTime().getTime()+to).toISOString(),
});
const authorization=nomination=>nomination===undefined?{enabled:true}:{enabled:true,nomination};
async function harness(t) {
 const engine=new PGlite();t.after(()=>engine.close());
 const q=(sql,args)=>engine.query(sql,args);
 for(const f of ['schema','staff-projects-schema','staff-clients-schema','native-crm-schema','native-operational-schema','native-finance-schema','native-finance-batch-schema'])await engine.exec(await readFile(new URL('./'+f+'.sql',import.meta.url),'utf8'));
 await q('INSERT INTO nextos_native.operational_company(company_id,payload,read_ready) VALUES($1,$2::jsonb,true)',[companyId,JSON.stringify({id:companyId,status:'ativa',arquivado:false,plano:'business'})]);
 for(const [p,raw,role] of [[profile,token,'finance'],[{...profile,id:'qa-b',user_id:'qa-finance-b',email_normalizado:'other@example.invalid'},'B'.repeat(43),'finance'],
   [{...profile,id:'qa-op',user_id:'qa-production',email_normalizado:'prod@example.invalid',papel:'producao',modulos_habilitados:['tarefas']},'C'.repeat(43),'operations']]){
  await q('INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES($1,$2,$3,true)',[p.user_id,p.email_normalizado,'scrypt.v1.'+'a'.repeat(32)+'.'+'b'.repeat(64)]);
  await q('INSERT INTO nextos_auth.membership VALUES($1,$2,$3,true)',[p.user_id,companyId,role]);
  await q('INSERT INTO nextos_native.operational_profile VALUES($1,$2,$3,$4::jsonb)',[companyId,p.user_id,p.id,JSON.stringify(p)]);
  await q("INSERT INTO nextos_auth.session(token_hash,identity_id,credential_version,expires_at) SELECT $1,id,credential_version,now()+interval '1 hour' FROM nextos_auth.identity WHERE id=$2",[sha(raw),p.user_id]);
 }
 await q('INSERT INTO nextos_native.operational_finance_gate(company_id,settlement_ready) VALUES($1,false)',[companyId]);
 await q("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,'Financeiro','qa-invoice',$2::jsonb)",[companyId,JSON.stringify({id:'qa-invoice',empresa_id:companyId,arquivado:false,natureza:'conta_receber',tipo_movimento:'entrada',status_pagamento:'pendente',total_previsto:25,total_baixado:0,saldo_aberto:25})]);
 const attempts=[],audit=[];
 const make=(mode,database=testDbIdentity,failAudit=false)=>createNativeOperationalService({
  key:Buffer.alloc(32,8),financeReleaseQaMode:mode,
  withTransaction:async fn=>{await q(mode.phase==='transactional_fixture'?'BEGIN':'BEGIN READ ONLY');try {
   const result=await fn({query:async(sql,args)=>{
    if(sql.includes("rolname=current_user AND NOT"))return {rows:[database]};
    if(!/^SELECT\b/i.test(sql.trim()))attempts.push(sql);
    const x=await q(sql,args);return {...x,rowCount:x.affectedRows??x.rows.length};
   }});
   await q('COMMIT');return result;
  }catch(e){await q('ROLLBACK');throw e;}},
  record:async entry=>{if(failAudit&&entry.outcome==='allowed')throw Error('QA induced audit outage');audit.push(entry);},
 });
 const call=async(body,opts={})=>{
  const r=await make(opts.mode??authorization(opts.nomination),opts.database,opts.failAudit)({token:opts.raw??token,body});
  const data=await r.json();return opts.full?{status:r.status,data}:{status:r.status,code:data.code};
 };
 const snapshot=async()=>({
  ledger:(await q("SELECT record_id,revision::text,payload FROM nextos_native.operational_record ORDER BY record_id")).rows,
  gate:(await q('SELECT * FROM nextos_native.operational_finance_gate')).rows,
  receipts:(await q('SELECT * FROM nextos_native.operational_finance_command')).rows,
  batches:(await q('SELECT * FROM nextos_native.operational_finance_batch')).rows,
 });
 return {q,call,attempts,snapshot,audit};
}
test('nominations in isolated route are opt-in and exact; successful dry runs also have no ledger effects',async t=>{
 const h=await harness(t),before=await h.snapshot();
 assert.deepEqual(await h.call(single),{status:503,code:'NATIVE_FINANCE_RELEASE_UNAVAILABLE'});
 for(const body of [single,reverse,batch]){
  assert.deepEqual(await h.call(body,{nomination:nominate(body)}),{status:503,code:'NATIVE_FINANCE_QA_DRY_RUN'});
 }
 assert.deepEqual(await h.call(single,{nomination:nominate(single,profile,-60000,-30000)}),{status:503,code:'NATIVE_FINANCE_RELEASE_UNAVAILABLE'});
 assert.deepEqual(await h.call({...single,data:{...single.data,valor:24}},{nomination:nominate(single)}),{status:403,code:'NATIVE_FINANCE_RELEASE_INTENT_MISMATCH'});
 assert.deepEqual(await h.call(reverse,{nomination:nominate(single)}),{status:403,code:'NATIVE_FINANCE_RELEASE_SCOPE'});
 assert.deepEqual(await h.call({...batch,accounts:[{...batch.accounts[0],id:'qa-other'}]},{nomination:nominate(batch)}),{status:403,code:'NATIVE_FINANCE_RELEASE_INTENT_MISMATCH'});
 assert.deepEqual(await h.call(single,{nomination:nominate(single),raw:'B'.repeat(43)}),{status:403,code:'NATIVE_FINANCE_RELEASE_SCOPE'});
 assert.equal((await h.call(single,{nomination:nominate(single),raw:'C'.repeat(43)})).status,403);
 assert.deepEqual(await h.snapshot(),before);
 assert.deepEqual(h.attempts,[]);
 assert.ok(h.audit.every(event=>event.action==='access'&&event.outcome==='denied'));
});
test('wrong database, major version, role, transaction mode and gate access all deny with zero effects',async t=>{
 const h=await harness(t),before=await h.snapshot();
 for(const change of [{database:'postgres'},{role:'other_user'},{version:170001},{read_only:false},{gate_can_read:false},{gate_cannot_write:false}]){
  assert.deepEqual(await h.call(single,{nomination:nominate(single),database:{...testDbIdentity,...change}}),
   {status:503,code:'NATIVE_FINANCE_QA_WRONG_DATABASE'});
 }
 await h.q('UPDATE nextos_native.operational_profile SET payload=payload || $1::jsonb WHERE identity_id=$2',[JSON.stringify({nome:'Nome mudou'}),member]);
 assert.deepEqual(await h.call(single,{nomination:nominate(single)}),{status:403,code:'NATIVE_FINANCE_RELEASE_PROFILE_CHANGED'});
 await h.q('UPDATE nextos_native.operational_profile SET payload=$1::jsonb WHERE identity_id=$2',[JSON.stringify(profile),member]);
 await h.q('UPDATE nextos_auth.membership SET enabled=false WHERE identity_id=$1',[member]);
 assert.equal((await h.call(single,{nomination:nominate(single)})).status,403);
 assert.deepEqual(await h.snapshot(),before);
 assert.deepEqual(h.attempts,[]);
});

const scopeFixture=nomination=>({mode:{enabled:true,phase:'transactional_fixture',nomination},database:txDbIdentity});
test('transactional fixture commits only the nominated account and reverses only its approved movement',async t=>{
 const h=await harness(t);
 const unrelated={id:'qa-untouched',empresa_id:companyId,natureza:'conta_receber',tipo_movimento:'entrada',status_pagamento:'pendente',arquivado:false,total_previsto:40,total_baixado:0,saldo_aberto:40};
 await h.q("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,'Financeiro',$2,$3::jsonb)",[companyId,unrelated.id,JSON.stringify(unrelated)]);
 const before=await h.snapshot();
 assert.deepEqual(await h.call(single,scopeFixture(nominate(single))),{status:503,code:'NATIVE_FINANCIAL_NOT_READY'});
 await h.q('UPDATE nextos_native.operational_finance_gate SET settlement_ready=true');
 const seeded=await h.snapshot();
 assert.deepEqual(await h.call({...single,id:'qa-untouched'},scopeFixture(nominate(single))),{status:403,code:'NATIVE_FINANCE_RELEASE_INTENT_MISMATCH'});
 assert.deepEqual(await h.call(single,{...scopeFixture(nominate(single)),raw:'B'.repeat(43)}),{status:403,code:'NATIVE_FINANCE_RELEASE_SCOPE'});
 assert.deepEqual(await h.call({...single,empresaId:'WRONG-TENANT'},scopeFixture(nominate(single))),{status:403,code:'FORBIDDEN'});
 assert.equal((await h.call(single,{...scopeFixture(nominate(single)),failAudit:true})).status,503);
 assert.deepEqual(await h.snapshot(),seeded);
 const approved=scopeFixture(nominate(single));
 const result=await h.call(single,{...approved,full:true});
 assert.equal(result.status,200,JSON.stringify(result.data));
 const posted=await h.snapshot(),cash=result.data.settlement.id;
 assert.equal(posted.ledger.find(x=>x.record_id==='qa-invoice').payload.saldo_aberto,0);
 assert.deepEqual(posted.ledger.find(x=>x.record_id==='qa-untouched'),before.ledger.find(x=>x.record_id==='qa-untouched'));
 assert.equal(posted.ledger.length,seeded.ledger.length+1);
 assert.equal(posted.receipts.length,1);
 const retry=await h.call(single,{...approved,full:true});
 assert.equal(retry.status,200);
 assert.equal(retry.data.idempotentReplay,true);
 assert.deepEqual(await h.snapshot(),posted);
 const command={...reverse,data:{...reverse.data,movementId:cash}};
 assert.equal((await h.call(command,scopeFixture(nominate(single)))).status,403);
 assert.deepEqual(await h.snapshot(),posted);
 const reversed=await h.call(command,{...scopeFixture(nominate(command)),full:true});
 assert.equal(reversed.status,200,JSON.stringify(reversed.data));
 assert.equal(reversed.data.record.saldo_aberto,25);
 assert.equal(reversed.data.settlement.baixa_estorno_de_id,cash);
 assert.equal((await h.snapshot()).receipts.length,2);
});
test('transactional batch rolls back as a unit and rejects any account outside the reviewed intent',async t=>{
 const h=await harness(t);
 await h.q("UPDATE nextos_native.operational_record SET payload=payload||jsonb_build_object('data_vencimento',$1::text) WHERE record_id='qa-invoice'",[qaDate]);
 await h.q('UPDATE nextos_native.operational_finance_gate SET settlement_ready=true');
 const invoice2={id:'qa-invoice-b',empresa_id:companyId,arquivado:false,natureza:'conta_receber',tipo_movimento:'entrada',
  status_pagamento:'pendente',total_previsto:40,total_baixado:0,saldo_aberto:40,data_vencimento:qaDate};
 await h.q("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,'Financeiro',$2,$3::jsonb)",[companyId,invoice2.id,JSON.stringify(invoice2)]);
 const grouped={...batch,accounts:[...batch.accounts,{id:invoice2.id,natureza:invoice2.natureza,saldo_aberto:40,data_vencimento:qaDate}],
  methods:[...batch.methods,{method:'dinheiro',amount:40}]};
 const approved=scopeFixture(nominate(grouped)),before=await h.snapshot();
 assert.equal((await h.call({...grouped,accounts:[grouped.accounts[0],{...grouped.accounts[1],id:'qa-other-invoice'}]},approved)).status,403);
 assert.equal((await h.call(grouped,{...approved,failAudit:true})).status,503);
 assert.deepEqual(await h.snapshot(),before);
 const result=await h.call(grouped,{...approved,full:true});
 assert.equal(result.status,200,JSON.stringify(result.data));
 assert.equal(result.data.results.length,2);
 assert.equal(result.data.summary.remainingCents,0);
 const after=await h.snapshot();
 assert.equal(after.ledger.length,before.ledger.length+2);
 assert.equal(after.batches.length,1);
 assert.equal(after.receipts.length,2);
 assert.deepEqual(after.ledger.filter(row=>grouped.accounts.some(account=>account.id===row.record_id)).map(row=>row.payload.saldo_aberto),[0,0]);
 assert.equal((await h.call(grouped,{...approved,full:true})).data.idempotentReplay,true);
 assert.deepEqual(await h.snapshot(),after);
});
