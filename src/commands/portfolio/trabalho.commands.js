import { commandFailure, commandSuccess } from "@/services/core/command-result";
import { auditoriaService, createAuditContext, getAvailableUserIdentifier } from "@/services/auditoria/auditoria.service";
import { trabalhoService } from "@/services/portfolio/trabalho.service";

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

async function executeTrabalhoCommand(context, execute, audit) {
  try {
    const data = await execute();
    context.recordId = data?.id || context.recordId;

    try {
      const event = await audit(data);
      return { ...commandSuccess(data), meta: auditSuccessMeta(context, event) };
    } catch (auditError) {
      return { ...commandSuccess(data), meta: auditFailureMeta(context, auditError) };
    }
  } catch (error) {
    return commandFailure(error, context);
  }
}

export function criarTrabalho(payload, auditOptions = {}) {
  const auditContext = createAuditContext(auditOptions);
  const context = {
    command: "CriarTrabalho",
    entity: "Trabalho",
    operation: "create",
    recordId: "",
    auditContext,
  };

  return executeTrabalhoCommand(
    context,
    () => trabalhoService.create(payload),
    async (created) => {
      const after = await trabalhoService.getById(created.id);
      return auditoriaService.appendTrabalhoEvent({
        action: "create",
        before: null,
        after,
        command: context.command,
        context: auditContext,
      });
    },
  );
}

export function atualizarTrabalho(id, payload, auditOptions = {}) {
  const auditContext = createAuditContext(auditOptions);
  const context = {
    command: "AtualizarTrabalho",
    entity: "Trabalho",
    operation: "update",
    recordId: id,
    auditContext,
  };
  let before;

  return executeTrabalhoCommand(
    context,
    async () => {
      before = await trabalhoService.getById(id);
      return trabalhoService.update(id, payload);
    },
    async () => {
      const after = await trabalhoService.getById(id);
      return auditoriaService.appendTrabalhoEvent({
        action: "update",
        before,
        after,
        command: context.command,
        context: auditContext,
      });
    },
  );
}

export function arquivarTrabalho(id, motivo = "", auditOptions = {}) {
  const auditContext = createAuditContext(auditOptions);
  const context = {
    command: "ArquivarTrabalho",
    entity: "Trabalho",
    operation: "update",
    recordId: id,
    auditContext,
  };
  let before;

  return executeTrabalhoCommand(
    context,
    async () => {
      before = await trabalhoService.getById(id);
      const arquivadoPor = await getAvailableUserIdentifier();
      return trabalhoService.archive(id, {
        arquivado: true,
        arquivado_em: new Date().toISOString(),
        arquivado_por: arquivadoPor,
        motivo_arquivamento: String(motivo || "").trim(),
      });
    },
    async () => auditoriaService.appendTrabalhoEvent({
      action: "update",
      before,
      after: await trabalhoService.getById(id),
      command: context.command,
      context: auditContext,
    }),
  );
}

export function restaurarTrabalho(id, auditOptions = {}) {
  const auditContext = createAuditContext(auditOptions);
  const context = {
    command: "RestaurarTrabalho",
    entity: "Trabalho",
    operation: "update",
    recordId: id,
    auditContext,
  };
  let before;

  return executeTrabalhoCommand(
    context,
    async () => {
      before = await trabalhoService.getById(id);
      return trabalhoService.restore(id, {
        arquivado: false,
        arquivado_em: "",
        arquivado_por: "",
        motivo_arquivamento: "",
      });
    },
    async () => auditoriaService.appendTrabalhoEvent({
      action: "update",
      before,
      after: await trabalhoService.getById(id),
      command: context.command,
      context: auditContext,
    }),
  );
}
