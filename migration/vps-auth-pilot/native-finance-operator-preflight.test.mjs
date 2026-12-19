import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectNativeFinance} from './native-finance-operator-preflight.mjs';

const expectedDatabase='nextos_finance_preflight_qa',companyId='fixture-tenant';
const healthyConnection={database:expectedDatabase,role:'nextos_app_operational',direct_limited_role:true,
 version:160016,read_only:true,repeatable_read:true};
const closedScope={read_ready:true,settlement_ready:false,cannot_modify_gate:true,
 required_columns_granted:true,required_read_columns_granted:true,append_only_ledgers:true,unique_fences_present:true};
const counts={accounts:4,active_receipt_movements:2,settlements_without_active_account:0,
 reversals_without_matching_settlement:1,paid_accounts_without_active_receipt_movement:2,
 duplicate_active_receipt_references:0};

function fixture({connection=healthyConnection,scope=closedScope,metrics=counts,throwAt='',rollbackFailed=false}={}){
 const statements=[],releases=[];
 const pool={async connect(){return {async query(sql,values){
  statements.push({sql,values});
  if(rollbackFailed&&sql==='ROLLBACK'||throwAt&&sql.includes(throwAt))throw Error('Sensitive driver diagnostic');
  if(sql.includes('current_database()'))return {rows:connection?[connection]:[]};
  if(sql.includes('WITH required_reads('))return {rows:scope?[scope]:[]};
  if(sql.includes('WITH finance AS'))return {rows:metrics?[metrics]:[]};
  return {rows:[]};
 },release(e){releases.push(e);}};}};
 return {statements,releases,run:(params={})=>inspectNativeFinance({pool,expectedDatabase,companyId,...params})};
}

test('checks role and tenant projection in one read-only snapshot; returns only aggregates',async()=>{
 const f=fixture({metrics:{...counts,private_value:'Never return row contents'}});
 const result=await f.run();
 assert.deepEqual(result,{readOnly:true,authorizationGranted:false,settlementGate:'closed',
  technicalChecks:{applicationCannotModifyGate:true,requiredColumnsGranted:true,requiredReadColumnsGranted:true,appendOnlyLedgers:true,uniqueFencesPresent:true},
  reconciliation:counts});
 assert.deepEqual(f.statements.map(x=>x.sql.trim().split(' ')[0]),['BEGIN','SET','SELECT','WITH','WITH','ROLLBACK']);
 assert.match(f.statements[0].sql,/REPEATABLE READ READ ONLY/);
 assert.deepEqual(f.statements.map(x=>x.values),[undefined,undefined,undefined,[companyId],[companyId],undefined]);
 assert.match(f.statements[4].sql,/WHERE company_id=\$1 AND resource='Financeiro'/);
 assert.match(f.statements[4].sql,/r.origin=s.origin AND r.reversal_of=s.record_id/);
 assert.deepEqual(f.releases,[undefined]);
});

test('rejects unsafe database, elevated or wrong role, PG major, or writable transaction before tenant reads',async()=>{
 for(const patch of [{database:'nextos-other'},{role:'postgres'},{direct_limited_role:false},
  {version:170000},{read_only:false},{repeatable_read:false}]){
  const f=fixture({connection:{...healthyConnection,...patch}});
  await assert.rejects(f.run(),{code:'FINANCE_PREFLIGHT_WRONG_CONNECTION'});
  assert.deepEqual(f.statements.map(x=>x.sql.trim().split(' ')[0]),['BEGIN','SET','SELECT','ROLLBACK']);
  assert.equal(f.releases[0].code,'FINANCE_PREFLIGHT_WRONG_CONNECTION');
 }
});

test('parameter validation and company readiness deny before reading any financial rows',async()=>{
 const invalid=fixture();
 await assert.rejects(invalid.run({companyId:"anything'--"}),{code:'FINANCE_PREFLIGHT_INVALID_SCOPE'});
 await assert.rejects(invalid.run({expectedDatabase:'postgres'}),{code:'FINANCE_PREFLIGHT_INVALID_SCOPE'});
 assert.deepEqual(invalid.statements,[]);
 for(const scope of [null,{...closedScope,read_ready:false}]){
  const f=fixture({scope});
  await assert.rejects(f.run(),{code:'FINANCE_PREFLIGHT_COMPANY_NOT_READY'});
  assert.equal(f.statements.some(x=>x.sql.includes('WITH finance AS')),false);
 }
});

test('missing or unexpectedly broad gate is reported and never grants authorization',async()=>{
 for(const [settlement_ready,settlementGate] of [[true,'unexpectedly_open'],[null,'missing']]){
  const f=fixture({scope:{...closedScope,settlement_ready,required_columns_granted:false,cannot_modify_gate:false}});
  const result=await f.run();
  assert.equal(result.settlementGate,settlementGate);
  assert.equal(result.authorizationGranted,false);
  assert.equal(result.technicalChecks.requiredColumnsGranted,false);
  assert.equal(result.technicalChecks.applicationCannotModifyGate,false);
  assert.equal(f.statements.at(-1).sql,'ROLLBACK');
 }
});

test('invalid aggregates or query failures do not publish private details or retain connections',async()=>{
 let f=fixture({metrics:{...counts,accounts:-1}});
 await assert.rejects(f.run(),{code:'FINANCE_PREFLIGHT_RESULT_UNVERIFIED'});
 f=fixture({throwAt:'WITH finance AS'});
 await assert.rejects(f.run(),{code:'FINANCE_PREFLIGHT_QUERY_FAILED',message:'FINANCE_PREFLIGHT_QUERY_FAILED'});
 assert.equal(f.statements.at(-1).sql,'ROLLBACK');
 assert.equal(f.releases.length,1);
 f=fixture({rollbackFailed:true});
 await assert.rejects(f.run(),{code:'FINANCE_PREFLIGHT_ROLLBACK_FAILED'});
 assert.equal(f.releases[0].code,'FINANCE_PREFLIGHT_ROLLBACK_FAILED');
});

test('reports missing replay reads and rewrite access independently, never as authorization',async()=>{
 for(const [field,output] of [['required_read_columns_granted','requiredReadColumnsGranted'],
  ['append_only_ledgers','appendOnlyLedgers']]){
  const f=fixture({scope:{...closedScope,[field]:false}});
  const result=await f.run();
  assert.equal(result.technicalChecks[output],false);
  assert.equal(result.technicalChecks.requiredColumnsGranted,true);
  assert.equal(result.technicalChecks.applicationCannotModifyGate,true);
  assert.equal(result.settlementGate,'closed');
  assert.equal(result.authorizationGranted,false);
  assert.equal(f.statements.at(-1).sql,'ROLLBACK');
  const invalid=fixture({scope:{...closedScope,[field]:null}});
  await assert.rejects(invalid.run(),{code:'FINANCE_PREFLIGHT_RESULT_UNVERIFIED'});
 }
});
