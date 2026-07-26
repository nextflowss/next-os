import { commandFailure, commandSuccess } from "@/services/core/command-result";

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

export async function executeAuditedEntityCommand(context, execute, audit) {
  try {
    const data = await execute();
    context.recordId = data?.id || context.recordId;

    try {
      const event = await audit(data, context);
      return { ...commandSuccess(data), meta: auditSuccessMeta(context, event) };
    } catch (auditError) {
      return { ...commandSuccess(data), meta: auditFailureMeta(context, auditError) };
    }
  } catch (error) {
    return commandFailure(error, context);
  }
}
