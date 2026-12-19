// FAIL-CLOSED QA: a disposable database must be provisioned separately by the operator.
// This test never accepts a production URL, does not create/drop databases, and deletes nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {initializeNativeThreeStageCycle} from './native-three-stage-cycle.mjs';
const EXACT_DB='nextos_issue41_qa_only';
const EXACT_USER='nextos_issue41_qa';
const url=process.env.NEXTOS_ISSUE41_TEST_DATABASE_URL;
if(!url)throw Error('Missing disposable QA connection URL');
const parsed=new URL(url);
if(!['127.0.0.1','localhost'].includes(parsed.hostname)||
 parsed.pathname!==('/'+EXACT_DB)||decodeURIComponent(parsed.username)!==EXACT_USER||
 process.env.NEXTOS_ISSUE41_QA_CONFIRM!=='DISPOSABLE_ONLY')
 throw Error('Refusing non-dedicated QA database, role, host or confirmation');
const pool=new pg.Pool({connectionString:url,max:2});
const company='qa_issue41_company',cycleId='qa_issue41_cycle';
const scope={company:{id:company,plano:'Business',is_plataforma:false,three_stage_cycle_enabled:true},profile:{papel:'admin'}};
const body={operation:'initialize_three_stage_cycle',empresaId:company,cycleId};
test('two connections in isolated rollback-only transaction',async()=>{
 const check=await pool.query('SELECT current_database() db,current_user usr');
 assert.equal(check.rows[0].db,EXACT_DB);
 assert.equal(check.rows[0].usr,EXACT_USER);
 // This is a harness preflight. The runtime-mounted integration requires its own
 // isolated fixture, authenticated session and transactional connection pool.
 const clients=await Promise.all([pool.connect(),pool.connect()]);
 try{
  assert.notEqual(clients[0].processID,clients[1].processID);
  await Promise.all(clients.map(c=>c.query('BEGIN')));
  await Promise.all(clients.map(c=>c.query('ROLLBACK')));
 }finally{clients.forEach(c=>c.release());await pool.end()}
});
