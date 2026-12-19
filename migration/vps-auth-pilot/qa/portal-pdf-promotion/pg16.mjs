import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createPrivatePdfReader,derivePrivatePdfObjectId} from '../../native-private-portal-pdf.mjs';
import {stageReviewedClientPdf} from '../../native-portal-pdf-staging.mjs';
import {preflightReviewedClientPdfPromotion,promoteReviewedClientPdf} from '../../native-portal-pdf-promotion.mjs';
import {postgresPortal} from '../../portal-postgres.mjs';
import {summarizePortalPdfReadiness} from '../../native-portal-pdf-readiness.mjs';

const name='nextos_portal_promotion_disposable_qa';
const marker=process.env.NEXTOS_QA_MARKER;
assert.match(marker??'',/^[a-f0-9]{48}$/);
assert.equal(process.env.PGDATABASE,name);
assert.equal(process.env.PGHOST,'127.0.0.1');
assert.equal(process.env.PGUSER,'nextos_portal_qa_owner');
assert.ok(process.env.PGPASSWORD);
const {default:{Pool}}=await import('pg');
const pool=new Pool({max:3,connectionTimeoutMillis:3000});
const sql=file=>readFile(new URL('../../'+file,import.meta.url),'utf8');
const h=x=>createHash('sha256').update(x).digest('hex');
const objects=new Map(),entries=[];
const link='synthetic-portal-link';
const company='qa-company',client='qa-client',scope='qa-cycle';

async function stage({empresaId=company,clientId=client,scopeId=scope,linkHash=h(link),label}){
 const pdfBytes=Buffer.from('%PDF-1.7\nsynthetic '+label);
 const entry={empresaId,clientId,scopeType:'cycle',scopeId,linkHash,kind:'client',version:label,sha256:h(pdfBytes),byteLength:pdfBytes.length};
 entry.objectId=derivePrivatePdfObjectId(entry); entries.push(entry);objects.set(entry.objectId,pdfBytes);
 const reviewedSource={empresaId,clientId,scopeType:'cycle',scopeId,linkHash,generationId:'generation-'+label,
  sourceVersion:label,recipientAudience:'client',providerFileId:'qa-'+label,sourceVersionFingerprint:h('fp'+label),
  pdfSha256:entry.sha256,byteLength:entry.byteLength};
 const approval={...reviewedSource,evidenceSha256:h('verified-'+label),decision:'approved',method:'verified_exact_pdf'};
 const proofBytes=Buffer.from(JSON.stringify({reviewedSource,approval})),proofSha256=h(proofBytes);
 const {candidateId}=await stageReviewedClientPdf({db:pool,proofBytes,expectedProofSha256:proofSha256,pdfBytes});
 return {entry,proofSha256,candidateId};
}

const createLink=(token,expires,enabled)=>pool.query(`INSERT INTO nextos_portal_pilot.access_link
 (link_hash,company_id,client_id,scope_type,scope_id,pin_hash,expires_at,access_starts_on,access_ends_on,contract_state,enabled)
 VALUES($1,$2,$3,'cycle',$4,$5,now()+$6::interval,current_date-2,current_date+2,'ativo',$7) RETURNING pin_version::text`,
 [h(token),company,client,scope,'x'.repeat(43),expires,enabled]).then(r=>r.rows[0].pin_version);

function promotion(staged,pinVersion,{versionId=randomUUID(),approvedAt='2026-01-01T00:00:00.000Z',override={}}={}){
 const {candidateId,proofSha256,entry}=staged;
 const promotionBytes=Buffer.from(JSON.stringify({candidateId,proofSha256,objectId:entry.objectId,versionId,pinVersion,approvedAt,...override}));
 return {pool,promotionBytes,expectedPromotionSha256:h(promotionBytes),entry,expectedDatabase:name,
  readVaultPdf:createPrivatePdfReader(entries,id=>objects.get(id))};
}
const run=(...args)=>promoteReviewedClientPdf(promotion(...args));
const inspect=(...args)=>preflightReviewedClientPdfPromotion(promotion(...args));
const status=result=>({status:result,authorizesPromotion:false});

