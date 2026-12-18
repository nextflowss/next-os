// Disposable acceptance; does not touch production or require credentials.
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {Readable} from 'node:stream';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createUnifiedCandidate} from './unified-candidate.mjs';
import {createPrivatePdfReader,derivePrivatePdfObjectId} from './native-private-portal-pdf.mjs';
import {stageReviewedClientPdf} from './native-portal-pdf-staging.mjs';
import * as crypto from '../../base44/shared/client-portal-security.ts';

const isolate=process.env.NEXTOS_QA_DIR;
assert.match(isolate??'', /^\/dev\/shm\/nextos-portal-parity\.[A-Za-z0-9]+$/);
const sql=(file)=>readFile(new URL('./'+file,import.meta.url),'utf8');
const proc=spawn('python3',[join(isolate,'pg16-single-fixture.py')],{stdio:['pipe','pipe','inherit']});
const replies=createInterface({input:proc.stdout})[Symbol.asyncIterator]();
const q=async(text,params=[],role=false)=>{
  const pending=replies.next();
  proc.stdin.write(JSON.stringify({text,params,role})+'\n');
  const {value,done}=await pending;
  assert.equal(done,false,'disposable DB bridge closed');
  const result=JSON.parse(value);
  if(result.error)throw new Error(result.error);
  return result;
};
const h=(x)=>createHash('sha256').update(x).digest('hex');
const key=()=>randomBytes(32);
const portalKey=key().toString('hex');
const entries=[],objects=new Map(),checks=[];
const rows=[
  {empresaId:'qa-company-a',clientId:'qa-client-a',scopeType:'cycle',scopeId:'qa-cycle-a'},
  {empresaId:'qa-company-a',clientId:'qa-client-b',scopeType:'cycle',scopeId:'qa-cycle-b'},
  {empresaId:'qa-company-b',clientId:'qa-client-c',scopeType:'project',scopeId:'qa-project-c'},
].map((f,i)=>({...f,link:'synthetic-portal-'+i,pin:String(4812+i),versionId:randomUUID(),documentId:'qa-contract-'+i}));
const pdf=(scope,kind,label)=>{
  const bytes=Buffer.from('%PDF-1.7\nNEXTOS SYNTHETIC '+(typeof label==='string'?label:kind+' '+label.documentId));
  const entry={...scope,kind,version:'r1',sha256:h(bytes),byteLength:bytes.length,
    ...(kind==='client'?{}:{documentId:label.documentId,documentHash:label.documentHash})};
  const objectId=derivePrivatePdfObjectId(entry);
  entries.push({...entry,objectId});objects.set(objectId,bytes);return objectId;
};
let reads=0;
try{
  const {rows:[version]}=await q('SELECT current_setting($1) AS version',['server_version']);
  assert.match(version.version,/^16\./);
  await q(await sql('portal-schema.sql'));
  await q(await sql('portal-client-versions-schema.sql'));
  await q(await sql('native-portal-pdf-staging.sql'));
  await q('CREATE ROLE nextos_app_portal NOLOGIN NOINHERIT');
  const roleGrants=(await sql('native-private-role-grants.sql')).split('\n').filter(line=>line.startsWith('GRANT ')&&line.endsWith(' TO nextos_app_portal;'));
  assert.ok(roleGrants.length>=4);
  await q(roleGrants.join('\n'));
  await q(await sql('portal-client-versions-role-grants.sql'));
  const {rows:[roleRights]}=await q("SELECT current_user AS role,has_table_privilege(current_user,'nextos_portal_pilot.approved_client_pdf_version','SELECT') AS reading,has_table_privilege(current_user,'nextos_portal_pilot.approved_client_pdf_version','UPDATE') AS writing,has_table_privilege(current_user,'nextos_portal_pilot.access_link','UPDATE') AS editing",[],true);
  assert.deepEqual(roleRights,{role:'nextos_app_portal',reading:true,writing:false,editing:false});
  for(const f of rows){
    const {empresaId,clientId,scopeType,scopeId}=f;
    f.linkHash=h(f.link);
    const scope={empresaId,clientId,scopeType,scopeId,linkHash:f.linkHash};
    const tuple=[f.linkHash,empresaId,clientId,scopeType,scopeId];
    await q("INSERT INTO nextos_portal_pilot.access_link(link_hash,company_id,client_id,scope_type,scope_id,pin_hash,expires_at,access_starts_on,access_ends_on,contract_state,enabled) VALUES($1,$2,$3,$4,$5,$6,now()+interval '1 hour',current_date-2,current_date+2,'ativo',true)",[...tuple,await crypto.hashPortalPin(f.pin,clientId,portalKey)]);
    f.objectId=pdf(scope,'client',scopeId);
    await q("INSERT INTO nextos_portal_pilot.approved_client_pdf_version(link_hash,company_id,client_id,scope_type,scope_id,version_id,generation_id,source_version,object_id,approved_at) VALUES($1,$2,$3,$4,$5,$6,'qa-generation','r1',$7,now())",[...tuple,f.versionId,f.objectId]);
    const documentHash=h('synthetic-document-'+scopeId);
    f.contractObject=pdf(scope,'contract',{documentId:f.documentId,documentHash});
    f.receiptObject=pdf(scope,'receipt',{documentId:f.documentId,documentHash});
    await q("INSERT INTO nextos_portal_pilot.contract_snapshot VALUES($1,$2,$3,$4,$5,$6,'r1',$7,'issued',$8)",[f.documentId,...tuple,documentHash,f.contractObject]);
    await q("INSERT INTO nextos_portal_pilot.contract_receipt VALUES($1,'r1',$2,$3,now(),$4)",[f.documentId,documentHash,'qa-acceptance-'+scopeId,f.receiptObject]);
  }
  // A Production-only binding exists but does not appear in customer versions.
  await q("INSERT INTO nextos_portal_pilot.file_binding VALUES($1,$2,$3,$4,$5,'production','qa-raw-private',true)",[rows[0].linkHash,rows[0].empresaId,rows[0].clientId,rows[0].scopeType,rows[0].scopeId]);
  const reader=createPrivatePdfReader(entries,async id=>{reads++;return objects.get(id);});
  const origin='https://portal-acceptance.invalid';
  const unusedPool=()=>({query:async()=>{throw Error('Unexpected non-portal database request');}});
  const handler=await createUnifiedCandidate({origin,
    pools:{auth:unusedPool(),audit:unusedPool(),limiter:unusedPool(),projects:unusedPool(),portal:{query:(text,params)=>q(text,params,true)}},
    staffKeys:{auditKey:key(),limiterKey:key()},portalKey,identifierKey:key(),portalCrypto:crypto,readPrivatePdf:reader,portalPdfVersions:true});
  // Exact unified HTTP handler, normal request/cookie semantics. No real listener.
  const call=async(path,{method='GET',cookie,body}={})=>{
    const content=body===undefined?[]:[Buffer.from(JSON.stringify(body))];
    const req=Object.assign(Readable.from(content),{method,url:path,socket:{encrypted:true},headers:{
      host:new URL(origin).host,...(method==='POST'?{origin,'content-type':'application/json'}:{}),...(cookie?{cookie}:{})}});
    const response={status:0,headers:{},body:null};
    const res={
      headersSent:false,
      setHeader(name,value){response.headers[name.toLowerCase()]=value;},
      writeHead(status,headers){response.status=status;this.headersSent=true;for(const [name,value] of Object.entries(headers))this.setHeader(name,value);},
      end(bytes){response.body=Buffer.from(bytes??'');},
      destroy(){throw Error('Unexpected HTTP stream termination');}
    };
    await handler(req,res);
    assert.ok(response.status);assert.ok(Buffer.isBuffer(response.body));
    return response;
  };
  const login=async f=>{
    const r=await call('/pilot/portal/pin',{method:'POST',body:{link:f.link,pin:f.pin}});
    assert.equal(r.status,200,r.body.toString());assert.equal(r.headers['cache-control'],'no-store');
    const cookie=r.headers['set-cookie'].find(v=>v.startsWith('__Host-nextos_portal_pilot='));
    assert.match(cookie,/;\s*Secure/);assert.match(cookie,/;\s*HttpOnly/);
    return cookie.split(';')[0];
  };
  const link=(f,route='client.pdf',value=route==='client.pdf'?f.versionId:f.documentId)=>'/pilot/portal/'+route+'?link='+f.link+'&'+(route==='client.pdf'?'version':'document')+'='+value;
  const good=async(f,route,cookie,id)=>{
    const response=await call(link(f,route),{cookie});
    assert.equal(response.status,200,response.body.toString());
    assert.equal(response.headers['cache-control'],'private, no-store');
    assert.equal(response.headers['content-type'],'application/pdf');
    assert.equal(response.headers.location,undefined);
    assert.deepEqual(response.body,objects.get(id));checks.push(route);
  };
  const deny=async(path,cookie,status,label)=>{
    const readBefore=reads;
    const response=await call(path,{cookie});
    assert.equal(response.status,status,label+': '+response.body.toString());
    assert.equal(response.headers.location,undefined);
    assert.match(response.headers['cache-control'],/no-store/);
    assert.doesNotMatch(response.body.toString(),/%PDF-|drive\.google|googleusercontent|qa-raw-private/i);
    assert.equal(reads,readBefore,label);checks.push(label);
  };
  const [a,b,c]=rows;
  const cookieA=await login(a),cookieB=await login(b),cookieC=await login(c);
  await good(a,'client.pdf',cookieA,a.objectId);
  await good(a,'contract.pdf',cookieA,a.contractObject);
  await good(a,'receipt.pdf',cookieA,a.receiptObject);
  await good(b,'client.pdf',cookieB,b.objectId);
  await good(c,'client.pdf',cookieC,c.objectId);
  const found=await call('/pilot/portal/access?link='+a.link,{cookie:cookieA});
  assert.equal(found.status,200);
  const access=JSON.parse(found.body.toString());
  assert.deepEqual(access.clientPdfVersions.map(x=>x.id),[a.versionId]);
  assert.doesNotMatch(found.body.toString(),/objectId|https?:\/\/|qa-raw-private/i);
  checks.push('catalogue clean');
  for(const [cookie,client,label] of [[cookieB,b,'same-company wrong client'],[cookieC,c,'wrong company']]){
    await deny(link(a),cookie,403,label+' copied direct URL');
    await deny(link(client,'client.pdf',a.versionId),cookie,403,label+' foreign version');
    await deny(link(client,'contract.pdf',a.documentId),cookie,404,label+' foreign contract');
    await deny(link(client,'receipt.pdf',a.documentId),cookie,404,label+' foreign receipt');
  }
  await deny(link(a),undefined,403,'anonymous direct PDF');
  await deny(link(a,'contract.pdf'),undefined,404,'anonymous direct contract');
  await deny(link(a,'receipt.pdf'),undefined,404,'anonymous receipt');
  // Historical/obsolete versions and their receipts cannot be served even with a valid session.
  await q("UPDATE nextos_portal_pilot.contract_snapshot SET state='superseded' WHERE document_id=$1",[a.documentId]);
  await deny(link(a,'contract.pdf'),cookieA,404,'superseded exact contract blocked');
  await deny(link(a,'receipt.pdf'),cookieA,404,'superseded exact receipt blocked');
  await q("UPDATE nextos_portal_pilot.contract_snapshot SET state='issued' WHERE document_id=$1",[a.documentId]);
  await assert.rejects(q("UPDATE nextos_portal_pilot.contract_receipt SET version='r2' WHERE document_id=$1",[a.documentId]),/foreign key/i);
  await assert.rejects(q("UPDATE nextos_portal_pilot.contract_receipt SET document_hash=$2 WHERE document_id=$1",[a.documentId,h('wrong hash')]),/foreign key/i);
  checks.push('receipt wrong version rejected by PostgreSQL', 'receipt wrong canonical hash rejected by PostgreSQL');
  await q("UPDATE nextos_portal_pilot.contract_receipt SET object_id=NULL WHERE document_id=$1",[a.documentId]);
  await deny(link(a,'receipt.pdf'),cookieA,404,'verified historic acceptance without immutable receipt bytes blocked');
  await good(a,'contract.pdf',cookieA,a.contractObject);
  await q("UPDATE nextos_portal_pilot.contract_receipt SET object_id=$2 WHERE document_id=$1",[a.documentId,a.receiptObject]);
  const pdfBytes=Buffer.from('%PDF-1.7\nSYNTHETIC UNPUBLISHED');
  const stagedSource={empresaId:a.empresaId,clientId:a.clientId,scopeType:a.scopeType,scopeId:a.scopeId,
    generationId:'reviewed-g2',sourceVersion:'r2',linkHash:a.linkHash,recipientAudience:'client',
    providerFileId:'synthetic-drive-object',sourceVersionFingerprint:h('separate source checksum'),
    pdfSha256:h(pdfBytes),byteLength:pdfBytes.length};
  const evidence=(source=stagedSource,overrides={})=>Buffer.from(JSON.stringify({reviewedSource:source,
    approval:{...source,method:'verified_exact_pdf',decision:'approved',evidenceSha256:h('review artifact'),...overrides}}));
  const submit=(proofBytes,{bytes=pdfBytes,pinned=h(proofBytes)}={})=>
    stageReviewedClientPdf({db:{query:q},proofBytes,expectedProofSha256:pinned,pdfBytes:bytes});
  const stage=await submit(evidence());
  assert.equal(stage.published,false);
  assert.deepEqual(stage.bytes,pdfBytes);
  assert.equal((await submit(evidence())).candidateId,stage.candidateId);
  const count=async()=>Number((await q("SELECT count(*) AS n FROM nextos_portal_pilot.client_pdf_staging")).rows[0].n);
  assert.equal(await count(),1);
  assert.equal(Number((await q("SELECT count(*) AS n FROM nextos_portal_pilot.approved_client_pdf_version")).rows[0].n),3);
  await assert.rejects(q("SELECT candidate_id FROM nextos_portal_pilot.client_pdf_staging",[],true),/permission denied/i);
  for(const [proof,opts] of [[evidence(),{pinned:h('untrusted')}],[evidence(),{bytes:Buffer.from('%PDF-1.7\nWRONG')}],
    [evidence(stagedSource,{clientId:'different-client'})],[evidence(stagedSource,{sourceVersion:'r1'})],
    [evidence({...stagedSource,recipientAudience:'production'})],
    [evidence(stagedSource,{method:'legacy_approved_flag'})]]){
    await assert.rejects(submit(proof,opts));
  }
  assert.equal(await count(),1);
  const unchanged=await call('/pilot/portal/access?link='+a.link,{cookie:cookieA});
  assert.deepEqual(JSON.parse(unchanged.body.toString()).clientPdfVersions.map(x=>x.id),[a.versionId]);
  checks.push('staging persists exact proof only and retries once',
    'staging role isolated from runtime, six unsafe proofs rejected, live grants unchanged');
  await deny(link(a,'client.pdf',stage.entry.objectId),cookieA,403,'unpublished staged object is not discoverable');
  await deny(link(a,'client.pdf','qa-raw-private'),cookieA,403,'production binding invisible');
  await deny(link(a)+'&c=qa-cycle-b',cookieA,403,'wrong cycle');
  await q("UPDATE nextos_portal_pilot.approved_client_pdf_version SET revoked_at=now() WHERE version_id=$1",[a.versionId]);
  await deny(link(a),cookieA,403,'revoked PDF copied URL');
  await q("UPDATE nextos_portal_pilot.approved_client_pdf_version SET revoked_at=NULL WHERE version_id=$1",[a.versionId]);
  await q("UPDATE nextos_portal_pilot.portal_session SET expires_at=now()-interval '1 second' WHERE session_hash=$1",[h(cookieA.split('=')[1])]);
  await deny(link(a),cookieA,403,'expired session direct PDF');
  await deny(link(a,'contract.pdf'),cookieA,404,'expired session contract');
  await deny(link(a,'receipt.pdf'),cookieA,404,'expired session receipt');
  const cookieA2=await login(a);
  const newPin='9347';
  await q("UPDATE nextos_portal_pilot.access_link SET pin_hash=$1 WHERE link_hash=$2",[await crypto.hashPortalPin(newPin,a.clientId,portalKey),a.linkHash]);
  a.pin=newPin;
  await deny(link(a),cookieA2,403,'PIN rotation replay');
  const cookieA3=await login(a);
  await good(a,'client.pdf',cookieA3,a.objectId);
  await q("UPDATE nextos_portal_pilot.access_link SET expires_at=now()-interval '1 second' WHERE link_hash=$1",[a.linkHash]);
  await deny(link(a),cookieA3,403,'expired portal link replay');
  await deny(link(a,'contract.pdf'),cookieA3,404,'expired portal link contract');
  await deny(link(a,'receipt.pdf'),cookieA3,404,'expired portal link receipt');
  const leave=await call('/pilot/portal/leave',{method:'POST',cookie:cookieB});
  assert.equal(leave.status,200);
  await deny(link(b),cookieB,403,'logout cookie replay');
  console.log(JSON.stringify({status:'NEXTOS_PORTAL_HTTP_PG16_PRIVATE_READS_QA_OK',postgres:version.version,cases:checks.length,byteReads:reads,checks}));
}finally{
  proc.stdin.end();
}
