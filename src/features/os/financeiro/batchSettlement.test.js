import { describe, expect, it, vi } from "vitest";
import { makeBatchPlan, runBatchPlan, receiptGroups, confirmAtomicBatch, atomicBatchInput } from "./batchSettlement";
const accounts = [
  { id: "a", cliente_id: "c", natureza: "conta_receber", status_pagamento: "pendente", saldo_aberto: 155, data_vencimento: "2026-12-01" },
  { id: "b", cliente_id: "c", natureza: "conta_receber", status_pagamento: "pendente", saldo_aberto: 645, data_vencimento: "2026-12-02" },
];
const methods = [{ method: "dinheiro", amount: 300 }, { method: "pix", amount: 500 }];
const plan = () => makeBatchPlan(accounts, methods, "2026-12-11", "batch-test-001");
const confirm = line => ({ record: { id: line.account.id }, settlement: { id: line.commandId, baixa_id: line.commandId, baixa_tipo: "parcial", financeiro_origem_id: line.account.id, metodo_pagamento: line.method, data_pagamento: line.date, total_previsto: line.cents / 100 } });

describe("baixa em lote", () => {
  it("distribui 300 em dinheiro (155+145) e 500 em PIX sem arredondar a mais", () => {
    const p = plan();
    expect(p.lines.map(l => [l.account.id, l.method, l.cents])).toEqual([["a","dinheiro",15500],["b","dinheiro",14500],["b","pix",50000]]);
    expect(p.remaining).toBe(0);
    expect(new Set(p.lines.map(l => l.commandId)).size).toBe(3);
  });
  it("rejeita excesso, centavos inválidos, método duplicado e contas fechadas", () => {
    expect(() => makeBatchPlan(accounts, [{method:"pix",amount:800.01}], "2026-12-11", "batch-test-001")).toThrow();
    expect(() => makeBatchPlan(accounts, [{method:"pix",amount:"1.001"}], "2026-12-11", "batch-test-001")).toThrow();
    expect(() => makeBatchPlan(accounts, [{method:"pix",amount:1},{method:"pix",amount:2}], "2026-12-11", "batch-test-001")).toThrow();
    expect(() => makeBatchPlan([{...accounts[0],status_pagamento:"pago"}], methods, "2026-12-11", "batch-test-001")).toThrow();
  });
  it("permite parcial e distribui somente o que foi recebido", () => {
    const p = makeBatchPlan(accounts, [{method:"pix",amount:100}], "2026-12-11", "batch-test-001");
    expect(p.lines[0].cents).toBe(10000); expect(p.remaining).toBe(70000);
  });
  it("interrompe na falha e retoma com o mesmo identificador sem repetir os confirmados", async () => {
    const p = plan();
    const settle = vi.fn(async l => confirm(l));
    settle.mockResolvedValueOnce(confirm(p.lines[0])).mockRejectedValueOnce(new Error("503"));
    const first = await runBatchPlan(p, [], settle);
    expect(first.done).toHaveLength(1); expect(first.error).toBeTruthy();
    expect(settle).toHaveBeenCalledTimes(2);
    expect(receiptGroups(p, first.done)).toEqual([]);
    const next = await runBatchPlan(p, first.done, settle);
    expect(next.done).toHaveLength(3); expect(next.error).toBe("");
    expect(settle.mock.calls.map(([l]) => l.commandId)).toEqual([p.lines[0].commandId,p.lines[1].commandId,p.lines[1].commandId,p.lines[2].commandId]);
    expect(receiptGroups(p, next.done).map(g => [g.method,g.cents,g.items.length])).toEqual([["dinheiro",30000,2],["pix",50000,1]]);
  });
  it("não mistura recibos de clientes e interrompe ao trocar de escopo", async () => {
    const p = makeBatchPlan([accounts[0],{...accounts[1],cliente_id:"other"}],methods,"2026-12-11","batch-test-001");
    const settle = vi.fn(async l => confirm(l));
    const result = await runBatchPlan(p, [], settle);
    expect(receiptGroups(p,result.done)).toHaveLength(3);
    const stopped = await runBatchPlan(p, [], settle, () => false);
    expect(stopped.done).toHaveLength(0); expect(stopped.error).toBeTruthy();
  });
  it("não emite confirmação se o servidor devolve outro valor ou identificador", async () => {
    const result = await runBatchPlan(plan(), [], async l => ({...confirm(l), settlement:{...confirm(l).settlement,total_previsto:1}}));
    expect(result.done).toHaveLength(0); expect(result.error).toBeTruthy();
  });
});

describe("baixa atômica nativa", () => {
  const response = (p, replay = false) => ({
    batchId:p.batchId, auditRecorded:true,idempotentReplay:replay,
    summary:{lines:p.lines.length,totalCents:p.total,receivedCents:p.received,remainingCents:p.remaining},
    results:p.lines.map(l=>({...confirm(l),auditRecorded:true,idempotentReplay:replay})),
  });
  it("envia somente a seleção congelada, valores e formas de pagamento", () => {
    const input=atomicBatchInput({accounts,methods,date:"2026-12-11",batchId:"batch-test-001",empresaId:"tenant-test"});
    expect(input.accounts).toEqual(accounts.map(({id,natureza,saldo_aberto,data_vencimento})=>({id,natureza,saldo_aberto,data_vencimento})));
    expect(input.methods).toEqual(methods);
    expect(input.empresaId).toBe("tenant-test");
  });
  it("confirma o lote inteiro e aceita replay com os mesmos movimentos", () => {
    const p=plan();
    const done=confirmAtomicBatch(p,response(p));
    expect(done).toHaveLength(3);
    expect(confirmAtomicBatch(p,response(p,true))).toEqual(done);
    expect(receiptGroups(p,done)).toHaveLength(2);
  });
  it("rejeita recibos incompletos, divergentes ou duplicados sem confirmar parte do lote", () => {
    const p=plan(),r=response(p);
    expect(()=>confirmAtomicBatch(p,{...r,results:r.results.slice(0,2)})).toThrow();
    expect(()=>confirmAtomicBatch(p,{...r,auditRecorded:false})).toThrow();
    expect(()=>confirmAtomicBatch(p,{...r,summary:{...r.summary,receivedCents:1}})).toThrow();
    expect(()=>confirmAtomicBatch(p,{...r,results:r.results.map((x,i)=>i===1?{...x,settlement:{...x.settlement,id:r.results[0].settlement.id}}:x)})).toThrow();
    expect(()=>confirmAtomicBatch(p,{...r,results:r.results.map((x,i)=>i===1?{...x,settlement:{...x.settlement,total_previsto:1}}:x)})).toThrow();
  });
});
