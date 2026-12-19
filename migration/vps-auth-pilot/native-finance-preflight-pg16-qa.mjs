import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {inspectNativeFinance} from './native-finance-operator-preflight.mjs';

const database='nextos_finance_preflight_qa';
const role='nextos_app_operational';
const passwordFile=process.env.NEXTOS_QA_PASSWORD_FILE;
const port=Number(process.env.NEXTOS_QA_PORT);
assert.match(passwordFile??'',/^\/tmp\/nextos-staff-pg16-[A-Za-z0-9]+\/pgpass$/);
assert.ok(Number.isInteger(port)&&port>=1024&&port<=65535);
const base={host:'127.0.0.1',port,database,max:1,connectionTimeoutMillis:3000,statement_timeout:6000};
const db=new pg.Pool({...base,user:'nextos_qa_owner',password:(await readFile(passwordFile,'utf8')).trim()});
const p=randomBytes(24).toString('hex');
let application;
try {
  const guard=(await db.query(`SELECT current_database() AS db,
   current_setting('server_version_num')::integer AS version,
   to_regnamespace('nextos_native') IS NULL AND to_regnamespace('nextos_auth') IS NULL AS empty,
   NOT EXISTS(SELECT FROM pg_roles WHERE rolname='nextos_app_operational') AS role_absent`)).rows[0];
  assert.equal(guard.db,database);
  assert.ok(guard.version>=160000&&guard.version<170000&&guard.empty===true&&guard.role_absent===true);
  await db.query('CREATE SCHEMA nextos_native');
  for(const name of ['schema','native-operational-schema','native-finance-schema','native-finance-batch-schema']){
    await db.query(await readFile(new URL('./'+name+'.sql',import.meta.url),'utf8'));
  }
  await db.query(`CREATE ROLE nextos_app_operational LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '${p}';
   GRANT USAGE ON SCHEMA nextos_native TO nextos_app_operational;
   GRANT SELECT ON nextos_native.operational_company,nextos_native.operational_record,nextos_native.operational_finance_gate,
    nextos_native.operational_task_command,nextos_native.operational_finance_command,nextos_native.operational_finance_batch TO nextos_app_operational;
   GRANT INSERT(company_id,resource,record_id,payload),UPDATE(payload,revision) ON nextos_native.operational_record TO nextos_app_operational;
   GRANT INSERT(company_id,command_id,actor_id,source_id,movement_id,fingerprint) ON nextos_native.operational_finance_command TO nextos_app_operational;
   GRANT INSERT(company_id,batch_id,actor_id,fingerprint,line_count) ON nextos_native.operational_finance_batch TO nextos_app_operational;`);
  for(const c of ['QA-A','QA-B','QA-MISSING'])await db.query('INSERT INTO nextos_native.operational_company(company_id,payload,read_ready) VALUES($1,$2,true)',[c,{id:c}]);
  await db.query("INSERT INTO nextos_native.operational_finance_gate VALUES('QA-A',false),('QA-B',false)");
  const items=[
   ['QA-A','acct-a',{natureza:'conta_receber',status_pagamento:'pago'}],
   ['QA-A','acct-legacy',{natureza:'conta_pagar',status_pagamento:'pago'}],
   ['QA-A','paid-a',{baixa_tipo:'total',financeiro_origem_id:'acct-a',baixa_id:'1',status_pagamento:'pago'}],
   ['QA-B','acct-b',{natureza:'conta_receber',status_pagamento:'pago'}],
   ['QA-B','other',{baixa_tipo:'total',financeiro_origem_id:'acct-b',baixa_id:'1',status_pagamento:'pago'}],
  ];
  for(const [company,id,payload] of items)await db.query("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,'Financeiro',$2,$3)",[company,id,{id,empresa_id:company,arquivado:false,...payload}]);
  application=new pg.Pool({...base,user:role,password:p});
  const input={pool:application,expectedDatabase:database};
  const before=(await db.query('SELECT count(*)::int AS n FROM nextos_native.operational_record')).rows[0].n;
  const a=await inspectNativeFinance({...input,companyId:'QA-A'});
  assert.deepEqual(a,{
    readOnly:true,authorizationGranted:false,settlementGate:'closed',
    technicalChecks:{applicationCannotModifyGate:true,requiredColumnsGranted:true,requiredReadColumnsGranted:true,appendOnlyLedgers:true,uniqueFencesPresent:true},
    reconciliation:{accounts:2,active_receipt_movements:1,settlements_without_active_account:0,
      reversals_without_matching_settlement:0,paid_accounts_without_active_receipt_movement:1,duplicate_active_receipt_references:0}
  });
  const b=await inspectNativeFinance({...input,companyId:'QA-B'});
  assert.equal(b.reconciliation.accounts,1);
  assert.equal(b.reconciliation.paid_accounts_without_active_receipt_movement,0);
  assert.equal((await inspectNativeFinance({...input,companyId:'QA-MISSING'})).settlementGate,'missing');
  // Simulate an incorrectly provisioned QA role without changing any rows.
  await db.query(`REVOKE SELECT ON nextos_native.operational_finance_command FROM nextos_app_operational;
   GRANT SELECT(company_id,command_id,actor_id,source_id,movement_id)
     ON nextos_native.operational_finance_command TO nextos_app_operational`);
  const missingRead=await inspectNativeFinance({...input,companyId:'QA-A'});
  assert.equal(missingRead.technicalChecks.requiredReadColumnsGranted,false);
  assert.equal(missingRead.technicalChecks.requiredColumnsGranted,true);
  assert.equal(missingRead.technicalChecks.appendOnlyLedgers,true);
  assert.equal(missingRead.authorizationGranted,false);
  await db.query(`GRANT SELECT ON nextos_native.operational_finance_command TO nextos_app_operational;
   GRANT UPDATE(line_count) ON nextos_native.operational_finance_batch TO nextos_app_operational`);
  const overgrant=await inspectNativeFinance({...input,companyId:'QA-A'});
  assert.equal(overgrant.technicalChecks.requiredReadColumnsGranted,true);
  assert.equal(overgrant.technicalChecks.appendOnlyLedgers,false);
  assert.equal(overgrant.technicalChecks.applicationCannotModifyGate,true);
  assert.equal(overgrant.settlementGate,'closed');
  assert.equal(overgrant.authorizationGranted,false);
  await db.query('REVOKE UPDATE(line_count) ON nextos_native.operational_finance_batch FROM nextos_app_operational');
  assert.equal((await inspectNativeFinance({...input,companyId:'QA-A'})).technicalChecks.appendOnlyLedgers,true);
  await assert.rejects(application.query("UPDATE nextos_native.operational_finance_gate SET settlement_ready=true"),e=>e.code==='42501');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_native.operational_record')).rows[0].n,before);
  console.log('NEXTOS_FINANCE_OPERATOR_READONLY_REAL_PG16_OK');
} finally {
  await application?.end();
  await db.end();
}