try{
 const identity=(await pool.query("SELECT current_database() AS db,current_setting('server_version_num')::int AS version,current_user AS owner")).rows[0];
 assert.equal(identity.db,name); assert.equal(identity.owner,'nextos_portal_qa_owner');assert.ok(identity.version>=160000&&identity.version<170000);
 assert.deepEqual((await pool.query('SELECT marker FROM public.nextos_portal_disposable_marker')).rows,[{marker}]);
 assert.equal((await pool.query("SELECT to_regnamespace('nextos_portal_pilot') AS existing")).rows[0].existing,null);
 for(const file of ['portal-schema.sql','portal-client-versions-schema.sql','native-portal-pdf-staging.sql'])await pool.query(await sql(file));
 await pool.query('CREATE ROLE nextos_app_portal NOLOGIN NOINHERIT; GRANT USAGE ON SCHEMA nextos_portal_pilot TO nextos_app_portal');
 await pool.query(await sql('portal-client-versions-role-grants.sql'));
 const role=(await pool.query("SELECT has_table_privilege('nextos_app_portal','nextos_portal_pilot.client_pdf_staging','SELECT') AS staging,has_table_privilege('nextos_app_portal','nextos_portal_pilot.approved_client_pdf_version','INSERT') AS can_publish")).rows[0];
 assert.deepEqual(role,{staging:false,can_publish:false});

 const normal=await stage({label:'approved-one'}),pinVersion=await createLink(link,'1 hour',true),versionId=randomUUID();
 assert.deepEqual(await inspect(normal,pinVersion,{versionId}),status('candidate_matches'));
 assert.equal((await pool.query('SELECT count(*)::int n FROM nextos_portal_pilot.approved_client_pdf_version')).rows[0].n,0);
 const outcomes=await Promise.all([run(normal,pinVersion,{versionId}),run(normal,pinVersion,{versionId})]);
 assert.deepEqual(outcomes.map(x=>x.created).sort(),[false,true]);
 assert.deepEqual(await inspect(normal,pinVersion,{versionId}),status('already_recorded'));
 assert.deepEqual(await inspect(normal,pinVersion),status('blocked'));
 assert.deepEqual(await inspect(normal,pinVersion,{versionId,approvedAt:'2999-01-01T00:00:00.000Z'}),status('blocked'));
 const portal=postgresPortal(pool,createPrivatePdfReader(entries,id=>objects.get(id)),{approvedVersions:true});
 const ps=await portal.repository.activeScope(link);
 assert.deepEqual((await portal.repository.listApprovedClientPdfVersions(ps)).map(x=>x.id),[versionId]);
 assert.deepEqual(await portal.repository.approvedClientPdf(ps,versionId),objects.get(normal.entry.objectId));
 const summarize=()=>summarizePortalPdfReadiness({pool,expectedDatabase:name,
  readVaultPdf:createPrivatePdfReader(entries,id=>objects.get(id))});
 const preflight=await summarize();
 assert.deepEqual(preflight.links,{total:1,eligible:1});
 assert.deepEqual(preflight.approved,{total:1,nonRevoked:1,eligible:1,sampleWithStagedMetadata:1,inspected:1,
  vaultVerified:1,exactStagedBytesVerified:1,vaultMissingOrInvalid:0,scanIncomplete:false});
 assert.equal(preflight.staged.exactStagedBytesVerified,1);
 const deny=promise=>assert.rejects(promise,/PRIVATE_PDF_PROMOTION_NOT_AUTHORIZED/);
 await deny(run(normal,pinVersion)); // never overwrite the earlier version id
 await deny(run(await stage({empresaId:'qa-foreign-company',label:'wrong-company'}),pinVersion));
 await deny(run(await stage({clientId:'qa-foreign-client',label:'wrong-client'}),pinVersion));
 await deny(run(await stage({scopeId:'qa-foreign-cycle',label:'wrong-scope'}),pinVersion));
 await deny(run(await stage({label:'wrong-proof'}),pinVersion,{override:{proofSha256:h('wrong-proof')}}));
 await deny(run(await stage({label:'future-approval'}),pinVersion,{approvedAt:'2999-01-01T00:00:00.000Z'}));
 const expired='synthetic-expired-link', expiredPin=await createLink(expired,'-1 hour',true);
 await deny(run(await stage({linkHash:h(expired),label:'expired'}),expiredPin));
 const disabled='synthetic-disabled-link', disabledPin=await createLink(disabled,'1 hour',false);
 await deny(run(await stage({linkHash:h(disabled),label:'disabled'}),disabledPin));
 await pool.query("UPDATE nextos_portal_pilot.access_link SET pin_hash=$1 WHERE link_hash=$2",['y'.repeat(43),h(link)]);
 const current=(await pool.query("SELECT pin_version::text FROM nextos_portal_pilot.access_link WHERE link_hash=$1",[h(link)])).rows[0].pin_version;
 assert.notEqual(current,pinVersion);
 assert.deepEqual(await inspect(normal,pinVersion,{versionId}),status('blocked'));
 await deny(run(await stage({label:'stale-pin'}),pinVersion));
 await deny(run(normal,pinVersion,{versionId}));
 await pool.query('UPDATE nextos_portal_pilot.approved_client_pdf_version SET revoked_at=now() WHERE version_id=$1',[versionId]);
 assert.deepEqual(await inspect(normal,current,{versionId}),status('blocked'));
 await deny(run(normal,current,{versionId}));
 assert.deepEqual(await portal.repository.listApprovedClientPdfVersions(await portal.repository.activeScope(link)),[]);
 assert.equal((await pool.query('SELECT count(*)::int n FROM nextos_portal_pilot.approved_client_pdf_version')).rows[0].n,1);
 const final=await summarize(); assert.deepEqual(final.links,{total:3,eligible:1});
 assert.equal(final.approved.total,1); assert.equal(final.approved.nonRevoked,0); assert.equal(final.approved.eligible,0);
 assert.equal(final.staged.eligible,4);
 console.log('PORTAL_PROMOTION_AND_READINESS_PG16_EXACT_SCOPE_REPLAY_REVOCATION_OK');
}finally{await pool.end();}
