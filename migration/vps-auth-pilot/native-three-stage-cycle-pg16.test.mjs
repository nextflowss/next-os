// Run only against disposable PostgreSQL 16 with isolated schema, NEVER production.
// DATABASE_URL must point to a throwaway database with nextos_native.operational_record.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {initializeNativeThreeStageCycle} from './native-three-stage-cycle.mjs';
const url=process.env.NEXTOS_ISSUE41_TEST_DATABASE_URL;
if(!url||!url.includes('migration_'))throw Error('Set NEXTOS_ISSUE41_TEST_DATABASE_URL to a disposable migration database');
const pool=new pg.Pool({connectionString:url,max:2});
const company='qa_issue41_company',cycleId='qa_issue41_cycle';
const scope={company:{id:company,plano:'Business',is_plataforma:false,three_stage_cycle_enabled:true},profile:{papel:'admin'}};
const body={operation:'initialize_three_stage_cycle',empresaId:company,cycleId};
const tx=async()=>{const client=await pool.connect();try{await client.query('BEGIN');const r=await initializeNativeThreeStageCycle({db:client,scope,body,enabled:true});await client.query('COMMIT');return r}catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}};
test('two connections, exactly three tasks, repeat and legacy',async()=>{
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query(`INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload)
 VALUES($1,'CicloMensal',$2,$3::jsonb)`,[company,cycleId,JSON.stringify({id:cycleId,empresa_id:company,cliente_id:'qa_client',responsavel_id:'qa_staff',tipo_producao:'audiovisual',modelo_tarefas:'tres_etapas_v1'})]);
  await client.query('COMMIT');
 }finally{client.release()}
 try{
  const results=await Promise.all([tx(),tx()]);
  assert.deepEqual(results.map(x=>x.created).sort(),[0,3]);
  assert.equal(results.find(x=>x.created===0).repeated,true);
  const count=await pool.query(`SELECT count(*)::int AS n FROM nextos_native.operational_record
 WHERE company_id=$1 AND resource='Tarefa' AND payload->>'ciclo_mensal_id'=$2`,[company,cycleId]);
  assert.equal(count.rows[0].n,3);
 }finally{
  await pool.query('DELETE FROM nextos_native.operational_record WHERE company_id=$1',[company]);
  await pool.end();
 }
});
