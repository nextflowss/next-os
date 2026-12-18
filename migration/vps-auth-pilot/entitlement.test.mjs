import {test} from 'node:test';
import assert from 'node:assert/strict';
import {derivePortalEntitlement} from './entitlement.mjs';
const context={companyId:'company',clientId:'recipient'};
const owner={empresa_id:'company',cliente_id:'recipient'};
const project={...owner,id:'scope',contrato_id:'contract',data_inicio:'2026-12-01',prazo:'2026-12-03'};
const contract={...owner,id:'contract',data_inicio:'2026-12-01',data_fim:'2026-12-03',status_contrato:'encerrado',tipo_valor:'total'};
const ask=(date,changes={})=>derivePortalEntitlement({...context,type:'project',item:project,contract,now:new Date(date),...changes});
test('project preserves 30 calendar days and closes at local midnight',async()=>{
  assert.deepEqual(await ask('2027-01-01T02:59:59Z'),{startsOn:'2026-12-01',endsOn:'2026-12-31',contractState:'encerrado'});
  assert.equal(await ask('2027-01-01T03:00:00Z'),null);
  assert.equal(await ask('2026-12-01T02:59:59Z'),null);
});
test('long project or contract deadline extends the project window',async()=>{
  const date='2027-03-01T15:00:00Z';
  assert.equal((await ask(date,{item:{...project,prazo:'2027-03-01'}}))?.endsOn,'2027-03-01');
  assert.equal((await ask(date,{contract:{...contract,data_fim:'2027-03-01'}}))?.endsOn,'2027-03-01');
});
test('revoked or mismatched project fails closed; recurring cycle must be active',async()=>{
  const date='2026-12-15T15:00:00Z';
  assert.equal(await ask(date,{contract:{...contract,rescisao_aplicada:true}}),null);
  assert.equal(await ask(date,{contract:{...contract,cliente_id:'other'}}),null);
  assert.equal(await ask(date,{contract:{...contract,id:'other'}}),null);
  assert.equal(await ask(date,{contract:{...contract,tipo_valor:'mensal'}}),null);
  assert.equal(await ask(date,{type:'cycle',contract:{...contract,tipo_valor:'mensal'}}),null);
  assert.deepEqual(await ask(date,{type:'cycle',contract:{...contract,tipo_valor:'mensal',status_contrato:'ativo'}}),
    {startsOn:'2026-12-01',endsOn:null,contractState:'ativo'});
});
