import {pathToFileURL} from 'node:url';

const databasePattern=/^nextos_(?:migration_p0_[0-9]{8}|finance_preflight_qa)$/;
const companyPattern=/^[A-Za-z0-9_-]{1,120}$/;
const runtimeRole='nextos_app_operational';
const failure=code=>Object.assign(Error(code),{code});

const connectionSql=`SELECT current_database() AS database,current_user AS role,
 current_user=session_user AND NOT r.rolsuper AND NOT r.rolbypassrls
 AND NOT EXISTS(SELECT FROM pg_catalog.pg_auth_members m WHERE m.member=r.oid) AS direct_limited_role,
 current_setting('server_version_num')::integer AS version,
 current_setting('transaction_read_only')='on' AS read_only,
 current_setting('transaction_isolation')='repeatable read' AS repeatable_read
 FROM pg_catalog.pg_roles r WHERE r.rolname=current_user`;

// These columns are read by the settlement/batch adapters, including the
// command predicates used for idempotency and the row returned by the write.
const scopeSql=`WITH required_reads(table_name,column_names) AS (VALUES
 ('operational_record',ARRAY['company_id','resource','record_id','payload','revision']),
 ('operational_finance_gate',ARRAY['company_id','settlement_ready']),
 ('operational_finance_command',ARRAY['company_id','command_id','actor_id','source_id','movement_id','fingerprint']),
 ('operational_finance_batch',ARRAY['company_id','batch_id','actor_id','fingerprint','line_count']),
 ('operational_task_command',ARRAY['company_id','command_id'])
), append_only(table_name) AS (VALUES
 ('operational_finance_command'),('operational_finance_batch')
), required(table_name, column_name, privilege) AS (VALUES
 ('operational_record','company_id','INSERT'),('operational_record','resource','INSERT'),
 ('operational_record','record_id','INSERT'),('operational_record','payload','INSERT'),
 ('operational_record','payload','UPDATE'),('operational_record','revision','UPDATE'),
 ('operational_finance_command','company_id','INSERT'),('operational_finance_command','command_id','INSERT'),
 ('operational_finance_command','actor_id','INSERT'),('operational_finance_command','source_id','INSERT'),
 ('operational_finance_command','movement_id','INSERT'),('operational_finance_command','fingerprint','INSERT'),
 ('operational_finance_batch','company_id','INSERT'),('operational_finance_batch','batch_id','INSERT'),
 ('operational_finance_batch','actor_id','INSERT'),('operational_finance_batch','fingerprint','INSERT'),
 ('operational_finance_batch','line_count','INSERT')
), fences(table_name,index_name) AS (VALUES
 ('operational_record','operational_finance_active_key'),('operational_record','operational_finance_one_reversal'),
 ('operational_finance_command','operational_finance_command_pkey'),('operational_finance_batch','operational_finance_batch_pkey'),
 ('operational_finance_command','operational_finance_command_company_id_movement_id_key')
)
SELECT c.read_ready,g.settlement_ready,
 NOT has_any_column_privilege(current_user,'nextos_native.operational_finance_gate','INSERT,UPDATE')
 AND NOT has_table_privilege(current_user,'nextos_native.operational_finance_gate','DELETE,TRUNCATE,TRIGGER')
 AND NOT pg_has_role(current_user,gates.relowner,'USAGE') AS cannot_modify_gate,
 NOT EXISTS(SELECT FROM required WHERE NOT has_column_privilege(current_user,
    'nextos_native.'||table_name,column_name,privilege)) AS required_columns_granted,
 NOT EXISTS(SELECT FROM required_reads r CROSS JOIN LATERAL unnest(r.column_names) AS col(name)
    WHERE NOT has_column_privilege(current_user,'nextos_native.'||r.table_name,col.name,'SELECT'))
    AS required_read_columns_granted,
 NOT EXISTS(SELECT FROM append_only a LEFT JOIN pg_catalog.pg_class ledger
    ON ledger.oid=to_regclass('nextos_native.'||a.table_name)
    WHERE ledger.oid IS NULL OR pg_has_role(current_user,ledger.relowner,'USAGE')
    OR has_any_column_privilege(current_user,ledger.oid,'UPDATE')
    OR has_table_privilege(current_user,ledger.oid,'DELETE,TRUNCATE,TRIGGER')) AS append_only_ledgers,
 NOT EXISTS(SELECT FROM fences f WHERE NOT EXISTS(
    SELECT FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class ix ON ix.oid=i.indexrelid
    WHERE i.indrelid=to_regclass('nextos_native.'||f.table_name)
    AND ix.oid=to_regclass('nextos_native.'||f.index_name) AND i.indisunique AND i.indisvalid AND i.indisready
    AND (i.indpred IS NOT NULL)=(f.table_name='operational_record'))) AS unique_fences_present
 FROM nextos_native.operational_company c
 CROSS JOIN pg_catalog.pg_class gates
 LEFT JOIN nextos_native.operational_finance_gate g ON g.company_id=c.company_id
 WHERE c.company_id=$1 AND gates.oid=to_regclass('nextos_native.operational_finance_gate')`;

