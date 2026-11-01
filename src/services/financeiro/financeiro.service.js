import { createBase44ServiceError } from "@/services/core/service-error";
import { authorizedDataService } from "@/services/access/access.service";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";
import { unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";

async function executeFinanceiroWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "Financeiro",
      operation,
    });
  }
}

const FINANCEIRO_WRITABLE_FIELDS = new Set([
  "registro_financeiro", "tipo_movimento", "natureza", "origem_lancamento",
  "projeto_id", "ciclo_mensal_id", "cliente_id", "responsavel_id", "responsavel_nome_snapshot", "contrato_id", "categoria",
  "favorecido", "descricao", "data_pagamento", "data_vencimento",
  "dias_para_vencer", "observacoes", "plano", "renovacao", "tipo_agendamento",
  "recorrencia_grupo_id", "recorrencia_indice", "recorrencia_total",
  "recorrencia_periodicidade", "dre_classificacao", "saude_financeira",
  "status_pagamento", "total_baixado", "saldo_aberto", "ultima_baixa_em",
  "financeiro_origem_id", "baixa_id", "baixa_tipo", "baixa_estorno_de_id",
  "total_previsto", "valor_mensal", "verba_anuncio",
  "link_boleto", "metodo_pagamento", "comprovante_url", "chave_idempotencia",
  "cancelamento_origem", "cancelamento_operacao_id", "cancelamento_reversivel",
  "status_antes_cancelamento", "cancelado_em", "restaurado_em",
]);

function writableFinancialPayload(payload = {}) {
  return Object.fromEntries(
    Object.entries(payload).filter(([field, value]) => FINANCEIRO_WRITABLE_FIELDS.has(field) && value !== undefined),
  );
}

export const financeiroService = {
  getById(id) { return executeFinanceiroWrite("get", () => authorizedDataService.getRecord("Financeiro", id)); },
  resolveProofUrl(id) {
    return executeFinanceiroWrite("proof", async () => {
      const result = unwrapBase44FunctionResponse(await invokeNextOSBackendFunction("getFinanceProof", { financeId: id }));
      return String(result?.url || "");
    });
  },
  listByOrigin(id) { return executeFinanceiroWrite("list", () => authorizedDataService.listFinancialSettlements(id)); },
  create(payload) {
    return executeFinanceiroWrite("create", () => authorizedDataService.command("Financeiro", "create", { data: payload }));
  },

  update(id, payload) {
    const data = writableFinancialPayload(payload);
    return executeFinanceiroWrite("update", () => authorizedDataService.command("Financeiro", "update", { id, data }));
  },

  archive(id, motivo = "") {
    return executeFinanceiroWrite("archive", () => authorizedDataService.command("Financeiro", "archive", { id, reason: motivo }));
  },

  restore(id) {
    return executeFinanceiroWrite("restore", () => authorizedDataService.command("Financeiro", "restore", { id }));
  },

  hardDelete(id) {
    return executeFinanceiroWrite("delete", () => authorizedDataService.command("Financeiro", "delete", { id }));
  },
};
