import { describe, expect, it } from "vitest";
import { financialSettlementState, sanitizeFinancialModalUpdate } from "@/commands/financeiro/financeiro.commands";

function account(overrides = {}) {
  return {
    id: "finance-1",
    registro_financeiro: "Mensalidade",
    total_previsto: 1000,
    data_vencimento: "2026-10-10",
    categoria: "Mensalidade",
    dre_classificacao: "automatico",
    cliente_id: "client-1",
    favorecido: "",
    contrato_id: "contract-1",
    projeto_id: "",
    origem_lancamento: "manual",
    status_pagamento: "pendente",
    observacoes: "",
    ...overrides,
  };
}

describe("sanitizeFinancialModalUpdate", () => {
  it("impede alteração manual de status e origem mesmo em conta manual aberta", () => {
    expect(() => sanitizeFinancialModalUpdate(account(), {
      status_pagamento: "pago",
    })).toThrow(/campos protegidos/i);

    expect(() => sanitizeFinancialModalUpdate(account(), {
      origem_lancamento: "contrato",
    })).toThrow(/campos protegidos/i);
  });

  it("permite editar dados de uma conta manual aberta", () => {
    const result = sanitizeFinancialModalUpdate(account(), {
      registro_financeiro: "Mensalidade ajustada",
      total_previsto: 1200,
      data_vencimento: "2026-10-15",
      cliente_id: "client-2",
      categoria: "Mensalidade",
      observacoes: "Ajuste administrativo",
    });

    expect(result).toEqual({
      registro_financeiro: "Mensalidade ajustada",
      total_previsto: 1200,
      data_vencimento: "2026-10-15",
      cliente_id: "client-2",
      categoria: "Mensalidade",
      observacoes: "Ajuste administrativo",
    });
  });

  it("protege valor, descrição e vínculos de conta gerada pelo sistema", () => {
    const generated = account({ origem_lancamento: "contrato" });

    expect(() => sanitizeFinancialModalUpdate(generated, {
      total_previsto: 900,
    })).toThrow(/campos protegidos/i);

    expect(() => sanitizeFinancialModalUpdate(generated, {
      cliente_id: "client-2",
    })).toThrow(/campos protegidos/i);

    expect(sanitizeFinancialModalUpdate(generated, {
      data_vencimento: "2026-11-10",
      categoria: "Mensalidade",
      dre_classificacao: "receita_bruta",
      observacoes: "Vencimento reagendado",
    })).toEqual({
      data_vencimento: "2026-11-10",
      categoria: "Mensalidade",
      dre_classificacao: "receita_bruta",
      observacoes: "Vencimento reagendado",
    });
  });

  it("protege valor e vínculos depois da primeira baixa parcial", () => {
    const partial = account({ status_pagamento: "parcial", total_baixado: 300, saldo_aberto: 700 });

    expect(() => sanitizeFinancialModalUpdate(partial, {
      total_previsto: 900,
    })).toThrow(/campos protegidos/i);

    expect(sanitizeFinancialModalUpdate(partial, {
      data_vencimento: "2026-11-10",
      categoria: "Mensalidade",
      observacoes: "Novo vencimento do saldo",
    })).toEqual({
      data_vencimento: "2026-11-10",
      categoria: "Mensalidade",
      observacoes: "Novo vencimento do saldo",
    });
  });

  it("em conta paga ou cancelada só permite classificação e observações", () => {
    const paid = account({ status_pagamento: "pago" });

    expect(() => sanitizeFinancialModalUpdate(paid, {
      data_vencimento: "2026-11-10",
    })).toThrow(/campos protegidos/i);

    expect(sanitizeFinancialModalUpdate(paid, {
      categoria: "Mensalidade",
      dre_classificacao: "receita_bruta",
      observacoes: "Conferido",
    })).toEqual({
      categoria: "Mensalidade",
      dre_classificacao: "receita_bruta",
      observacoes: "Conferido",
    });
  });
});

describe("financialSettlementState", () => {
  it("mantém a conta parcialmente baixada com saldo restante", () => {
    const state = financialSettlementState(account(), 300, "2026-10-05");
    expect(state.settled).toBe(300);
    expect(state.balance).toBe(700);
    expect(state.status).toBe("parcial");
    expect(state.health).toBe("atencao");
  });

  it("mantém status parcial mesmo quando o saldo restante está vencido", () => {
    const state = financialSettlementState(account(), 300, "2026-10-20");
    expect(state.status).toBe("parcial");
    expect(state.balance).toBe(700);
    expect(state.health).toBe("atrasado");
    expect(state.days).toBeLessThan(0);
  });

  it("quita a conta somente quando o valor baixado alcança o total", () => {
    const state = financialSettlementState(account(), 1000, "2026-10-05");
    expect(state.status).toBe("pago");
    expect(state.settled).toBe(1000);
    expect(state.balance).toBe(0);
    expect(state.days).toBe(0);
  });
});
