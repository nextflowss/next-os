import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyNativeContractSnapshotIntegrity} from './native-legacy-contract-integrity.mjs';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const base={cliente_id:'cliente-ficticio',contratada_snapshot:{nome:'Agência Fictícia'},contrato_id:'ct',document_version:'1',template_version:'next_contract_v1'};
const old={...base,tipo_documento:'individual',contratos_ids:[],consolidacao_chave:null,contratos_snapshot:[],document_hash:hash(base)};
test('historical individual accepts only neutral later fields without reissuing the hash',()=>{
 assert.equal(verifyNativeContractSnapshotIntegrity(old),'canonical_legacy_individual');
 for(const change of [{tipo_documento:'consolidado'},{contratos_ids:['ct']},{contratos_snapshot:[{}]},{consolidacao_chave:'new'},{cliente_id:'different'},{document_version:'2'}])
  assert.equal(verifyNativeContractSnapshotIntegrity({...old,...change}),'unverified');
});
test('current consolidated needs all hashed fields, and template versions are allowlisted',()=>{
 const current={cliente_id:'cliente-ficticio',consolidacao_chave:'k',contratada_snapshot:{nome:'Agência Fictícia'},
  contrato_id:'ct',contratos_ids:['ct'],contratos_snapshot:[],document_version:'1',template_version:'next_contract_v1',tipo_documento:'consolidado'};
 const withHash={...current,document_hash:hash(current)};
 assert.equal(verifyNativeContractSnapshotIntegrity(withHash),'canonical_current');
 assert.equal(verifyNativeContractSnapshotIntegrity({...withHash,contratos_ids:[]}),'unverified');
 assert.equal(verifyNativeContractSnapshotIntegrity({...withHash,template_version:'other'}),'unverified');
 assert.equal(verifyNativeContractSnapshotIntegrity({...withHash,document_hash:'short'}),'unverified');
});
