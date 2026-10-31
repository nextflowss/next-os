import { describe, expect, it, vi } from "vitest";
import { presentConfirmedReceipt } from "./receiptFlow";
import { paymentReceiptData } from "./paymentReceipt";

const confirmed = { id: "cash-1", baixa_id: "operation-1", baixa_tipo: "parcial", total_previsto: 250 };

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

describe("recibo apos baixa financeira confirmada", () => {
  it("carrega a identidade visual da empresa para o recibo", () => {
    const data = paymentReceiptData({
      account: { registro_financeiro: "Mensalidade", total_previsto: 100 },
      entry: { id: "baixa-1", total_previsto: 100, data_pagamento: "2026-10-31" },
      company: { nome_fantasia: "Agência Cliente", logo_url: "https://cdn.test/agencia.png", cpf_cnpj: "00.000.000/0001-00" },
    });
    expect(data.companyName).toBe("Agência Cliente");
    expect(data.companyLogoUrl).toBe("https://cdn.test/agencia.png");
    expect(data.companyDocument).toContain("00.000.000/0001-00");
  });
  it("mostra o recibo sem aguardar a atualizacao lenta da listagem", async () => {
    const refresh = deferred();
    const loadHistory = vi.fn().mockResolvedValue([confirmed]);
    const previewReceipt = vi.fn().mockResolvedValue(true);
    const refreshFinancials = vi.fn(() => refresh.promise);

    const result = await presentConfirmedReceipt({
      baixaId: "operation-1", loadHistory, previewReceipt, refreshFinancials,
    });

    expect(result).toEqual({ entry: confirmed, opened: true });
    expect(loadHistory).toHaveBeenCalledOnce();
    expect(previewReceipt).toHaveBeenCalledWith(confirmed);
    await Promise.resolve();
    expect(refreshFinancials).toHaveBeenCalledOnce();
    refresh.resolve();
    await refresh.promise;
  });

  it("nao emite recibo de outra baixa nem de movimento estornado", async () => {
    const previewReceipt = vi.fn();
    const refreshFinancials = vi.fn().mockResolvedValue(undefined);
    const result = await presentConfirmedReceipt({
      baixaId: "operation-1",
      loadHistory: () => Promise.resolve([
        { ...confirmed, baixa_id: "operation-2" },
        { ...confirmed, baixa_tipo: "estorno" },
      ]),
      previewReceipt,
      refreshFinancials,
    });
    expect(result).toEqual({ entry: null, opened: false });
    expect(previewReceipt).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(refreshFinancials).toHaveBeenCalledOnce();
  });

  it("trata falha da atualizacao sem invalidar recibo ja exibido", async () => {
    const refresh = deferred();
    const onRefreshError = vi.fn();
    const result = await presentConfirmedReceipt({
      baixaId: "operation-1",
      loadHistory: () => Promise.resolve([confirmed]),
      previewReceipt: () => Promise.resolve(true),
      refreshFinancials: () => refresh.promise,
      onRefreshError,
    });
    expect(result.opened).toBe(true);
    refresh.reject(new Error("falha na consulta da conta"));
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(onRefreshError).toHaveBeenCalledOnce();
  });

  it("continua atualizando o financeiro quando a previsualizacao falha", async () => {
    const refreshFinancials = vi.fn().mockResolvedValue(undefined);
    const result = await presentConfirmedReceipt({
      baixaId: "operation-1",
      loadHistory: () => Promise.resolve([confirmed]),
      previewReceipt: () => Promise.resolve(false),
      refreshFinancials,
    });
    expect(result).toEqual({ entry: confirmed, opened: false });
    await Promise.resolve();
    expect(refreshFinancials).toHaveBeenCalledOnce();
  });

  it("nao dispensa a confirmacao do historico antes de mostrar o recibo", async () => {
    const history = deferred();
    const previewReceipt = vi.fn().mockResolvedValue(true);
    const request = presentConfirmedReceipt({
      baixaId: "operation-1",
      loadHistory: () => history.promise,
      previewReceipt,
      refreshFinancials: () => Promise.resolve(),
    });
    expect(previewReceipt).not.toHaveBeenCalled();
    history.resolve([confirmed]);
    await request;
    expect(previewReceipt).toHaveBeenCalledOnce();
  });
});
