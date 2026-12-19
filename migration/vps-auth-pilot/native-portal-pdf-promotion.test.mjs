import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {derivePrivatePdfObjectId} from './native-private-portal-pdf.mjs';
import {preflightReviewedClientPdfPromotion,promoteReviewedClientPdf} from './native-portal-pdf-promotion.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex');
const approvedAt='2026-12-18T00:00:00.000Z';
const versionId='00000000-0000-4000-8000-000000000001';
const pinVersion='00000000-0000-4000-8000-000000000002';
const bytes=Buffer.from('%PDF-1.7\nsynthetic approved client pdf');
const entryBase={empresaId:'qa-company',clientId:'qa-client',scopeType:'cycle',scopeId:'qa-cycle',linkHash:sha('qa-link'),
  kind:'client',version:'qa-r1',sha256:sha(bytes),byteLength:bytes.length};
const entry={...entryBase,objectId:derivePrivatePdfObjectId(entryBase)};
const approval={candidateId:sha('qa-candidate'),proofSha256:sha('qa-proof'),objectId:entry.objectId,versionId,pinVersion,approvedAt};
const encoded=value=>Buffer.from(JSON.stringify(value));

function wired({acceptLock=true,inserted=true,allowReplay=false,readVault=bytes,record=approval,error,rollbackError,
 database='nextos_portal_disposable_qa',preflightRows=[{status:'candidate_matches'}]}={}){
 const log=[];
 let released;
 const pool={async connect(){
  log.push('open');
  return {release(e){released=e;log.push('release');},async query(sql,p){
   log.push({sql,p});
   if(sql==='ROLLBACK'&&rollbackError)throw rollbackError;
   if(sql==='SELECT current_database() AS database')return {rows:[{database}]};
   if(sql.startsWith('SELECT CASE'))return {rows:preflightRows};
   if(sql.includes('FOR UPDATE'))return {rows:acceptLock?[{pin_version:pinVersion}]:[]};
   if(sql.startsWith('INSERT')){
    if(error)throw error;
    return {rows:inserted?[{version_id:versionId}]:[]};
   }
   if(sql.includes('f.revoked_at IS NULL'))return {rows:allowReplay?[{version_id:versionId}]:[]};
   return {rows:[]};
  }};
 }};
 const promotionBytes=encoded(record);
 const options={pool,entry,promotionBytes,expectedPromotionSha256:sha(promotionBytes),expectedDatabase:'nextos_portal_disposable_qa',
  async readVaultPdf(id,scope){assert.equal(id,entry.objectId);assert.deepEqual(scope,entry);log.push('vault');return readVault;}};
 return {log,options,get released(){return released;}};
}

test('writes only one explicit candidate, after immutable vault read and current link/PIN fence',async()=>{
 const f=wired();
 assert.deepEqual(await promoteReviewedClientPdf(f.options),{versionId,created:true});
 assert.deepEqual(f.log.slice(0,2),['vault','open']);
 const queries=f.log.filter(x=>x.sql);
 assert.equal(queries[0].sql,'BEGIN ISOLATION LEVEL READ COMMITTED');
 assert.deepEqual(queries[2].p,[entry.linkHash]);
 assert.match(queries[2].sql,/FROM nextos_portal_pilot\.access_link[^]*FOR UPDATE/);
 assert.match(queries[3].sql,/JOIN nextos_portal_pilot\.eligible_link/);
 assert.match(queries[3].sql,/ON CONFLICT DO NOTHING/);
 assert.match(queries[3].sql,/a\.pin_version=\$13::uuid/);
 assert.deepEqual(queries[3].p,[entry.linkHash,approval.candidateId,approval.proofSha256,entry.objectId,
  entry.empresaId,entry.clientId,entry.scopeType,entry.scopeId,entry.version,entry.sha256,entry.byteLength,versionId,pinVersion,approvedAt]);
 assert.equal(queries[4].sql,'COMMIT');
});

test('identical unrevoked replay is idempotent; conflict/missing exact replay cannot succeed',async()=>{
 const replay=wired({inserted:false,allowReplay:true});
 assert.deepEqual(await promoteReviewedClientPdf(replay.options),{versionId,created:false});
 assert.ok(replay.log.some(x=>x.sql==='COMMIT'));
 const conflict=wired({inserted:false});
 await assert.rejects(promoteReviewedClientPdf(conflict.options),/PRIVATE_PDF_PROMOTION_NOT_AUTHORIZED/);
 assert.ok(conflict.log.some(x=>x.sql==='ROLLBACK'));
 assert.ok(!conflict.log.some(x=>x.sql==='COMMIT'));
});

