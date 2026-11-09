import { commandFailure, commandSuccess } from "@/services/core/command-result";
import { wasAuditedByBackend } from "@/services/access/access.service";
import { captureOperationalError } from "@/services/diagnostics/diagnostic-events.service";

function auditFailureMeta(context, error) {
  const warning = "A operação foi concluída, mas o evento de auditoria não foi registrado.";

  console.error("[Auditoria] Falha ao registrar EventoSistema", {
    correlation_id: context.auditContext.correlationId,
    entidade: context.entity,
    registro_id: context.recordId || "",
    acao: context.operation,
    comando: context.command,
    codigo: "AUDIT_FAILURE",
    tipo_erro: error instanceof Error ? error.name : "UnknownError",
    mensagem: warning,
  });

  return {
    command: context.command,
    operation_committed: true,
    operation_status: "success",
    correlation_id: context.auditContext.correlationId,
    event_id: null,
    audit_status: "failed",
    audit_retryable: true,
    warnings: [warning],
  };
}

function auditSuccessMeta(context, event) {
  return {
    command: context.command,
    operation_committed: true,
    operation_status: "success",
    correlation_id: context.auditContext.correlationId,
    event_id: event?.id || null,
    audit_status: "recorded",
    audit_retryable: false,
    warnings: [],
  };
}

function commandFailureSeverity(error) {
  const status = Number(error?.status ?? error?.response?.status ?? error?.data?.status ?? 0);
  return status === 409 ? "aviso" : "erro";
}

function backendAuditMeta(context) {
  return {
    command: context.command,
    operation_committed: true,
    operation_status: "success",
    correlation_id: null,
    event_id: null,
    audit_status: "recorded_by_backend",
    audit_retryable: false,
    warnings: [],
  };
}

export async function executeAuditedEntityCommand(context, execute, audit) {
  try {
    const data = await execute();
    context.recordId = data?.id || context.recordId;
    if (wasAuditedByBackend(data)) {
      return { ...commandSuccess(data), meta: backendAuditMeta(context) };
    }

    try {
      const event = await audit(data, context);
      return { ...commandSuccess(data), meta: auditSuccessMeta(context, event) };
    } catch (auditError) {
      return { ...commandSuccess(data), meta: auditFailureMeta(context, auditError) };
    }
  } catch (error) {
    captureOperationalError(error, {
      modulo: "operacional",
      operacao: context.command || context.operation || "command",
      referencia_tipo: context.entity || "-",
      referencia_id: context.recordId || "-",
      etapa: "persistencia",
      origem: "comando",
      severidade: commandFailureSeverity(error),
      correlation_id: context.auditContext?.correlationId,
    });
    return commandFailure(error, context);
  }
}
