// Offline preparation only. No invitation, entitlement, access link or approved-version writes.
import {createHash} from 'node:crypto';
import {createPrivatePdfReader,derivePrivatePdfObjectId} from './native-private-portal-pdf.mjs';
const sha=data=>createHash('sha256').update(data).digest('hex');
const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(value);
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const exact=(obj,keys)=>obj&&Object.getPrototypeOf(obj)===Object.prototype&&
  Object.keys(obj).length===keys.length&&keys.every(key=>Object.hasOwn(obj,key));
const scope=['empresaId','clientId','scopeType','scopeId','generationId','sourceVersion','linkHash','recipientAudience','providerFileId','sourceVersionFingerprint','pdfSha256','byteLength'];
const bad=()=>Error('PRIVATE_PDF_EXACT_APPROVAL_REQUIRED');
/** The expected digest must be independently reviewed/pinned, never a value supplied by the file or by its legacy approval status. */
export async function stageReviewedClientPdf({db,proofBytes,expectedProofSha256,pdfBytes}){
 if(!Buffer.isBuffer(proofBytes)||proofBytes.length<1||proofBytes.length>16384||!hex(expectedProofSha256)||
   sha(proofBytes)!==expectedProofSha256||!Buffer.isBuffer(pdfBytes)||typeof db?.query!=='function')throw bad();
 let proof;
 try{proof=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(proofBytes));}catch{throw bad();}
 if(!exact(proof,['reviewedSource','approval'])||!exact(proof.reviewedSource,scope)||
    !exact(proof.approval,[...scope,'evidenceSha256','decision','method']))throw bad();
 const {reviewedSource:r,approval:a}=proof;
 if(!scope.every(key=>a[key]===r[key])||a.method!=='verified_exact_pdf'||a.decision!=='approved'||
    !hex(a.evidenceSha256)||!hex(r.sourceVersionFingerprint)||!hex(r.pdfSha256)||!hex(r.linkHash)||
    r.recipientAudience!=='client'||!['cycle','project'].includes(r.scopeType)||
    ![r.empresaId,r.clientId,r.scopeId,r.generationId,r.sourceVersion,r.providerFileId].every(id))throw bad();
 const manifest={empresaId:r.empresaId,clientId:r.clientId,scopeType:r.scopeType,scopeId:r.scopeId,
   linkHash:r.linkHash,kind:'client',version:r.sourceVersion,sha256:r.pdfSha256,byteLength:r.byteLength};
 const objectId=derivePrivatePdfObjectId(manifest);
 const entry={...manifest,objectId};
 // Verify with the same scoped, immutable byte reader that production would use.
 const privateRead=createPrivatePdfReader([entry],async()=>pdfBytes);
 const bytes=await privateRead(objectId,manifest);
 if(!bytes)throw bad();
 const candidateId=sha(JSON.stringify(['nextos-client-pdf-stage-v1',objectId,r.generationId,r.providerFileId,expectedProofSha256]));
 const params=[candidateId,r.empresaId,r.clientId,r.scopeType,r.scopeId,r.generationId,r.sourceVersion,r.linkHash,
   objectId,r.pdfSha256,expectedProofSha256,r.byteLength];
 const {rows}=await db.query(`INSERT INTO nextos_portal_pilot.client_pdf_staging
   (candidate_id,company_id,client_id,scope_type,scope_id,generation_id,source_version,link_hash,object_id,pdf_sha256,proof_sha256,byte_length)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::integer)
   ON CONFLICT(candidate_id) DO NOTHING RETURNING candidate_id`,params);
 if(rows.length!==1){
   const prior=(await db.query(`SELECT candidate_id FROM nextos_portal_pilot.client_pdf_staging
      WHERE candidate_id=$1 AND company_id=$2 AND client_id=$3 AND scope_type=$4 AND scope_id=$5 AND generation_id=$6
       AND source_version=$7 AND link_hash=$8 AND object_id=$9 AND pdf_sha256=$10 AND proof_sha256=$11 AND byte_length=$12::integer`,params)).rows;
   if(prior.length!==1||prior[0].candidate_id!==candidateId)throw Error('PRIVATE_PDF_STAGING_UNCONFIRMED');
 }else if(rows[0].candidate_id!==candidateId)throw Error('PRIVATE_PDF_STAGING_UNCONFIRMED');
 return {candidateId,entry,bytes,staged:true,published:false};
}
