import { describe, expect, it } from "vitest";
import {
  buildContractFinancialSchedule,
  contractFinancialScheduleChanged,
  contractFinancialSchedulePatch,
  shouldReconcileContractFinancialSchedule,
  equalInstallmentsCondition,
  isSameContractScheduleInstallment,
  FORTNIGHT_PAYMENT_CONDITION,
  MONTHLY_PAYMENT_CONDITION,
  UPFRONT_PAYMENT_CONDITION,
  POSTPAID_PAYMENT_CONDITION,
} from "@/services/contratos/contract-financial-schedule";

function contract(overrides = {}) {
  return {
    id: "contract-1",
    codigo_contrato: "CTR-2027-ABC12345",
    nome_contrato: "Serviços cadastrados",
    cliente_id: "client-1",
    data_inicio: "2027-01-20",
    valor_mensal: 2500,
    tipo_valor: "mensal",
    condicoes_pagamento: MONTHLY_PAYMENT_CONDITION,
    dia_vencimento: 10,
    numero_parcelas: 0,
    duracao_minima_meses: 3,
    verba_anuncio: 300,
    ...overrides,
  };
}

describe("buildContractFinancialSchedule", () => {
  it("gera mensalidades pelo contrato e respeita o próximo vencimento", () => {
    const result = buildContractFinancialSchedule({ contract: contract() });
    expect(result.automatic).toBe(true);
    expect(result.installments).toHaveLength(3);
    expect(result.installments.map((item) => item.data_vencimento)).toEqual([
      "2027-03-10", "2027-04-10", "2027-05-10",
    ]);
    expect(result.installments.map((item) => item.total_previsto)).toEqual([2800, 2500, 2500]);
  });

  it("usa o fechamento do ciclo contratual para mensalidade pos-paga", () => {
    const result = buildContractFinancialSchedule({ contract: contract({
      data_inicio: "2026-10-19",
      data_fim: "2027-01-18",
      dia_vencimento: 20,
      duracao_minima_meses: 3,
      verba_anuncio: 0,
    }) });
    expect(result.automatic).toBe(true);
    expect(result.installments.map((item) => item.data_vencimento)).toEqual([
      "2026-11-20", "2026-12-20", "2027-01-20",
    ]);
  });

  it("gera pagamento integral somente para a condição registrada exata", () => {
    const result = buildContractFinancialSchedule({ contract: contract({
      tipo_valor: "total", numero_parcelas: 1, condicoes_pagamento: UPFRONT_PAYMENT_CONDITION,
    }) });
    expect(result.automatic).toBe(true);
    expect(result.installments).toHaveLength(1);
    expect(result.installments[0].valor_mensal).toBe(2500);
  });

  it("gera cobrança única pós-paga no vencimento final registrado, sem inferir data", () => {
    const input = contract({tipo_valor:"total", numero_parcelas:1, condicoes_pagamento:POSTPAID_PAYMENT_CONDITION, data_fim:"2027-02-15",verba_anuncio:0});
    expect(buildContractFinancialSchedule({contract:input}).installments.map(item=>item.data_vencimento)).toEqual(["2027-02-15"]);
    expect(buildContractFinancialSchedule({contract:{...input,data_fim:"2027-02-30"}}).automatic).toBe(false);
    expect(buildContractFinancialSchedule({contract:{...input,data_fim:""}}).automatic).toBe(false);
    expect(contractFinancialScheduleChanged(input,{...input,data_fim:"2027-02-16"})).toBe(true);
  });

  it("divide cada mensalidade em 50% no ato e 50% após 15 dias", () => {
    const result = buildContractFinancialSchedule({ contract: contract({
      valor_mensal: 391,
      condicoes_pagamento: FORTNIGHT_PAYMENT_CONDITION,
      dia_vencimento: 0,
      numero_parcelas: 2,
      duracao_minima_meses: 2,
      verba_anuncio: 0,
    }) });
    expect(result.automatic).toBe(true);
    expect(result.installments).toHaveLength(4);
    expect(result.installments.map((item) => item.data_vencimento)).toEqual([
      "2027-01-20", "2027-02-04", "2027-02-20", "2027-03-07",
    ]);
    expect(result.installments.map((item) => item.valor_mensal)).toEqual([195.5, 195.5, 195.5, 195.5]);
  });

  it("divide o valor total em duas entradas concluídas dentro de 15 dias", () => {
    const result = buildContractFinancialSchedule({ contract: contract({
      tipo_valor: "total",
      valor_mensal: 101,
      condicoes_pagamento: FORTNIGHT_PAYMENT_CONDITION,
      dia_vencimento: 0,
      numero_parcelas: 2,
      verba_anuncio: 0,
    }) });
    expect(result.automatic).toBe(true);
    expect(result.installments.map((item) => item.data_vencimento)).toEqual(["2027-01-20", "2027-02-04"]);
    expect(result.installments.map((item) => item.valor_mensal)).toEqual([50.5, 50.5]);
  });

  it("divide o total em centavos sem perder valor", () => {
    const result = buildContractFinancialSchedule({ contract: contract({
      tipo_valor: "total", valor_mensal: 100, numero_parcelas: 3,
      condicoes_pagamento: equalInstallmentsCondition(3), verba_anuncio: 0,
    }) });
    expect(result.installments.map((item) => item.valor_mensal)).toEqual([33.34, 33.33, 33.33]);
    expect(result.installments.reduce((sum, item) => sum + item.valor_mensal, 0)).toBe(100);
  });

  it("não infere datas de marco para 50/50 nem interpreta texto personalizado", () => {
    const result = buildContractFinancialSchedule({ contract: contract({
      tipo_valor: "total", numero_parcelas: 2,
      condicoes_pagamento: "50% no início e 50% após aprovação do cliente.",
    }) });
    expect(result.automatic).toBe(false);
    expect(result.installments).toEqual([]);
    expect(result.reason).toMatch(/revisão manual/i);
  });

  it("ignora alterações posteriores do Catálogo", () => {
    const current = contract();
    const first = buildContractFinancialSchedule({ contract: current, product: { regra_financeira: "a_vista", preco: 1 } });
    const changed = buildContractFinancialSchedule({ contract: current, product: { regra_financeira: "50_50", preco: 999999 } });
    expect(changed).toEqual(first);
  });

  it("preserva contrato legado incompleto para revisão sem gerar registros", () => {
    const result = buildContractFinancialSchedule({ contract: { id: "legacy-1", nome_contrato: "Legado" } });
    expect(result.automatic).toBe(false);
    expect(result.installments).toEqual([]);
  });

  it("detecta mudança financeira sem reagir a campos operacionais", () => {
    const before = contract({ observacoes: "Antes" });
    expect(contractFinancialScheduleChanged(before, { ...before, observacoes: "Depois" })).toBe(false);
    expect(contractFinancialScheduleChanged(before, { ...before, condicoes_pagamento: UPFRONT_PAYMENT_CONDITION })).toBe(true);
    expect(contractFinancialScheduleChanged(before, { ...before, dia_vencimento: 15 })).toBe(true);
    expect(contractFinancialScheduleChanged(before, { ...before, valor_mensal: 2600 })).toBe(true);
    expect(shouldReconcileContractFinancialSchedule({ ...before, status_contrato: "proposta" }, { ...before, status_contrato: "proposta", valor_mensal: 2600 })).toBe(false);
    expect(shouldReconcileContractFinancialSchedule({ ...before, status_contrato: "ativo" }, { ...before, status_contrato: "ativo", valor_mensal: 2600 })).toBe(true);
    expect(shouldReconcileContractFinancialSchedule({ ...before, status_contrato: "pausado" }, { ...before, status_contrato: "pausado", dia_vencimento: 15 })).toBe(true);
  });

  it("rollback financeiro copia somente campos que definem as cobranças", () => {
    const before = contract({ observacoes: "não deve entrar", status_contrato: "ativo" });
    const patch = contractFinancialSchedulePatch(before);
    expect(patch.valor_mensal).toBe(2500);
    expect(patch.condicoes_pagamento).toBe(MONTHLY_PAYMENT_CONDITION);
    expect(patch.dia_vencimento).toBe(10);
    expect(patch).not.toHaveProperty("observacoes");
    expect(patch).not.toHaveProperty("status_contrato");
  });

});
