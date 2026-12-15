// Infrastructure for the original maintainOperationalDeadlines daily automation.
// No default handler, no implicit service role and no HTTP endpoint.
const allowedCounters=new Set(['cycleUpdates','projectUpdates','taskDeadlineUpdates','pieceDeadlineUpdates','taskStateUpdates','checkedCycles','checkedProjects','cyclesCreated','driveJobsQueued']);
function checkedClock(value){
 if(!(value instanceof Date)||!Number.isFinite(value.getTime()))throw TypeError('Valid server clock required');
 return value.toISOString();
}
function validatedReceipt(value){
 if(!value||value.ok!==true||value.auditRecorded!==true||value.outboxRecorded!==true||
  typeof value.counts!=='object'||!value.counts||Array.isArray(value.counts)||
  Object.keys(value).length!==4||Object.keys(value.counts).length!==allowedCounters.size||
  Object.entries(value.counts).some(([k,v])=>!allowedCounters.has(k)||!Number.isSafeInteger(v)||v<0||v>100000))return null;
 return value.counts;
}
export const enqueueDailySql=`WITH clock AS (
 SELECT ($1::timestamptz AT TIME ZONE 'America/Sao_Paulo') AS local_now
) INSERT INTO nextos_native.daily_maintenance_job(company_id,business_date,next_attempt_at)
 SELECT g.company_id,clock.local_now::date,$1::timestamptz
 FROM nextos_native.daily_maintenance_gate g
 JOIN nextos_native.operational_company c ON c.company_id=g.company_id AND c.read_ready
 CROSS JOIN clock
 WHERE g.enabled AND c.payload->>'status'='ativa' AND c.payload->'arquivado'='false'::jsonb
  AND clock.local_now::time>=time '10:05'
 ON CONFLICT(company_id,business_date) DO NOTHING
 RETURNING company_id,business_date`;
const claimSql=`SELECT j.company_id AS "companyId",j.business_date::text AS "businessDate",j.attempts
 FROM nextos_native.daily_maintenance_job j
 JOIN nextos_native.daily_maintenance_gate g ON g.company_id=j.company_id AND g.enabled
 JOIN nextos_native.operational_company c ON c.company_id=j.company_id AND c.read_ready
 WHERE j.status='pending' AND j.attempts<5 AND j.next_attempt_at<=$1::timestamptz
 AND c.payload->>'status'='ativa' AND c.payload->'arquivado'='false'::jsonb
 ORDER BY j.next_attempt_at,j.company_id,j.business_date
 LIMIT 1 FOR UPDATE OF j SKIP LOCKED`;
export function createDailyMaintenanceScheduler({withTransaction,maintenance,now=()=>new Date()}){
 if(typeof withTransaction!=='function'||typeof now!=='function'||maintenance!==undefined&&typeof maintenance!=='function')throw TypeError('Dedicated scheduler transaction required');
 async function enqueueDue(){
  if(!maintenance)return {status:'handler_not_configured',queued:0};
  return withTransaction(async db=>{
   const result=await db.query(enqueueDailySql,[checkedClock(now())]);
   return {status:'ok',queued:result.rowCount};
  });
 }
 async function runOne(){
  if(!maintenance)return {status:'handler_not_configured'};
  return withTransaction(async db=>{
   const current=checkedClock(now()),selected=await db.query(claimSql,[current]);
   if(!selected.rows.length)return {status:'idle'};
   if(selected.rows.length!==1)throw Error('Invalid scheduler claim');
   const job=selected.rows[0],params=[job.companyId,job.businessDate];
   // Same tenant advisory lock as native operational commands.
   await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[job.companyId]);
   const gate=await db.query(`SELECT g.enabled AND c.read_ready AND c.payload->>'status'='ativa' AND c.payload->'arquivado'='false'::jsonb AS ready
    FROM nextos_native.daily_maintenance_gate g JOIN nextos_native.operational_company c USING(company_id)
    WHERE g.company_id=$1 FOR SHARE OF g,c`,[job.companyId]);
   if(gate.rows[0]?.ready!==true)return {status:'gate_closed'};
   let counts=null,failure='MAINTENANCE_FAILED';
   await db.query('SAVEPOINT maintenance_work');
   try{
    // The handler is a database-only adapter, never network calls. All
    // provider effects must be stored in a transactional, audited outbox.
    counts=validatedReceipt(await maintenance({db,companyId:job.companyId,businessDate:job.businessDate,runAt:current,commandId:'daily:'+job.companyId+':'+job.businessDate}));
    if(!counts){failure='RECEIPT_UNCONFIRMED';throw Error(failure);}
   }catch{
    await db.query('ROLLBACK TO SAVEPOINT maintenance_work');
    await db.query('RELEASE SAVEPOINT maintenance_work');
    const attempts=job.attempts+1,status=attempts>=5?'blocked':'pending',delaySeconds=Math.min(300*2**(attempts-1),3600);
    const saved=await db.query(`UPDATE nextos_native.daily_maintenance_job SET attempts=$3,status=$4,failure_code=$5,
     next_attempt_at=$6::timestamptz+make_interval(secs=>$7)
     WHERE company_id=$1 AND business_date=$2::date AND status='pending'`,[...params,attempts,status,failure,current,delaySeconds]);
    if(saved.rowCount!==1)throw Error('Scheduler failure receipt unavailable');
    return {status:status==='blocked'?'blocked':'retry_scheduled',attempts,code:failure};
   }
   await db.query('RELEASE SAVEPOINT maintenance_work');
   const saved=await db.query(`UPDATE nextos_native.daily_maintenance_job SET attempts=attempts+1,status='succeeded',completed_at=$3::timestamptz,
    result=$4::jsonb,failure_code=NULL WHERE company_id=$1 AND business_date=$2::date AND status='pending'`,[...params,current,JSON.stringify(counts)]);
   if(saved.rowCount!==1)throw Error('Scheduler success receipt unavailable');
   return {status:'succeeded',counts};
  });
 }
 return {enqueueDue,runOne};
}
