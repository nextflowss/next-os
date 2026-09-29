import { describe, expect, it } from "vitest";
import {
  buildContractFinancialSchedule,
  FORTNIGHT_PAYMENT_CONDITION,
  isSameContractScheduleInstallment,
} from "@/services/contratos/contract-financial-schedule";

function scheduleInstallment() {
  return buildContractFinancialSchedule({
    contract: {
      id: "contract-1",
      codigo_contrato: "CTR-TEST",
      nome_contrato: "Contrato teste",
      cliente_id: "client-1",
      data_inicio: "2027-01-01",
      valor_mensal: 390,
      tipo_valor: "mensal",
      condicoes_pagamento: FORTNIGHT_PAYMENT_CONDITION,
      dia_vencimento: 0,
      numero_parcelas: 2,
      duracao_minima_meses: 6,
      verba_anuncio: 0,
    },
  }).installments[0];
}

describe("isSameContractScheduleInstallment", () => {
  it("reconhece o mesmo vencimento mesmo quando o rótulo de duração mudou", () => {
    const installment = scheduleInstallment();
    expect(isSameContractScheduleInstallment({
      contrato_id: "contract-1",
      natureza: "conta_receber",
      origem_lancamento: "contrato",
      registro_financeiro: "CTR-TEST | mensalidade 01/03 • recebimento 01/02",
      chave_idempotencia: "contrato:contract-1:mensalidade 01/03 • recebimento 01/02",
      data_vencimento: installment.data_vencimento,
      status_pagamento: "pago",
    }, installment)).toBe(true);
  });

  it("considera cobrança cancelada como slot existente", () => {
    const installment = scheduleInstallment();
    expect(isSameContractScheduleInstallment({
      ...installment,
      status_pagamento: "cancelado",
    }, installment)).toBe(true);
  });

  it("não confunde vencimentos diferentes do mesmo contrato", () => {
    const installment = scheduleInstallment();
    expect(isSameContractScheduleInstallment({
      ...installment,
      chave_idempotencia: "outra-chave",
      registro_financeiro: "outro-registro",
      data_vencimento: "2027-02-01",
    }, installment)).toBe(false);
  });

  it("não usa lançamento arquivado ou de outro contrato", () => {
    const installment = scheduleInstallment();
    expect(isSameContractScheduleInstallment({ ...installment, arquivado: true }, installment)).toBe(false);
    expect(isSameContractScheduleInstallment({ ...installment, contrato_id: "contract-2" }, installment)).toBe(false);
  });
});
