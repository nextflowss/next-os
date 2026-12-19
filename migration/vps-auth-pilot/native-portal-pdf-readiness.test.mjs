import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {summarizePortalPdfReadiness} from './native-portal-pdf-readiness.mjs';

const sha=data=>createHash('sha256').update(data).digest('hex');
const data=Buffer.from('%PDF-1.7\nsynthetic');
const expectedDatabase='nextos_portal_promotion_disposable_qa';
const row={linkHash:sha('internal link hash'),empresaId:'internal-company',clientId:'internal-client',
 scopeType:'cycle',scopeId:'internal-scope',version:'internal-version',objectId:sha('private object')};
const exact={...row,pdf_sha256:sha(data),byte_length:data.length};
const withoutStaging={...row,pdf_sha256:null,byte_length:null};
function wired({access=true,eligible=true,staged=true,approved=true,
  db=expectedDatabase,stagedRows=[exact],approvedRows=[exact],rollbackError}={}){
 const log=[];
 const pool={async connect(){return {
  release(){log.push('release');},
  async query(sql,args){log.push(sql);
   if(sql==='ROLLBACK'&&rollbackError)throw Error('broken');
   if(sql.includes('current_database()'))return {rows:[{database:db,access,eligible,staged,approved}]};
   if(sql.includes('access_link'))return {rows:[{n:6}]};
   if(sql.startsWith('SELECT count')&&sql.trim().endsWith('eligible_link'))return {rows:[{n:2}]};
   const table=sql.includes('FROM nextos_portal_pilot.approved_client_pdf_version')?approvedRows:stagedRows;
   if(sql.startsWith('SELECT count'))return {rows:[{n:table.length}]};
   if(sql.startsWith('SELECT p.link_hash'))return {rows:table.slice(0,args[0])};
   return {rows:[]};
  }
 };}};
 return {pool,expectedDatabase,log};
}

test('read-only DB snapshot releases before vault access and returns counters only',async()=>{
 const f=wired({approvedRows:[exact,withoutStaging]}); const seen=[];
 const result=await summarizePortalPdfReadiness({...f,readVaultPdf:async(id,scope)=>{
  assert.equal(f.log.at(-1),'release');
  assert.deepEqual(scope,{linkHash:row.linkHash,empresaId:row.empresaId,clientId:row.clientId,
    scopeType:row.scopeType,scopeId:row.scopeId,version:row.version,kind:'client'});
  seen.push(id);return data;
 }});
 assert.equal(f.log[0],'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 assert.equal(f.log.at(-2),'ROLLBACK');
 assert.ok(f.log.every(query=>!/(?:INSERT|UPDATE|DELETE|ALTER|GRANT|COMMIT)/.test(query)));
 assert.ok(f.log.some(query=>query.includes('eligible_link a USING(link_hash,company_id,client_id,scope_type,scope_id)')));
 assert.ok(f.log.some(query=>query.includes('client_pdf_staging s\n     USING(link_hash,company_id,client_id,scope_type,scope_id,generation_id,source_version,object_id)')));
 assert.deepEqual(result.links,{total:6,eligible:2});
 assert.equal(result.approved.vaultVerified,2);
 assert.equal(result.approved.exactStagedBytesVerified,1);
 assert.equal(result.staged.exactStagedBytesVerified,1);
 assert.equal(result.approved.scanIncomplete,false);
 assert.equal(seen.length,3);
 assert.doesNotMatch(JSON.stringify(result),/internal|private object|clientId|stageProof|scopeId/);
});

test('missing projection or eligibility stays unknown and does not open the vault',async()=>{
 const f=wired({eligible:false,staged:false});
 const r=await summarizePortalPdfReadiness({...f,readVaultPdf:()=>assert.fail('must not open vault')});
 assert.equal(r.links.eligible,null);
 assert.equal(r.staged,null);
 assert.equal(r.approved.eligible,null);
 assert.equal(r.approved.total,1);
 assert.equal(r.approved.scanIncomplete,true);
});

test('denied/mutated bytes and no configured vault are not counted as verified',async()=>{
 const invalid=Buffer.from(data); invalid[10]^=1;
 const r=await summarizePortalPdfReadiness({...wired(),readVaultPdf:()=>invalid});
 assert.equal(r.approved.vaultVerified,0);
 assert.equal(r.approved.vaultMissingOrInvalid,1);
 assert.equal(r.approved.exactStagedBytesVerified,0);
 const noVault=await summarizePortalPdfReadiness(wired());
 assert.equal(noVault.vaultConfigured,false);
 assert.equal(noVault.approved.inspected,0);
 assert.equal(noVault.approved.scanIncomplete,true);
});

test('row and byte limits surface incomplete coverage',async()=>{
 const f=wired({approvedRows:[exact,exact]});
 const r=await summarizePortalPdfReadiness({...f,limit:1,byteBudget:data.length,readVaultPdf:()=>data});
 assert.equal(r.approved.eligible,2);
 assert.equal(r.approved.inspected,1);
 assert.equal(r.approved.scanIncomplete,true);
 assert.equal(r.staged.inspected,0);
 assert.equal(r.staged.scanIncomplete,true);
});

test('mismatched database is rolled back without searching private rows',async()=>{
 const f=wired({db:'nextos_other_db'});
 await assert.rejects(summarizePortalPdfReadiness(f),/PORTAL_PREFLIGHT_DATABASE_MISMATCH/);
 assert.equal(f.log.length,5);
 assert.equal(f.log.at(-2),'ROLLBACK');
});
