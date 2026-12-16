const hex=/^[a-f0-9]{64}$/;
const value=/^[A-Za-z0-9_-]{43}$/;
const providers=new Set(['google','microsoft','apple']);
export const socialStartSql=`WITH expired AS (
 DELETE FROM nextos_auth.social_flow WHERE expires_at<=now()
), gate AS (
 INSERT INTO nextos_auth.social_start_limit AS l(singleton,window_start,started) VALUES(true,now(),1)
 ON CONFLICT(singleton) DO UPDATE SET
  window_start=CASE WHEN l.window_start<=now()-interval '1 minute' THEN now() ELSE l.window_start END,
  started=CASE WHEN l.window_start<=now()-interval '1 minute' THEN 1 ELSE l.started+1 END
 WHERE l.window_start<=now()-interval '1 minute' OR l.started<60
 RETURNING singleton
)
INSERT INTO nextos_auth.social_flow(state_hash,provider,browser_hash,nonce_hash,verifier,previous_session_hash)
 SELECT $1,$2,$3,$4,$5,$6 FROM gate RETURNING state_hash`;
export const socialConsumeSql=`DELETE FROM nextos_auth.social_flow
 WHERE state_hash=$1 AND provider=$2 AND browser_hash=$3 AND expires_at>now()
 RETURNING provider,nonce_hash AS "nonceHash",verifier,previous_session_hash AS "previousSessionHash",
  (extract(epoch FROM created_at)*1000)::bigint::text AS "createdAt"`;
const enrollmentStartSql=socialStartSql
 .replace('previous_session_hash)', 'previous_session_hash,enrollment_hash,enrollment_company)')
 .replace('$5,$6 FROM', '$5,$6,$7,$8 FROM');
const enrollmentConsumeSql=socialConsumeSql+' ,enrollment_hash AS "enrollmentHash",enrollment_company AS "enrollmentCompany"';
const company=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
export function postgresSocialState(pool,{enrollmentEnabled=false}={}){
 if(typeof pool?.query!=='function')throw TypeError('Dedicated OAuth state pool required');
 return {
  async start(flow){
   if(!providers.has(flow?.provider)||![flow.stateHash,flow.browserHash,flow.nonceHash].every(x=>typeof x==='string'&&hex.test(x))||
     typeof flow.verifier!=='string'||!value.test(flow.verifier)||(flow.previousSessionHash!==null&&!hex.test(flow.previousSessionHash)))throw TypeError('Invalid flow');
   const args=[flow.stateHash,flow.provider,flow.browserHash,flow.nonceHash,flow.verifier,flow.previousSessionHash];
   const e=flow.enrollment;
   if(e&&(!enrollmentEnabled||flow.provider!=='google'||typeof e.hash!=='string'||!hex.test(e.hash)||!company(e.company)))throw TypeError('Invalid enrollment flow');
   if(enrollmentEnabled)args.push(e?.hash??null,e?.company??null);
   const r=await pool.query(enrollmentEnabled?enrollmentStartSql:socialStartSql,args);
   return r.rowCount===1;
  },
  async consume({stateHash,provider,browserHash}){
   if(!providers.has(provider)||!hex.test(stateHash)||!hex.test(browserHash))return null;
   const {rows}=await pool.query(enrollmentEnabled?enrollmentConsumeSql:socialConsumeSql,[stateHash,provider,browserHash]);
   if(rows.length!==1)return null;
   const x=rows[0],createdAt=Number(x.createdAt);
   if(x.provider!==provider||!hex.test(x.nonceHash)||!value.test(x.verifier)||!Number.isSafeInteger(createdAt)||
     (x.previousSessionHash!==null&&!hex.test(x.previousSessionHash)))throw Error('Invalid OAuth state');
   if(!enrollmentEnabled)return {...x,createdAt};
   const {enrollmentHash,enrollmentCompany,...state}=x;
   if(enrollmentHash===null&&enrollmentCompany===null)return {...state,createdAt};
   if(provider!=='google'||typeof enrollmentHash!=='string'||!hex.test(enrollmentHash)||!company(enrollmentCompany))throw Error('Invalid enrollment flow');
   return {...state,createdAt,enrollment:{hash:enrollmentHash,company:enrollmentCompany}};
  }
 };
}

export function postgresSocialFederation(pool){
 if(typeof pool?.query!=='function')throw TypeError('Dedicated federation pool required');
 return {async grantFederatedSession({provider,issuer,subject,tokenHash,expires}){
  const {rows}=await pool.query('SELECT nextos_auth.issue_social_session($1,$2,$3,$4,$5::timestamptz) AS granted',[provider,issuer,subject,tokenHash,new Date(expires)]);
  return rows.length===1&&rows[0].granted===true;
 }};
}

export function postgresGoogleStaffEnrollment(pool){
 if(typeof pool?.query!=='function')throw TypeError('Dedicated enrollment pool required');
 return async ({hash,company,issuer,subject,email})=>{
  const {rows}=await pool.query('SELECT nextos_auth.redeem_google_staff_invitation($1,$2,$3,$4,$5) AS redeemed',[hash,company,issuer,subject,email]);
  return rows.length===1&&rows[0].redeemed===true;
 };
}
