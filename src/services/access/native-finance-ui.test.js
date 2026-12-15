import {beforeEach,describe,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({invoke:vi.fn(),reconcile:vi.fn(),scope:'test-scope'}));
vi.mock('@/lib/app-params',()=>({appParams:{nativeSession:true}}));
vi.mock('@/services/base44/function-gateway',()=>({invokeNextOSBackendFunction:m.invoke}));
vi.mock('@/services/access/operational-cache',()=>({getOperationalAccessScope:()=>m.scope,reconcileOperationalCache:m.reconcile}));
import {authorizedDataService} from './access.service';
import {registrarBaixaFinanceira,estornarBaixaFinanceira,estornarRegistroFinanceiro} from '@/commands/financeiro/financeiro.commands';
import {makeBatchPlan} from '@/features/os/financeiro/batchSettlement';

const empresaId='qa-company',date='2026-12-14',id='invoice';
const movement={id:'paid-1',baixa_id:'payment-001',financeiro_origem_id:id,baixa_tipo:'parcial',total_previsto:30,data_pagamento:date,metodo_pagamento:'pix'};
const record={id,saldo_aberto:70};
const input={id,empresaId,commandId:movement.baixa_id,data:{valor:30,data_pagamento:date,metodo_pagamento:'pix',observacao:'',comprovante_url:''}};
beforeEach(()=>{vi.resetAllMocks();m.reconcile.mockResolvedValue(undefined);});
describe('original finance actions on native transport',()=>{
 it('commits individual settlement through one authorized call, preserves the original command result and cache',async()=>{
  m.invoke.mockResolvedValue({record,settlement:movement,auditRecorded:true,idempotentReplay:false});
  const result=await registrarBaixaFinanceira(id,{valor:30,dataPagamento:date,metodoPagamento:'pix',baixaId:movement.baixa_id},{empresaId});
  expect(result).toMatchObject({success:true,data:record,meta:{audit_status:'recorded_by_backend',operation_committed:true}});
  expect(m.invoke).toHaveBeenCalledExactlyOnceWith('nextosAuthorizedData',{operation:'settle_financial',...input});
  expect(m.reconcile).toHaveBeenCalledWith('Financeiro',record,undefined,m.scope);
 });
 it('does not confirm a mismatched settlement or use a legacy two-write fallback',async()=>{
  m.invoke.mockResolvedValue({record,settlement:{...movement,total_previsto:1},auditRecorded:true});
  await expect(authorizedDataService.settleFinancial(input)).rejects.toThrow();
  expect(m.reconcile).not.toHaveBeenCalled();expect(m.invoke).toHaveBeenCalledTimes(1);
 });
 it('reverses the selected original movement with a stable command; refuses invented historic movements',async()=>{
  const reverse={id:'reverse-1',baixa_id:'reversal-001',financeiro_origem_id:id,baixa_tipo:'estorno',baixa_estorno_de_id:movement.id,data_pagamento:date};
  m.invoke.mockResolvedValue({record:{id,saldo_aberto:100},settlement:reverse,auditRecorded:true});
  const result=await estornarBaixaFinanceira(id,movement.id,date,{empresaId,nativeCommandId:'reversal-001'});
  expect(result.success).toBe(true);
  expect(m.invoke).toHaveBeenCalledExactlyOnceWith('nextosAuthorizedData',{operation:'reverse_financial',id,empresaId,commandId:'reversal-001',data:{movementId:movement.id,data_estorno:date}});
  await expect(estornarRegistroFinanceiro({id},date)).rejects.toThrow(/histórico/i);
  expect(m.invoke).toHaveBeenCalledTimes(1);
 });
 it('submits a batch as one operation and reconciles each account only from its last confirmed line',async()=>{
  const batch={empresaId,batchId:'batch-001',date,accounts:[{id,natureza:'conta_receber',saldo_aberto:100,data_vencimento:date}],methods:[{method:'dinheiro',amount:30},{method:'pix',amount:70}]};
  const plan=makeBatchPlan(batch.accounts,batch.methods,date,batch.batchId);
  const response={batchId:batch.batchId,auditRecorded:true,idempotentReplay:false,summary:{lines:2,totalCents:10000,receivedCents:10000,remainingCents:0},results:plan.lines.map((line,i)=>({record:{id,saldo_aberto:i?0:70},settlement:{...movement,id:'movement-'+i,baixa_id:line.commandId,metodo_pagamento:line.method,total_previsto:line.cents/100},auditRecorded:true,idempotentReplay:false}))};
  m.invoke.mockResolvedValue(response);
  await expect(authorizedDataService.settleFinancialBatch(batch)).resolves.toEqual(response);
  expect(m.invoke).toHaveBeenCalledExactlyOnceWith('nextosAuthorizedData',{operation:'settle_financial_batch',...batch});
  expect(m.reconcile).toHaveBeenCalledExactlyOnceWith('Financeiro',{id,saldo_aberto:0},undefined,m.scope);
 });
 it('generates missing contract charges from server data only, not browser-supplied amounts',async()=>{
  m.invoke.mockResolvedValue({reconciled:true,auditRecorded:true,commandId:'contract-001',summary:{deleted:0,closedPartial:0,manualRequired:false}});
  await authorizedDataService.reconcileContractFinancialSchedule('contract',[{total_previsto:999}],{commandId:'contract-001',empresaId});
  expect(m.invoke).toHaveBeenCalledExactlyOnceWith('nextosAuthorizedData',{operation:'generate_contract_financial',contractId:'contract',commandId:'contract-001',empresaId});
  await expect(authorizedDataService.reconcileContractFinancialSchedule('contract',[],{manual:true,commandId:'contract-001',empresaId})).rejects.toThrow();
  expect(m.invoke).toHaveBeenCalledTimes(1);
 });
});
