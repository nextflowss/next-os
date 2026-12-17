import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createPrivatePdfReader,derivePrivatePdfObjectId,openPrivatePdfDirectory} from './native-private-portal-pdf.mjs';
import {postgresPortal,statements} from './portal-postgres.mjs';
const bytes=Buffer.from('%PDF-1.7\nsynthetic fixture');
const scope={linkHash:'f'.repeat(64),empresaId:'a',clientId:'c',scopeType:'project',scopeId:'p',pinUpdatedAt:'pin-test'};
const fixture=(fields={})=>{
 const {pinUpdatedAt,...context}=scope;
 const entry={...context,kind:'client',version:'v1',sha256:createHash('sha256').update(bytes).digest('hex'),byteLength:bytes.length,...fields};
 return {...entry,objectId:derivePrivatePdfObjectId(entry)};
};
test('approved SQL scope reaches the reader and verified bytes are isolated',async()=>{
 const file=fixture(); let reads=0;
 const reader=createPrivatePdfReader([file],async(id,size)=>{
  reads++;assert.equal(id,file.objectId);assert.equal(size,bytes.length);return bytes;
 });
 const {repository}=postgresPortal({query:async(sql,params)=>{
  assert.equal(sql,statements.file);assert.deepEqual(params,[scope.linkHash,'a','c','project','p','pin-test']);
  return {rows:[{objectId:file.objectId}]};
 }},reader);
 const copy=await repository.approvedClientPdf(scope);assert.deepEqual(copy,bytes);assert.notEqual(copy,bytes);
 for(const k of ['empresaId','clientId','scopeId','linkHash','kind'])
  assert.equal(await reader(file.objectId,{...scope,kind:'client',[k]:'other'}),null);
 assert.equal(await reader('../document.pdf',{...scope,kind:'client'}),null);assert.equal(reads,1);
});
test('duplicate or ambiguous binding is rejected before opening; no Production audience',async()=>{
 const file=fixture();
 assert.throws(()=>createPrivatePdfReader([file,file],async()=>bytes),/MANIFEST_INVALID/);
 assert.throws(()=>fixture({kind:'production'}),/MANIFEST_INVALID/);
 assert.throws(()=>createPrivatePdfReader([file,fixture({sha256:'a'.repeat(64)})],async()=>bytes),/MANIFEST_INVALID/);
 let opens=0;
 const {repository}=postgresPortal({query:async()=>({rows:[{objectId:file.objectId},{objectId:file.objectId}]})},
  async()=>{opens++;return bytes;});
 assert.equal(await repository.approvedClientPdf(scope),null);
 assert.equal(await repository.contractPdf(scope,'contract','contract'),null);
 assert.equal(opens,0);
});
test('rejects corrupt, missing and unauthenticated-version contract or receipt',async()=>{
 const contract={version:'signed-v2',documentId:'ctr',documentHash:'e'.repeat(64)};
 const entry=fixture({kind:'contract',...contract});
 const browse=async(scopeChanges,readObject)=>{
  const reader=createPrivatePdfReader([entry],readObject);
  const {repository}=postgresPortal({query:async()=>({rows:[{...contract,contractObject:entry.objectId,receiptObject:entry.objectId,...scopeChanges}]})},reader);
  return repository;
 };
 for (const changes of [{version:'signed-v1'},{documentHash:'a'.repeat(64)},{documentId:'other'}]){
  let opens=0;
  const r=await browse(changes,async()=>{opens++;return bytes;});
  assert.equal(await r.contractPdf(scope,'ctr','contract'),null);
  assert.equal(opens,0);
 }
 for(const object of [null,Buffer.from(bytes.map(v=>v^1)),Buffer.concat([bytes,Buffer.of(0)])]){
  const r=await browse({},async()=>object);assert.equal(await r.contractPdf(scope,'ctr','contract'),null);
 }
 const r=await browse({},async()=>bytes);
 assert.deepEqual(await r.contractPdf(scope,'ctr','contract'),bytes);
 assert.equal(await r.contractPdf(scope,'ctr','receipt'),null);
});

test('Linux storage rejects a widely writable actual directory and a relative root',async()=>{
 await assert.rejects(openPrivatePdfDirectory('/tmp'));
 await assert.rejects(openPrivatePdfDirectory('relative'));
});
