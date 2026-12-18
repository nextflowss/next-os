import {createHash,randomBytes} from 'node:crypto';

const role='nextos_app_private_proof';
const dbName=/^nextos_proof_[a-z0-9_]{1,42}$/;
const nominalDbName=/^nextos_proof_nominal_[a-z0-9_]{1,34}$/;
const fingerprint=/^[0-9a-f]{64}$/;
const opaque=/^[A-Za-z0-9_-]{43}$/;
const match=(v,rx)=>typeof v==='string'&&rx.test(v);
const digest=v=>createHash('sha256').update(v).digest('hex');
const oneTrue=result=>result?.rows?.length===1&&result.rows[0]?.accepted===true;
const stateQuery=nominal=>`SELECT current_database() AS database, r.rolname AS role,
 current_user=session_user AND r.rolcanlogin
 AND NOT (r.rolsuper OR r.rolinherit OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
 AND NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE member=r.oid)
 AND NOT has_database_privilege(r.oid,current_database(),'CREATE,TEMP')
 AND has_schema_privilege(r.oid,'nextos_private_proof','USAGE')
 AND has_function_privilege(r.oid,'nextos_private_proof.claim_pair(text,text)','EXECUTE')
 AND has_function_privilege(r.oid,'nextos_private_proof.resolve_session(text)','EXECUTE')
 ${nominal?`AND NOT has_function_privilege(r.oid,'nextos_private_proof.record_subject_once(text,text)','EXECUTE')
 AND has_function_privilege(r.oid,'nextos_private_proof.resolve_nominal_review(text)','EXECUTE')
 AND has_function_privilege(r.oid,'nextos_private_proof.record_nominal_subject_once(text,text,text,boolean)','EXECUTE')`:
 `AND has_function_privilege(r.oid,'nextos_private_proof.record_subject_once(text,text)','EXECUTE')`}
 AND has_function_privilege(r.oid,'nextos_private_proof.start_oauth(text,text,text,text)','EXECUTE')
 AND has_function_privilege(r.oid,'nextos_private_proof.consume_oauth(text,text)','EXECUTE')
 AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='nextos_private_proof' AND c.relkind IN ('r','p','v','m','f')
  AND (c.relowner=r.oid OR has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
    OR has_table_privilege(r.oid,c.oid,'DELETE,TRUNCATE,TRIGGER'))) AS allowed
 FROM pg_roles r WHERE r.rolname=current_user`;

