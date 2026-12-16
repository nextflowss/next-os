import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createPilotPortal} from './portal.mjs';
import {postgresPortal,statements} from './portal-postgres.mjs';
import {createPrivatePdfReader,derivePrivatePdfObjectId} from './native-private-portal-pdf.mjs';
const link='fixture-link',cookie='a'.repeat(43);
const scope={empresaId:'co',clientId:'customer',scopeType:'cycle',scopeId:'cycle',pinUpdatedAt:'pin-v1',linkHash:createHash('sha256').update(link).digest('hex')};
const fixtures=['v1','v2'].map((version,i)=>{
 const bytes=Buffer.from('%PDF-1.7\nfixture '+version);
 const {pinUpdatedAt,...bound}=scope;
 const entry={...bound,kind:'client',version,sha256:createHash('sha256').update(bytes).digest('hex'),byteLength:bytes.length};
 const objectId=derivePrivatePdfObjectId(entry);
 return {bytes,entry:{...entry,objectId},row:{versionId:'40000000-0000-4000-8000-00000000000'+i,sourceVersion:version,objectId,approvedAt:'2026-12-16T00:00:00.000Z'}};
});
function setup({rows=fixtures.map(f=>f.row),active=true,approvedVersions=true}={}){
 let reads=0;
 const reader=createPrivatePdfReader(fixtures.map(f=>f.entry),async id=>{reads++;return fixtures.find(f=>f.entry.objectId===id)?.bytes;});
 const adapter=postgresPortal({query:async(sql,params)=>{
  if(sql===statements.sessionScope)return {rows:active&&params[1]===scope.linkHash?[scope]:[]};
  if(sql===statements.file){assert.equal(approvedVersions,false);return {rows:[]};}
  assert.equal(sql,statements.versions);
  assert.deepEqual(params.slice(0,6),[scope.linkHash,'co','customer','cycle','cycle','pin-v1']);
  return {rows:params[6]===null?rows:rows.filter(row=>row.versionId===params[6])};
 }},reader,{approvedVersions});
 return {portal:createPilotPortal({...adapter,crypto:{},secret:'fixture'}),getReads:()=>reads};
}
test('multiple versions return specifically selected verified bytes, not implicit latest',async()=>{
 const {portal,getReads}=setup();
 const state=await portal.readAccess(cookie,link,'cycle');
 assert.deepEqual(state.clientPdfVersions,fixtures.map(f=>({id:f.row.versionId,approvedAt:f.row.approvedAt})));
 assert.equal(await portal.clientPdf(cookie,link,'cycle'),null);
 for(const f of fixtures)assert.deepEqual(await portal.clientPdf(cookie,link,'cycle',f.row.versionId),f.bytes);
 assert.equal(getReads(),2);
});
test('wrong link/scope, no session, removed or ambiguous selection never open storage',async()=>{
 const id=fixtures[0].row.versionId;
 for(const [params,args] of [
  [{},[cookie,'other-link','cycle',id]],[{},[cookie,link,'other-cycle',id]],[{},[null,link,'cycle',id]],
  [{active:false},[cookie,link,'cycle',id]],[{rows:[fixtures[1].row]},[cookie,link,'cycle',id]],
  [{rows:[fixtures[0].row,fixtures[0].row]},[cookie,link,'cycle',id]],
  [{rows:[{...fixtures[0].row,sourceVersion:'v2'}]},[cookie,link,'cycle',id]],
 ]){
  const {portal,getReads}=setup(params);assert.equal(await portal.clientPdf(...args),null);assert.equal(getReads(),0);
 }
});
test('flag off preserves original access payload and does not accept explicit selectors',async()=>{
 const {portal}=setup({approvedVersions:false});
 assert.deepEqual(await portal.readAccess(cookie,link,'cycle'),{authenticated:true,clientPdfAvailable:false});
 assert.equal(await portal.clientPdf(cookie,link,'cycle',fixtures[0].row.versionId),null);
});
