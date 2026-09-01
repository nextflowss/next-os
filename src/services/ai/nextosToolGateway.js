import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

function createCommandId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `central-ia-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function executeNextOSToolCommand(input = {}) {
  const operation = input.operation === "delete" ? "archive" : input.operation;
  const commandId = String(input.commandId || createCommandId());

  const response = await invokeNextOSBackendFunction("nextosAuthorizedData", {
    operation: "command",
    resource: input.entity,
    action: operation,
    id: input.id || undefined,
    data: input.data && typeof input.data === "object" ? input.data : {},
    reason: input.reason || "Ação solicitada pela Central IA.",
    origin: "central_ia",
    commandId,
  });

  return {
    success: true,
    operation,
    entity: input.entity,
    id: response?.record?.id || input.id,
    data: response?.record,
    auditRecorded: response?.auditRecorded === true,
    idempotentReplay: response?.idempotentReplay === true,
    commandId,
  };
}