export async function openPrivateGoogleProofStore({pool,database,resolveNominalAddress}={}){
 const nominal=resolveNominalAddress!==undefined;
 if(typeof pool?.connect!=='function'||!match(database,dbName)||match(database,nominalDbName)!==nominal||
  (nominal&&typeof resolveNominalAddress!=='function'))throw Error('PRIVATE_PROOF_STORE_UNAVAILABLE');
 const checked=await pool.connect();
 try{
  const {rows}=await checked.query(stateQuery(nominal));
  if(rows?.length!==1||rows[0]?.database!==database||rows[0]?.role!==role||rows[0]?.allowed!==true)
   throw Error('PRIVATE_PROOF_STORE_ROLE_REJECTED');
 }finally{checked.release();}
 async function run(sql,args,write){
  let c,committed=false;
  try{
   c=await pool.connect();
   await c.query(write?'BEGIN':'BEGIN READ ONLY');
   if(write)await c.query('SET LOCAL synchronous_commit=on');
   const result=await c.query(sql,args);
   await c.query('COMMIT');
   committed=true;
   return result;
  }catch{
   // A connection loss after COMMIT may have written; stop, never retry.
   throw Error('PRIVATE_PROOF_STORE_UNCONFIRMED');
  }finally{
   if(c&&!committed)try{await c.query('ROLLBACK');}catch{/* retire connection */}
   c?.release(!committed);
  }
 }
 return Object.freeze({
  async claimReviewedPair(code){
   if(!match(code,opaque))return null;
   const bearer=randomBytes(32).toString('base64url');
   const result=await run('SELECT nextos_private_proof.claim_pair($1,$2) AS accepted',[digest(code),digest(bearer)],true);
   return oneTrue(result)?bearer:null;
  },
  oauthState:Object.freeze({
   async start({provider,stateHash,browserHash,nonceHash,verifier,previousSessionHash,enrollment,checkout}={}){
    if(provider!=='google'||![stateHash,browserHash,nonceHash].every(v=>match(v,fingerprint))||
      !match(verifier,opaque)||previousSessionHash!==null||enrollment!==undefined||checkout!==undefined)return false;
    return oneTrue(await run('SELECT nextos_private_proof.start_oauth($1,$2,$3,$4) AS accepted',[stateHash,browserHash,nonceHash,verifier],true));
   },
   async consume({provider,stateHash,browserHash}={}){
    if(provider!=='google'||![stateHash,browserHash].every(v=>match(v,fingerprint)))return null;
    const {rows}=await run('SELECT * FROM nextos_private_proof.consume_oauth($1,$2)',[stateHash,browserHash],true);
    if(rows?.length!==1||!match(rows[0].nonce_hash,fingerprint)||!match(rows[0].verifier,opaque))return null;
    return {provider,nonceHash:rows[0].nonce_hash,verifier:rows[0].verifier,
     createdAt:Number(rows[0].created_at_ms),previousSessionHash:null};
   },
  }),
  sessions:Object.freeze({async resolveIssuedSession(hash){
   if(!match(hash,fingerprint))return null;
   const {rows}=await run('SELECT * FROM nextos_private_proof.resolve_session($1)',[hash],false);
   if(rows?.length!==1||!match(rows[0].channel_ref,opaque))return null;
   return {purpose:'google_identity_only',channelRef:rows[0].channel_ref,bearerDigest:hash,revoked:false,
    issuedAtMs:Number(rows[0].issued_at_ms),expiresAtMs:Number(rows[0].expires_at_ms)};
  }}),
  receiptWriter:Object.freeze({async recordOnce({channelRef,issuer,subjectDigest}={}){
   if(nominal||issuer!=='https://accounts.google.com'||!match(channelRef,opaque)||!match(subjectDigest,fingerprint))return false;
   return oneTrue(await run('SELECT nextos_private_proof.record_subject_once($1,$2) AS accepted',[channelRef,subjectDigest],true));
  }}),
  ...(nominal?{privateNominalGoogleProof:Object.freeze({
   async resolveReviewedAddress({channelRef}={}){
    if(!match(channelRef,opaque))return null;
    const {rows}=await run('SELECT * FROM nextos_private_proof.resolve_nominal_review($1)',[channelRef],false);
    const reviewRef=rows?.length===1?rows[0]?.review_ref:null;
    if(!match(reviewRef,opaque))return null;
    // Confidential expected address comes from the separately authorized
    // private operator context. It never enters the SQL statement or receipt.
    const context=await resolveNominalAddress({channelRef,reviewRef});
    if(context?.channelRef!==channelRef||context?.reviewRef!==reviewRef||
     typeof context?.expectedAddress!=='string'||context.expectedAddress.length>254)return null;
    return {channelRef,reviewRef,purpose:'google_nominal_identity_only',expectedAddress:context.expectedAddress};
   },
   async recordMatchedSubjectOnce({channelRef,reviewRef,issuer,subjectDigest,expectedAddressMatched}={}){
    if(issuer!=='https://accounts.google.com'||!match(channelRef,opaque)||!match(reviewRef,opaque)||
     !match(subjectDigest,fingerprint)||expectedAddressMatched!==true)return false;
    return oneTrue(await run('SELECT nextos_private_proof.record_nominal_subject_once($1,$2,$3,$4) AS accepted',
     [channelRef,reviewRef,subjectDigest,true],true));
   },
  })}:{}),
 });
}

export async function setupReviewedPrivateGoogleProof(options={}){
 const store=await openPrivateGoogleProofStore(options);
 const {createPrivateGoogleProofChannel}=await import('./native-private-google-proof-channel.mjs');
 return Object.freeze({privateGoogleProof:Object.freeze({...createPrivateGoogleProofChannel(store),
  claimReviewedPair:store.claimReviewedPair}),state:store.oauthState,
  ...(store.privateNominalGoogleProof?{privateNominalGoogleProof:store.privateNominalGoogleProof}:{})});
}
