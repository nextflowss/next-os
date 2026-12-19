// Offline operator only. Do not import into an HTTP handler or grant to the runtime.
import {createHash} from 'node:crypto';
import {createPrivatePdfReader,derivePrivatePdfObjectId} from './native-private-portal-pdf.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const exact=(obj,keys)=>obj&&Object.getPrototypeOf(obj)===Object.prototype&&
 Object.keys(obj).length===keys.length&&keys.every(key=>Object.hasOwn(obj,key));
const denied=()=>Error('PRIVATE_PDF_PROMOTION_NOT_AUTHORIZED');
const fields=['candidateId','proofSha256','objectId','versionId','pinVersion','approvedAt'];
const scope=['empresaId','clientId','scopeType','scopeId','linkHash','kind','version','sha256','byteLength','objectId'];

// Serialize with link/PIN changes, then match staging and current eligibility without
// ever modifying the link, the staging record, or an already-approved/revoked version.
const lockLink=`SELECT pin_version::text
 FROM nextos_portal_pilot.access_link WHERE link_hash=$1 FOR UPDATE`;
const match=`SELECT s.candidate_id
 FROM nextos_portal_pilot.client_pdf_staging s
 JOIN nextos_portal_pilot.eligible_link a
 USING(link_hash,company_id,client_id,scope_type,scope_id)
 WHERE s.link_hash=$1 AND s.candidate_id=$2 AND s.proof_sha256=$3 AND s.object_id=$4
  AND s.company_id=$5 AND s.client_id=$6 AND s.scope_type=$7 AND s.scope_id=$8
  AND s.source_version=$9 AND s.pdf_sha256=$10 AND s.byte_length=$11::integer
  AND a.pin_version=$13::uuid AND a.expires_at>clock_timestamp()
  AND (clock_timestamp() AT TIME ZONE 'America/Fortaleza')::date >= a.access_starts_on
  AND ((clock_timestamp() AT TIME ZONE 'America/Fortaleza')::date <= a.access_ends_on OR a.access_ends_on IS NULL)
  AND $14::timestamptz<=clock_timestamp() AND $12::uuid IS NOT NULL`;
const insert=`INSERT INTO nextos_portal_pilot.approved_client_pdf_version
 (link_hash,company_id,client_id,scope_type,scope_id,version_id,generation_id,source_version,object_id,approved_at)
 SELECT s.link_hash,s.company_id,s.client_id,s.scope_type,s.scope_id,
  $12::uuid,s.generation_id,s.source_version,s.object_id,$14::timestamptz
 FROM nextos_portal_pilot.client_pdf_staging s JOIN (${match}) verified USING(candidate_id)
 ON CONFLICT DO NOTHING RETURNING version_id::text`;
const replay=`SELECT f.version_id::text
 FROM nextos_portal_pilot.client_pdf_staging s JOIN (${match}) verified USING(candidate_id)
 JOIN nextos_portal_pilot.approved_client_pdf_version f
 USING(link_hash,company_id,client_id,scope_type,scope_id,generation_id,source_version,object_id)
 WHERE f.version_id=$12::uuid AND f.approved_at=$14::timestamptz AND f.revoked_at IS NULL`;

const inspect=`SELECT CASE WHEN EXISTS (${replay}) THEN 'already_recorded'
  WHEN EXISTS (
   SELECT 1 FROM nextos_portal_pilot.approved_client_pdf_version f
   WHERE (f.link_hash=s.link_hash AND f.version_id=$12::uuid)
    OR (f.link_hash=s.link_hash AND f.generation_id=s.generation_id AND f.source_version=s.source_version)
    OR f.object_id=s.object_id
  ) THEN 'blocked' ELSE 'candidate_matches' END AS status
 FROM nextos_portal_pilot.client_pdf_staging s
 JOIN (${match}) verified USING(candidate_id)`;

async function verifyInputs({pool,promotionBytes,expectedPromotionSha256,entry,readVaultPdf}){
 if(typeof pool?.connect!=='function'||typeof readVaultPdf!=='function'||
    !Buffer.isBuffer(promotionBytes)||promotionBytes.length<1||promotionBytes.length>8192||
    !hex(expectedPromotionSha256)||sha(promotionBytes)!==expectedPromotionSha256||!exact(entry,scope))throw denied();
 let approved;
 try{approved=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(promotionBytes));}catch{throw denied();}
 if(!exact(approved,fields)||![approved.candidateId,approved.proofSha256,approved.objectId].every(hex)||
    ![approved.versionId,approved.pinVersion].every(uuid)||typeof approved.approvedAt!=='string'||
    !Number.isFinite(Date.parse(approved.approvedAt))||new Date(approved.approvedAt).toISOString()!==approved.approvedAt||
    entry.kind!=='client'||entry.objectId!==approved.objectId)throw denied();
 let read;
 try{
  if(derivePrivatePdfObjectId(entry)!==approved.objectId)throw denied();
  read=createPrivatePdfReader([entry],id=>readVaultPdf(id,entry));
 }catch{throw denied();}
 if(!await read(approved.objectId,entry))throw denied();

 const params=[entry.linkHash,approved.candidateId,approved.proofSha256,approved.objectId,
  entry.empresaId,entry.clientId,entry.scopeType,entry.scopeId,entry.version,entry.sha256,entry.byteLength,
  approved.versionId,approved.pinVersion,approved.approvedAt];
 return {approved,params};
}

/** Offline, point-in-time check only. Never authorizes a write or returns private identifiers. */
export async function preflightReviewedClientPdfPromotion(options){
 const {pool,expectedDatabase}=options;
 if(typeof expectedDatabase!=='string'||!/^nextos_[a-z0-9_]{1,50}$/.test(expectedDatabase))throw denied();
 const {params}=await verifyInputs(options);
 const db=await pool.connect();
 let unusable;
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await db.query("SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='8s'");
  const target=(await db.query('SELECT current_database() AS database')).rows;
  if(target.length!==1||target[0].database!==expectedDatabase)throw denied();
  const {rows}=await db.query(inspect,params);
  if(rows.length>1)throw denied();
  const status=rows[0]?.status??'blocked';
  if(!['candidate_matches','already_recorded','blocked'].includes(status))throw denied();
  return {status,authorizesPromotion:false};
 }finally{
  try{await db.query('ROLLBACK');}catch(error){unusable=error;throw denied();}
  finally{db.release(unusable);}
 }
}

/** Use only after a second review explicitly pins the promotion record, access and vault
 * object. readVaultPdf must be the scoped reader opened from the verified delivery vault. */
export async function promoteReviewedClientPdf(options){
 const {pool,entry}=options;
 const {approved,params}=await verifyInputs(options);
 const db=await pool.connect();
 let rollbackError;
 try{
  await db.query('BEGIN ISOLATION LEVEL READ COMMITTED');
  await db.query("SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='8s'");
  const locked=(await db.query(lockLink,[entry.linkHash])).rows;
  if(locked.length!==1||locked[0].pin_version!==approved.pinVersion)throw denied();
  const prepared=(await db.query(insert,params)).rows;
  const replayed=prepared.length===0?(await db.query(replay,params)).rows:null;
  const confirmed=replayed??prepared;
  if(confirmed.length!==1||confirmed[0].version_id!==approved.versionId)throw denied();
  await db.query('COMMIT');
  return {versionId:approved.versionId,created:replayed===null};
 }catch(error){
  try{await db.query('ROLLBACK');}catch(rollback){rollbackError=rollback;}
  throw error;
 }finally{db.release(rollbackError);}
}
