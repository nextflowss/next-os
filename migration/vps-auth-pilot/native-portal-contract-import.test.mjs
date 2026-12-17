import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {derivePrivatePdfObjectId,createPrivatePdfReader} from './native-private-portal-pdf.mjs';
import {importPortalContracts} from './native-portal-contract-import.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
function fixture(){
  const pdf=Buffer.from('%PDF-test');
  const base={cliente_id:'l',contrato_id:'ct',document_version:'1',template_version:'next_contract_v1'};
  const document={...base,id:'d',empresa_id:'e',tipo_documento:'individual',
    status_documento:'emitido',document_hash:hash(JSON.stringify(base))};
  const entry={kind:'contract',empresaId:'e',clientId:'l',linkHash:'b'.repeat(64),scopeType:'cycle',
    scopeId:'z',documentId:'d',version:'1',documentHash:document.document_hash,sha256:hash(pdf),byteLength:pdf.length};
  entry.objectId=derivePrivatePdfObjectId(entry);
  const share={id:'s',enabled:true,empresa_id:'e',client_id:'l',cycle_id:'z'};
  const batch={companyId:'e',expectedCount:1,items:[{entry,document,share}]};
  const database='nextos_migration_test';
  const state={calls:[],scope:[{start_day:'2026-01-01',end_day:'2026-12-17',business_day:'2026-12-17'}]};
  const sql={release(){},async query(q,v){
    state.calls.push(q.split(' ')[0]);
    if(q.includes('current_database'))return {rows:[{name:database}]};
    if(q.includes('access_link')){
      assert.deepEqual(v,[entry.linkHash,'e','l','cycle','z','ct']);
      assert.match(q,/NOT l.enabled/);
      return {rows:state.scope};
    }
    if(q.startsWith('INSERT')){
      if(state.row)return {rowCount:0};
      state.row=Object.fromEntries(q.match(/snapshot \(([^)]+)\)/)[1].split(',').map((k,i)=>[k,v[i]]));
      return {rowCount:1};
    }
    if(q.startsWith('SELECT'))return {rows:[state.row]};
    if(q==='COMMIT'&&state.disconnect)throw Error('lost response');
    return {};
  }};
  return {state,args:{database,batch,pool:{connect:async()=>sql},readPrivatePdf:createPrivatePdfReader([entry],async()=>pdf)}};
}
test('check rolls back by default',async()=>{
  const {args,state}=fixture();
  assert.equal((await importPortalContracts(args)).status,'rolled_back');
  assert.equal(state.calls.at(-1),'ROLLBACK');
});
test('exact replay succeeds, conflict never overwrites',async()=>{
  const {args,state}=fixture();args.apply=true;
  assert.equal((await importPortalContracts(args)).inserted,1);
  assert.equal((await importPortalContracts(args)).unchanged,1);
  state.row.version='changed';
  await assert.rejects(importPortalContracts(args),/REJECTED/);
  assert.equal(state.calls.at(-1),'ROLLBACK');
});
for(const [name,change] of Object.entries({
  revoked:a=>{a.batch.items[0].share.revoked_at='2026-01-01';},
  tenant:a=>{a.batch.items[0].share.empresa_id='other';},
  anchor:a=>{a.batch.items[0].share.project_id='p';},
  document:a=>{a.batch.items[0].document.contrato_id='other';},
  corrupt:a=>{a.readPrivatePdf=async()=>Buffer.from('%PDF-xxxx');},
  missing:a=>{a.readPrivatePdf=async()=>null;},
  count:a=>{a.batch.expectedCount=2;},
  database:a=>{a.database='production';}
}))test(name+' blocked before SQL',async()=>{
  const {args,state}=fixture();change(args);
  await assert.rejects(importPortalContracts(args));assert.deepEqual(state.calls,[]);
});
for(const end of ['2026-12-16','2026-02-30','missing'])test('refuse link or contract '+end,async()=>{
  const {args,state}=fixture();
  if(end==='missing')state.scope=[];else state.scope[0].end_day=end;
  await assert.rejects(importPortalContracts({...args,apply:true}));
  assert.equal(state.calls.includes('INSERT'),false);assert.equal(state.calls.at(-1),'ROLLBACK');
});
test('lost commit acknowledgement requires reconciliation',async()=>{
  const {args,state}=fixture();state.disconnect=true;
  await assert.rejects(importPortalContracts({...args,apply:true}),/COMMIT_UNCONFIRMED/);
});
