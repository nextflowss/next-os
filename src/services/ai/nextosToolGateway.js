import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

function createCommandId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `central-ia-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function executeNextOSToolCommand(input = {}) {
  const operation = input.operation === "delete" ? "archive" : input.operation;
  const commandId = String(input.commandId || createCommandId());

  const data = input.data && typeof input.data === "object" ? input.data : {};
  if (operation === "settle" && input.entity !== "Financeiro") {
    throw Object.assign(new Error("Baixa financeira só pode ser aplicada a uma conta financeira."), {
      code: "CENTRAL_IA_SETTLEMENT_RESOURCE_INVALID",
    });
  }
  if (operation === "repeat" && input.entity !== "Tarefa") {
    throw Object.assign(new Error("Recorrência só pode ser aplicada a uma tarefa."), {
      code: "CENTRAL_IA_RECURRENCE_RESOURCE_INVALID",
    });
  }

  const payload = operation === "settle"
    ? {
        operation: "settle_financial",
        id: input.id || undefined,
        data: {
          valor: data.valor,
          data_pagamento: data.data_pagamento,
          metodo_pagamento: data.metodo_pagamento,
          comprovante_url: data.comprovante_url || "",
        },
        reason: input.reason || "Baixa solicitada pela Central IA e confirmada pelo usuário.",
        origin: "central_ia",
        commandId,
      }
    : operation === "repeat"
      ? {
          operation: "create_recurring_tasks",
          sourceTaskId: input.id || undefined,
          data,
          reason: input.reason || "Recorrência solicitada pela Central IA e confirmada pelo usuário.",
          origin: "central_ia",
          commandId,
        }
      : {
        operation: "command",
        resource: input.entity,
        action: operation,
        id: input.id || undefined,
        data,
        reason: input.reason || "Ação solicitada pela Central IA.",
        origin: "central_ia",
        commandId,
      };

  const response = await invokeNextOSBackendFunction("nextosAuthorizedData", payload);

  return {
    success: true,
    operation,
    entity: input.entity,
    id: response?.record?.id || input.id,
    data: response?.record,
    settlement: response?.settlement,
    recurrence: response?.summary,
    records: response?.records,
    auditRecorded: response?.auditRecorded === true,
    idempotentReplay: response?.idempotentReplay === true,
    commandId,
  };
}
