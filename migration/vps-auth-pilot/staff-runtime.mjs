import {createSessionService} from './session.mjs';
import {createPrivacyAudit,postgresAuditAppend,auditStaffAuth} from './privacy-audit.mjs';
import {createStaffAttemptGate,createStaffHttp} from './staff-http.mjs';
// Atomic per-account and overall limits. Global gate caps account-row creation.
// Fixed windows are a conservative pilot; distributed abuse/MFA review remains required.
export const consumeStatement=`WITH global_gate AS (
  INSERT INTO nextos_privacy.staff_global_attempt AS g(singleton,window_start,attempted)
  VALUES(true,now(),1)
  ON CONFLICT(singleton) DO UPDATE SET
    attempted=CASE WHEN g.window_start<=now()-interval '1 minute' THEN 1 ELSE g.attempted+1 END,
    window_start=CASE WHEN g.window_start<=now()-interval '1 minute' THEN now() ELSE g.window_start END
  WHERE g.window_start<=now()-interval '1 minute' OR g.attempted<60 RETURNING singleton
), account_gate AS (
  INSERT INTO nextos_privacy.staff_account_attempt AS a(account_ref,window_start,attempted)
  SELECT $1,now(),1 FROM global_gate
  ON CONFLICT(account_ref) DO UPDATE SET
    attempted=CASE WHEN a.window_start<=now()-interval '15 minutes' THEN 1 ELSE a.attempted+1 END,
    window_start=CASE WHEN a.window_start<=now()-interval '15 minutes' THEN now() ELSE a.window_start END
  WHERE a.window_start<=now()-interval '15 minutes' OR a.attempted<5 RETURNING account_ref
) SELECT EXISTS(SELECT 1 FROM account_gate) AS admitted`;
export function postgresStaffLimiter(pool){
  return async digest=>{
    if(!/^[a-f0-9]{64}$/.test(digest))throw TypeError('Invalid limiter reference');
    const {rows}=await pool.query(consumeStatement,[digest]);
    return rows?.length===1&&rows[0].admitted===true;
  };
}
export async function createStaffRuntime({origin,store,append,consume,auditKey,limiterKey,now=Date.now,federation}){
  if(!Buffer.isBuffer(auditKey)||!Buffer.isBuffer(limiterKey)||auditKey.equals(limiterKey))throw TypeError('Separate keys required');
  const sessions=await createSessionService({store,now});
  const record=createPrivacyAudit({key:auditKey,append,now});
  const auth=auditStaffAuth({sessions,federation,record});
  return createStaffHttp({origin,auth,admitAttempt:createStaffAttemptGate({key:limiterKey,consume}),now});
}
