import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext, getAvailableUserIdentifier } from "@/services/auditoria/auditoria.service";
import { trabalhoService } from "@/services/portfolio/trabalho.service";

export function criarTrabalho(payload, auditOptions = {}) {
  const auditContext = createAuditContext(auditOptions);
  const context = {
    command: "CriarTrabalho",
    entity: "Trabalho",
    operation: "create",
    recordId: "",
    auditContext,
  };

  return executeAuditedEntityCommand(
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

  return executeAuditedEntityCommand(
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

  return executeAuditedEntityCommand(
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

  return executeAuditedEntityCommand(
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
