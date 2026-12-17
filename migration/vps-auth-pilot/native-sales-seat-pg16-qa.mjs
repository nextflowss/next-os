// Integration QA only: fresh PG16, isolated DB, synthetic tenants, no providers.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import pg from 'pg';

const {NEXTOS_QA_PASSWORD_FILE: secretFile, NEXTOS_QA_PORT: portRaw} = process.env;
const port = Number(portRaw);
const database = 'nextos_migration_sales_lastseat';
if (!/^\/tmp\/nextos-staff-pg16-[A-Za-z0-9]+\/pgpass$/.test(secretFile ?? '')
    || !/^[0-9]{4,5}$/.test(portRaw ?? '') || !Number.isInteger(port) || port < 1024 || port > 65535) {
  throw Error('Provide only the fresh isolated PG16 CI fixture');
}
const password = (await readFile(secretFile, 'utf8')).trim();
assert.match(password, /^[a-f0-9]{64}$/);
const pool = new pg.Pool({
  host: '127.0.0.1', port, database, user: 'nextos_qa_owner', password,
  ssl: false, max: 4, connectionTimeoutMillis: 4000, statement_timeout: 12000
});
const caps = {start: 3, business: 10, pro: 20, pro_max: 40};
const insert = `INSERT INTO nextos_auth.membership(identity_id,company_id,role,enabled)
  VALUES($1,$2,'operations',true)`;
const readState = async company => (await pool.query(`
  SELECT seat_limit, reserved_staff,
    (SELECT count(*)::int FROM nextos_auth.membership m
     WHERE m.company_id=e.company_id AND m.enabled) AS actual
  FROM nextos_sales.workspace_entitlement e WHERE company_id=$1`, [company])).rows[0];
const membership = async (company, id) => (await pool.query(`
  SELECT enabled FROM nextos_auth.membership WHERE company_id=$1 AND identity_id=$2`, [company,id])).rows;
const state = (seat_limit, reserved_staff) => ({seat_limit,reserved_staff,actual:reserved_staff});

