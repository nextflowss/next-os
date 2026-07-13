import { commandFailure, commandSuccess } from "@/services/core/command-result";
import { financeiroService } from "@/services/financeiro/financeiro.service";

async function executeFinanceiroCommand(context, execute) {
  try {
    return commandSuccess(await execute());
  } catch (error) {
    return commandFailure(error, context);
  }
}

export function criarRegistroFinanceiro(payload) {
  return executeFinanceiroCommand(
    { command: "CriarRegistroFinanceiro", entity: "Financeiro", operation: "create" },
    () => financeiroService.create(payload),
  );
}

export function atualizarRegistroFinanceiro(id, payload) {
  return executeFinanceiroCommand(
    { command: "AtualizarRegistroFinanceiro", entity: "Financeiro", operation: "update" },
    () => financeiroService.update(id, payload),
  );
}

export function excluirRegistroFinanceiro(id) {
  return executeFinanceiroCommand(
    { command: "ExcluirRegistroFinanceiro", entity: "Financeiro", operation: "delete" },
    () => financeiroService.delete(id),
  );
}

export function marcarRegistroFinanceiroComoPago(id, dataPagamento) {
  return executeFinanceiroCommand(
    { command: "MarcarRegistroFinanceiroComoPago", entity: "Financeiro", operation: "update" },
    () => financeiroService.update(id, {
      status_pagamento: "pago",
      saude_financeira: "em_dia",
      data_pagamento: dataPagamento,
      dias_para_vencer: 0,
    }),
  );
}
