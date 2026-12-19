import assert from 'node:assert/strict';
import {test} from 'node:test';
import {nativeFinanceReleaseIntentDigest,nativeFinanceReleaseProfileDigest,requireNominalFinanceRelease,validFinanceReleaseNomination} from './native-finance-release.mjs';

const profile={id:'qa-access',empresa_id:'qa-company',user_id:'qa-accountant',papel:'financeiro',modulos_habilitados:['financeiro'],status:'ativo',arquivado:false};
const scope={company:{id:profile.empresa_id},user:{id:profile.user_id},profile};
const date='2026-12-18',startsAt=date+'T12:00:00.000Z',expiresAt=date+'T12:15:00.000Z',now=Date.parse(date+'T12:03:00.000Z');
const settlement={operation:'settle_financial',empresaId:profile.empresa_id,id:'qa-invoice',commandId:'qa-payment-01',data:{valor:25,data_pagamento:date,metodo_pagamento:'pix'}};
const reversal={operation:'reverse_financial',empresaId:profile.empresa_id,id:'qa-invoice',commandId:'qa-reversal-01',data:{movementId:'qa-movement',data_estorno:date}};
const batch={operation:'settle_financial_batch',empresaId:profile.empresa_id,batchId:'qa-batch-01',date,
 accounts:[{id:'qa-invoice',natureza:'conta_receber',saldo_aberto:25,data_vencimento:date},{id:'qa-invoice-2',natureza:'conta_receber',saldo_aberto:75,data_vencimento:date}],
 methods:[{method:'pix',amount:15},{method:'dinheiro',amount:85}]};
const nominate=body=>({companyId:profile.empresa_id,identityId:profile.user_id,profileId:profile.id,profileDigest:nativeFinanceReleaseProfileDigest(profile),
 intentDigest:nativeFinanceReleaseIntentDigest(body),operation:body.operation,startsAt,expiresAt});
const allow=(body,extra={})=>requireNominalFinanceRelease({scope,body,nomination:nominate(body),now,...extra});
const denies=(plan,other,code='NATIVE_FINANCE_RELEASE_INTENT_MISMATCH')=>assert.throws(()=>allow(other,{nomination:nominate(plan)}),{status:403,code});
test('finance nomination is deny by default, time-bounded, exclusive to an exact command',()=>{
 assert.equal(allow(settlement),true);
 for(const extra of [{nomination:undefined},{now:Date.parse(expiresAt)},{now:Date.parse(startsAt)-1}])
  assert.throws(()=>allow(settlement,extra),{status:503,code:'NATIVE_FINANCE_RELEASE_UNAVAILABLE'});
 assert.equal(validFinanceReleaseNomination({...nominate(settlement),expiresAt:date+'T12:30:00.001Z'}),false);
 assert.equal(validFinanceReleaseNomination({...nominate(settlement),companyId:'*'}),false);
 assert.equal(validFinanceReleaseNomination({...nominate(settlement),wildcard:true}),false);
 denies(settlement,{...settlement,commandId:'qa-payment-02'});
 for(const data of [{valor:25.01},{data_pagamento:'2026-12-19'},{metodo_pagamento:'dinheiro'},{comprovante_url:'https://qa.invalid/other'}])
  denies(settlement,{...settlement,data:{...settlement.data,...data}});
});
test('only nominated company, actor and unchanged active profile may use the grant',()=>{
 const nomination=nominate(settlement);
 denies(settlement,{...settlement,empresaId:'qa-foreign'},'NATIVE_FINANCE_RELEASE_SCOPE');
 for(const foreign of [{...scope,company:{id:'qa-foreign'}},{...scope,user:{id:'qa-other-actor'}},{...scope,profile:{...profile,id:'qa-other-profile'}},
  {...scope,profile:{...profile,arquivado:true}},{...scope,profile:{...profile,status:'revogado'}}])
  assert.throws(()=>allow(settlement,{nomination,scope:foreign}),{status:403,code:'NATIVE_FINANCE_RELEASE_SCOPE'});
 assert.throws(()=>allow(settlement,{scope:{...scope,profile:{...profile,papel:'admin'}}}),{status:403,code:'NATIVE_FINANCE_RELEASE_PROFILE_CHANGED'});
 assert.equal(nativeFinanceReleaseProfileDigest(Object.fromEntries(Object.entries(profile).reverse())),nomination.profileDigest);
});
test('single, reversal and batch permissions are distinct; reversal binds original movement',()=>{
 for(const body of [settlement,reversal,batch])assert.equal(allow(body),true);
 denies(settlement,reversal,'NATIVE_FINANCE_RELEASE_SCOPE');
 denies(settlement,batch,'NATIVE_FINANCE_RELEASE_SCOPE');
 denies(batch,settlement,'NATIVE_FINANCE_RELEASE_SCOPE');
 denies(reversal,{...reversal,data:{...reversal.data,movementId:'qa-second-movement'}});
});
test('batch nomination binds every account, exact amounts, due dates and method order',()=>{
 assert.equal(allow({...batch,accounts:[...batch.accounts].reverse()},{nomination:nominate(batch)}),true);
 denies(batch,{...batch,accounts:[batch.accounts[0],{...batch.accounts[1],id:'qa-other-invoice'}]});
 denies(batch,{...batch,accounts:[{...batch.accounts[0],saldo_aberto:30},batch.accounts[1]]});
 denies(batch,{...batch,accounts:[{...batch.accounts[0],data_vencimento:'2026-12-19'},batch.accounts[1]]});
 denies(batch,{...batch,methods:[...batch.methods].reverse()});
 denies(batch,{...batch,batchId:'qa-batch-02'});
});
