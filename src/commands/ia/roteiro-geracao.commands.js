import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext } from "@/services/auditoria/auditoria.service";
import { roteiroGeracaoService } from "@/services/ia/roteiro-geracao.service";
import { assertCurrentPermission } from "@/security/access-session";

function executeRoteiroGeracaoCommand(command, operation, id, auditOptions, execute, audit) {
  const auditContext = createAuditContext(auditOptions);
  return executeAuditedEntityCommand({ command, entity: "RoteiroGeracao", operation, recordId: id || "", auditContext }, execute, audit);
}

export function criarRoteiroGeracao(payload, auditOptions = {}) {
  assertCurrentPermission("create", "RoteiroGeracao");
  return executeRoteiroGeracaoCommand(
    "CriarRoteiroGeracao",
    "create",
    "",
    auditOptions,
    () => roteiroGeracaoService.create(payload),
    async (created, context) => auditoriaService.appendEntityEvent({
      entity: "RoteiroGeracao",
      action: "create",
      before: null,
      after: await roteiroGeracaoService.getById(created.id),
      command: context.command,
      context: context.auditContext,
    }),
  );
}

export function atualizarRoteiroGeracao(id, payload, auditOptions = {}) {
  assertCurrentPermission("update", "RoteiroGeracao");
  let before;
  return executeRoteiroGeracaoCommand(
    "AtualizarRoteiroGeracao",
    "update",
    id,
    auditOptions,
    async () => {
      before = await roteiroGeracaoService.getById(id);
      return roteiroGeracaoService.update(id, payload);
    },
    async (_, context) => auditoriaService.appendEntityEvent({
      entity: "RoteiroGeracao",
      action: "update",
      before,
      after: await roteiroGeracaoService.getById(id),
      command: context.command,
      context: context.auditContext,
    }),
  );
}