test('requires independently pinned current approval and exact authentic immutable client bytes before touching SQL',async()=>{
 const invalid=[
  [wired(),{expectedPromotionSha256:sha('foreign record')}],
  [wired({record:{...approval,approvedAt:'2026-12-18'}}),{}],
  [wired({record:{...approval,notNeeded:true}}),{}],
  [wired({record:{...approval,objectId:sha('other object')}}),{}],
  [wired(),{entry:{...entry,empresaId:'qa-other-company'}}],
  [wired(),{entry:{...entry,clientId:'qa-other-client'}}],
  [wired(),{entry:{...entry,kind:'production'}}],
  [wired({readVault:Buffer.from(bytes).fill('x',10,11)}),{}],
  [wired({readVault:null}),{}],
 ];
 for(const [f,override] of invalid){
  await assert.rejects(promoteReviewedClientPdf({...f.options,...override}),/PRIVATE_PDF_PROMOTION_NOT_AUTHORIZED/);
  assert.ok(!f.log.includes('open'));
 }
});

test('PIN rotation denies before any mutation and releases connection',async()=>{
 const f=wired({acceptLock:false});
 await assert.rejects(promoteReviewedClientPdf(f.options),/PRIVATE_PDF_PROMOTION_NOT_AUTHORIZED/);
 assert.ok(!f.log.some(x=>x.sql?.includes('INSERT')));
 assert.deepEqual(f.log.slice(-2),[{sql:'ROLLBACK',p:undefined},'release']);
});

test('failed database rollback marks the connection unusable and preserves the primary failure',async()=>{
 const original=new Error('query failed'), rollback=new Error('socket closed');
 const f=wired({error:original,rollbackError:rollback});
 await assert.rejects(promoteReviewedClientPdf(f.options),e=>e===original);
 assert.equal(f.released,rollback);
});

test('nominal preflight sees candidate, exact replay or blockage but never authorizes a write',async()=>{
 for(const [preflightRows,status] of [
  [[{status:'candidate_matches'}],'candidate_matches'],
  [[{status:'already_recorded'}],'already_recorded'],
  [[{status:'blocked'}],'blocked'],
  [[],'blocked']
 ]){
  const f=wired({preflightRows});
  assert.deepEqual(await preflightReviewedClientPdfPromotion(f.options),{status,authorizesPromotion:false});
  assert.deepEqual(f.log.slice(0,2),['vault','open']);
  const queries=f.log.filter(x=>x.sql);
  assert.equal(queries[0].sql,'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  assert.equal(queries[2].sql,'SELECT current_database() AS database');
  assert.match(queries[3].sql,/JOIN nextos_portal_pilot\.eligible_link/);
  assert.match(queries[3].sql,/a\.pin_version=\$13::uuid/);
  assert.ok(queries.every(({sql})=>!/(?:INSERT INTO|FOR UPDATE|COMMIT)/.test(sql)));
  assert.deepEqual(f.log.slice(-2),[{sql:'ROLLBACK',p:undefined},'release']);
 }
});

test('nominal preflight stops on the wrong database, unverified file or ambiguous match',async()=>{
 const wrongDatabase=wired({database:'nextos_other'});
 await assert.rejects(preflightReviewedClientPdfPromotion(wrongDatabase.options),/PRIVATE_PDF_PROMOTION_NOT_AUTHORIZED/);
 assert.ok(!wrongDatabase.log.some(x=>x.sql?.includes('eligible_link')));
 const unreadable=wired({readVault:null});
 await assert.rejects(preflightReviewedClientPdfPromotion(unreadable.options),/PRIVATE_PDF_PROMOTION_NOT_AUTHORIZED/);
 assert.ok(!unreadable.log.includes('open'));
 const ambiguous=wired({preflightRows:[{status:'candidate_matches'},{status:'already_recorded'}]});
 await assert.rejects(preflightReviewedClientPdfPromotion(ambiguous.options),/PRIVATE_PDF_PROMOTION_NOT_AUTHORIZED/);
 assert.equal(ambiguous.log.at(-2).sql,'ROLLBACK');
});