async function race(company, cap, finishA) {
  const clients = [];
  let writeB;
  assert.deepEqual(await readState(company), state(cap,cap-1));
  try {
    const a = await pool.connect();clients.push(a);
    const b = await pool.connect();clients.push(b);
    const pidA = (await a.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    const pidB = (await b.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    assert.notEqual(pidA,pidB);
    for (const c of [a,b]) {
      await c.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      await c.query('SET LOCAL ROLE nextos_qa_seat_writer');
    }
    // A reserves the last slot and intentionally leaves its transaction open.
    assert.equal((await a.query(insert,['race-a',company])).rowCount,1);
    assert.deepEqual(await readState(company), state(cap,cap-1), 'uncommitted admission is not visible');
    writeB = b.query(insert,['race-b',company]).then(
      result => ({rowCount:result.rowCount}),
      error => ({code:error.code,message:error.message})
    );
    const deadline = Date.now()+8000;
    let overlap = false;
    while (Date.now()<deadline) {
      const blockers = (await pool.query('SELECT pg_blocking_pids($1) AS pids',[pidB])).rows[0].pids;
      if (blockers.includes(pidA)) {overlap=true;break;}
      await delay(25);
    }
    assert.equal(overlap,true,'independent transaction must wait on first admission');
    const commit = finishA==='COMMIT';
    await a.query(commit?'COMMIT':'ROLLBACK');
    const result = await writeB;
    if (commit) {
      assert.equal(result.code,'23514');
      assert.match(result.message,/Managed staff seat limit reached/);
      await b.query('ROLLBACK');
    } else {
      assert.deepEqual(result,{rowCount:1});
      await b.query('COMMIT');
    }
    const winner = commit?'race-a':'race-b';
    const loser  = commit?'race-b':'race-a';
    assert.deepEqual(await membership(company,winner),[{enabled:true}]);
    assert.deepEqual(await membership(company,loser),[]);
    assert.deepEqual(await readState(company),state(cap,cap));
    // Removal of a disposable fixture brings it to exactly one slot open again.
    await pool.query('DELETE FROM nextos_auth.membership WHERE company_id=$1 AND identity_id=$2',[company,winner]);
    assert.deepEqual(await readState(company),state(cap,cap-1));
  } finally {
    // Finish A before waiting on B, so a failing assertion cannot hang cleanup.
    if (clients[0]) await clients[0].query('ROLLBACK').catch(()=>{});
    if (writeB) await writeB;
    if (clients[1]) await clients[1].query('ROLLBACK').catch(()=>{});
    for(const c of clients)c.release();
  }
}

try {
  const head = (await pool.query(`
    SELECT current_database() AS db,current_user AS usr,current_setting('server_version_num')::int AS version,
      (SELECT count(*)::int FROM pg_namespace WHERE nspname LIKE 'nextos_%') AS native_schemas
  `)).rows[0];
  assert.equal(head.db,database);
  assert.equal(head.usr,'nextos_qa_owner');
  assert.ok(head.version>=160000 && head.version<170000,'a real PostgreSQL 16 server is mandatory');
  assert.equal(head.native_schemas,0,'the database must be blank');
  await pool.query('CREATE SCHEMA nextos_native');
  for(const path of ['schema','staff-federated-schema','native-social-schema','native-operational-schema','native-sales-schema','native-sales-entitlement']) {
    await pool.query(await readFile(new URL('./'+path+'.sql',import.meta.url),'utf8'));
  }
  await pool.query(`
    CREATE ROLE nextos_qa_seat_writer NOLOGIN NOINHERIT;
    GRANT USAGE ON SCHEMA nextos_auth TO nextos_qa_seat_writer;
    GRANT INSERT ON nextos_auth.membership TO nextos_qa_seat_writer;
    UPDATE nextos_sales.cutover_gate SET legacy_reconciled=true;
    UPDATE nextos_sales.workspace_activation_gate SET authorization_ready=true;
    INSERT INTO nextos_auth.identity(id,email,enabled)
    SELECT 'seat-'||i,'seat-'||i||'@example.invalid',true FROM generate_series(1,38) AS ids(i);
    INSERT INTO nextos_auth.identity(id,email,enabled) VALUES
      ('race-a','race-a@example.invalid',true),('race-b','race-b@example.invalid',true);
  `);
  for (const [i,[plan,cap]] of Object.entries(Object.entries(caps))) {
    const n=Number(i), token=(n+1).toString(16), proof=token.repeat(64), id=token.repeat(32);
    const email='initial-'+n+'@example.invalid', sid='cs_test_LastSeat'+n;
    await pool.query(`INSERT INTO nextos_sales.checkout(checkout_id,plan,admin_email,admin_name,company_name,email_key,
        price_id,activation_hash,stripe_session_id,stripe_customer_id,stripe_subscription_id,status,trial_end)
      VALUES($1,$2,$3,'Test owner','Test workspace',$4,'price_LastSeat',$4,$5,$6,$7,'trialing',now()+interval '1 day')`,
      [id,plan,email,proof,sid,'cus_LastSeat'+n,'sub_LastSeat'+n]);
    assert.equal((await pool.query(`SELECT nextos_sales.redeem_workspace_checkout($1,$2,$3,$4,$5) AS created`,
      [sid,proof,'https://accounts.google.com','local-fixture-'+n,email])).rows[0].created,true);
    const company=(await pool.query('SELECT company_id FROM nextos_sales.workspace_entitlement WHERE checkout_id=$1',[id])).rows[0].company_id;
    assert.deepEqual(await readState(company),state(cap,1),'starting owner already occupies one seat');
    const seeded=await pool.query(`INSERT INTO nextos_auth.membership(identity_id,company_id,role,enabled)
      SELECT 'seat-'||i,$1,'operations',true FROM generate_series(1,$2::int) AS ids(i)`,[company,cap-2]);
    assert.equal(seeded.rowCount,cap-2);
    await race(company,cap,'COMMIT');
    await race(company,cap,'ROLLBACK');
  }
  console.log('NEXTOS_PG16_LAST_SEAT_OK: 4 plans, 8 overlapping admissions, commit and rollback verified.');
} finally {
  await pool.end();
}
