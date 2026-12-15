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
export function postgresSocialState(pool){
 if(typeof pool?.query!=='function')throw TypeError('Dedicated OAuth state pool required');
 return {
  async start(flow){
   if(!providers.has(flow?.provider)||![flow.stateHash,flow.browserHash,flow.nonceHash].every(x=>typeof x==='string'&&hex.test(x))||
     typeof flow.verifier!=='string'||!value.test(flow.verifier)||(flow.previousSessionHash!==null&&!hex.test(flow.previousSessionHash)))throw TypeError('Invalid flow');
   const r=await pool.query(socialStartSql,[flow.stateHash,flow.provider,flow.browserHash,flow.nonceHash,flow.verifier,flow.previousSessionHash]);
   return r.rowCount===1;
  },
  async consume({stateHash,provider,browserHash}){
   if(!providers.has(provider)||!hex.test(stateHash)||!hex.test(browserHash))return null;
   const {rows}=await pool.query(socialConsumeSql,[stateHash,provider,browserHash]);
   if(rows.length!==1)return null;
   const x=rows[0],createdAt=Number(x.createdAt);
   if(x.provider!==provider||!hex.test(x.nonceHash)||!value.test(x.verifier)||!Number.isSafeInteger(createdAt)||
     (x.previousSessionHash!==null&&!hex.test(x.previousSessionHash)))throw Error('Invalid OAuth state');
   return {...x,createdAt};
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
