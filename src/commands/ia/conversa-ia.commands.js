import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext } from "@/services/auditoria/auditoria.service";
import { conversaIAService } from "@/services/ia/conversa-ia.service";
import { mensagemIAService } from "@/services/ia/mensagem-ia.service";
import { assertCurrentPermission, hasNextOSAccessSession } from "@/security/access-session";

function requirePermission(action, resource) {
  if (hasNextOSAccessSession()) assertCurrentPermission(action, resource);
}

function executeConversaIACommand(command, operation, id, auditOptions, execute, audit) {
  const auditContext = createAuditContext(auditOptions);
  return executeAuditedEntityCommand({ command, entity: "ConversaIA", operation, recordId: id || "", auditContext }, execute, audit);
}

function executeMensagemIACommand(command, operation, id, auditOptions, execute, audit) {
  const auditContext = createAuditContext(auditOptions);
  return executeAuditedEntityCommand({ command, entity: "MensagemIA", operation, recordId: id || "", auditContext }, execute, audit);
}

function atualizarConversaIAComAuditoria(command, id, payload, auditOptions = {}) {
  requirePermission("update", "ConversaIA");
  let before;
  return executeConversaIACommand(
    command,
    "update",
    id,
    auditOptions,
    async () => {
      before = await conversaIAService.getById(id);
      return conversaIAService.update(id, payload);
    },
    (_, context) => auditoriaService.appendEntityEvent({
      entity: "ConversaIA",
      action: "update",
      before,
      after: conversaIAService.getById(id),
      command: context.command,
      context: context.auditContext,
    }),
  );
}

export function criarConversaIA(payload, auditOptions = {}) {
  requirePermission("create", "ConversaIA");
  return executeConversaIACommand(
    "CriarConversaIA",
    "create",
    "",
    auditOptions,
    () => conversaIAService.create(payload),
    async (created, context) => auditoriaService.appendEntityEvent({
      entity: "ConversaIA",
      action: "create",
      before: null,
      after: await conversaIAService.getById(created.id),
      command: context.command,
      context: context.auditContext,
    }),
  );
}

export function atualizarConversaIA(id, payload, auditOptions = {}) {
  return atualizarConversaIAComAuditoria("AtualizarConversaIA", id, payload, auditOptions);
}

export function arquivarConversaIA(id, auditOptions = {}) {
  return atualizarConversaIAComAuditoria("ArquivarConversaIA", id, { status: "arquivada" }, auditOptions);
}

export function excluirConversaIALogicamente(id, auditOptions = {}) {
  return atualizarConversaIAComAuditoria("ExcluirConversaIALogicamente", id, { status: "excluida" }, auditOptions);
}

export function criarMensagemIA(payload, auditOptions = {}) {
  requirePermission("create", "MensagemIA");
  return executeMensagemIACommand(
    "CriarMensagemIA",
    "create",
    "",
    auditOptions,
    () => mensagemIAService.create(payload),
    async (created, context) => auditoriaService.appendEntityEvent({
      entity: "MensagemIA",
      action: "create",
      before: null,
      after: await mensagemIAService.getById(created.id),
      command: context.command,
      context: context.auditContext,
    }),
  );
}
