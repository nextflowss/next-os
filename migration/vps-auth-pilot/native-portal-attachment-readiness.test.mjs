import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createPrivatePdfReader,derivePrivatePdfObjectId} from './native-private-portal-pdf.mjs';
import {createPortalAttachmentProbe} from './native-portal-attachment-readiness.mjs';

function fixture(versioned=false){
 const bytes=Buffer.from('%PDF-synthetic');
 const scope={linkHash:'b'.repeat(64),empresaId:'company',clientId:'client',scopeType:'cycle',scopeId:'cycle'};
 const entry={...scope,kind:'client',version:'1',byteLength:bytes.length,
  sha256:createHash('sha256').update(bytes).digest('hex')};
 entry.objectId=derivePrivatePdfObjectId(entry);
 const row={...scope,objectId:entry.objectId,restricted:false,version:versioned?'1':null};
 const state={rows:[row],bytes};
 const pool={async query({text}){
  assert.match(text,/eligible_link/);
  assert.match(text,versioned?/revoked_at IS NULL/:/audience='client' AND approved/);
  return {rows:state.rows};
 }};
 const readPrivatePdf=createPrivatePdfReader([entry],async()=>state.bytes);
 return {state,row,probe:createPortalAttachmentProbe({pool,readPrivatePdf,versioned})};
}
for(const mode of [false,true]){
 test('rechecks immutable bytes in mode '+mode,async()=>{
  const {state,probe}=fixture(mode);assert.equal(await probe(),true);
  state.bytes=Buffer.from('%PDF-synthetiX');assert.equal(await probe(),false);
 });
 test('denies missing and duplicate bindings '+mode,async()=>{
  const {row,state,probe}=fixture(mode);
  state.rows=[];assert.equal(await probe(),false);
  state.rows=[row,row];assert.equal(await probe(),false);
 });
 for(const change of [{restricted:true},{empresaId:'other'},{clientId:'other'},{scopeId:'other'},{version:'2'}]){
  test('blocks '+JSON.stringify(change)+' mode '+mode,async()=>{
   const {row,probe}=fixture(mode);Object.assign(row,change);assert.equal(await probe(),false);
  });
 }
}
test('missing store and database failure stay closed',async()=>{
 const pool={query(){throw Error('offline');}};
 assert.equal(await createPortalAttachmentProbe({pool})(),false);
 assert.equal(await createPortalAttachmentProbe({pool,readPrivatePdf:async()=>null})(),false);
});