const reconcileSql=`WITH finance AS (
 SELECT record_id, payload->>'natureza' AS nature,payload->>'baixa_tipo' AS kind,
 payload->>'financeiro_origem_id' AS origin,payload->>'baixa_estorno_de_id' AS reversal_of,
 payload->>'baixa_id' AS receipt_id,payload->>'status_pagamento' AS status
 FROM nextos_native.operational_record
 WHERE company_id=$1 AND resource='Financeiro' AND coalesce(payload->>'arquivado','false')='false'
), accounts AS (
 SELECT * FROM finance WHERE nature IN ('conta_receber','conta_pagar')
), settlements AS (
 SELECT * FROM finance WHERE kind IN ('parcial','total')
), reversals AS (
 SELECT * FROM finance WHERE kind='estorno'
), live_receipts AS (
 SELECT s.* FROM settlements s WHERE s.status='pago'
 AND NOT EXISTS(SELECT FROM reversals r WHERE r.origin=s.origin AND r.reversal_of=s.record_id)
)
SELECT
 (SELECT count(*)::integer FROM accounts) AS accounts,
 (SELECT count(*)::integer FROM live_receipts) AS active_receipt_movements,
 (SELECT count(*)::integer FROM settlements s WHERE NOT EXISTS(SELECT FROM accounts a WHERE a.record_id=s.origin)) AS settlements_without_active_account,
 (SELECT count(*)::integer FROM reversals r WHERE NOT EXISTS(SELECT FROM settlements s
   WHERE s.origin=r.origin AND s.record_id=r.reversal_of)) AS reversals_without_matching_settlement,
 (SELECT count(*)::integer FROM accounts a WHERE a.status='pago'
   AND NOT EXISTS(SELECT FROM live_receipts s WHERE s.origin=a.record_id)) AS paid_accounts_without_active_receipt_movement,
 (SELECT count(*)::integer FROM (SELECT origin,receipt_id FROM live_receipts
   WHERE nullif(receipt_id,'') IS NOT NULL GROUP BY origin,receipt_id HAVING count(*)>1) duplicates) AS duplicate_active_receipt_references`;

const metrics=[
 'accounts','active_receipt_movements','settlements_without_active_account','reversals_without_matching_settlement',
 'paid_accounts_without_active_receipt_movement','duplicate_active_receipt_references',
];

export async function inspectNativeFinance({pool,expectedDatabase,companyId}){
 if(typeof expectedDatabase!=='string'||!databasePattern.test(expectedDatabase)||typeof companyId!=='string'||!companyPattern.test(companyId))
  throw failure('FINANCE_PREFLIGHT_INVALID_SCOPE');
 let db, transaction=false, result, error;
 try{
  db=await pool.connect();
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'); transaction=true;
  await db.query("SET LOCAL statement_timeout='5000ms'");
  const c=await db.query(connectionSql), connection=c.rows[0];
  if(c.rows.length!==1||connection.database!==expectedDatabase||connection.role!==runtimeRole||
   connection.direct_limited_role!==true||connection.read_only!==true||connection.repeatable_read!==true||
   !Number.isInteger(connection.version)||connection.version<160000||connection.version>=170000)
   throw failure('FINANCE_PREFLIGHT_WRONG_CONNECTION');
  const s=await db.query(scopeSql,[companyId]), scope=s.rows[0];
  if(s.rows.length!==1||scope.read_ready!==true)throw failure('FINANCE_PREFLIGHT_COMPANY_NOT_READY');
  if(![true,false,null].includes(scope.settlement_ready)||
   ['cannot_modify_gate','required_columns_granted','required_read_columns_granted','append_only_ledgers','unique_fences_present'].some(k=>typeof scope[k]!=='boolean'))
   throw failure('FINANCE_PREFLIGHT_RESULT_UNVERIFIED');
  const rows=(await db.query(reconcileSql,[companyId])).rows;
  if(rows.length!==1||metrics.some(k=>!Number.isSafeInteger(rows[0][k])||rows[0][k]<0))
   throw failure('FINANCE_PREFLIGHT_RESULT_UNVERIFIED');
  const reconciliation=Object.fromEntries(metrics.map(k=>[k,rows[0][k]]));
  result={
   readOnly:true,authorizationGranted:false,
   settlementGate:scope.settlement_ready===true?'unexpectedly_open':scope.settlement_ready===false?'closed':'missing',
   technicalChecks:{applicationCannotModifyGate:scope.cannot_modify_gate,
    requiredColumnsGranted:scope.required_columns_granted,requiredReadColumnsGranted:scope.required_read_columns_granted,
    appendOnlyLedgers:scope.append_only_ledgers,uniqueFencesPresent:scope.unique_fences_present},
   reconciliation,
  };
 }catch(e){
  error=String(e?.code??'').startsWith('FINANCE_PREFLIGHT_')?e:failure('FINANCE_PREFLIGHT_QUERY_FAILED');
 }finally{
  try{if(transaction)await db.query('ROLLBACK');}
  catch{error=failure('FINANCE_PREFLIGHT_ROLLBACK_FAILED');}
  finally{
   try{db?.release(error||undefined);}
   catch{error=failure('FINANCE_PREFLIGHT_RELEASE_FAILED');}
  }
 }
 if(error)throw error;
 return result;
}

async function cli(){
 let pool;
 try{
  const socket=process.env.PGHOST, database=process.env.PGDATABASE;
  if(typeof socket!=='string'||!socket.startsWith('/')||!databasePattern.test(database??'')||
   process.env.PGUSER!==runtimeRole||process.argv.length!==3)
   throw failure('FINANCE_PREFLIGHT_PRIVATE_SOCKET_REQUIRED');
  const {default:pg}=await import('pg');
  pool=new pg.Pool({host:socket,database,user:runtimeRole,max:1,connectionTimeoutMillis:4000});
  const result=await inspectNativeFinance({pool,expectedDatabase:database,companyId:process.argv[2]});
  console.log(JSON.stringify(result));
  if(result.settlementGate!=='closed'||Object.values(result.technicalChecks).some(v=>!v))process.exitCode=2;
 }catch(e){
  console.error(String(e?.code??'').startsWith('FINANCE_PREFLIGHT_')?e.code:'FINANCE_PREFLIGHT_UNAVAILABLE');
  process.exitCode=1;
 }finally{
  if(pool)await pool.end();
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await cli();
