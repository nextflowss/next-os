import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext } from "@/services/auditoria/auditoria.service";
import { contratoService } from "@/services/contratos/contrato.service";

function executeContratoCommand(command, operation, id, auditOptions, execute, audit) {
  const auditContext = createAuditContext(auditOptions);
  return executeAuditedEntityCommand({ command, entity: "Contrato", operation, recordId: id || "", auditContext }, execute, audit);
}

export function criarContrato(payload, auditOptions = {}) {
  return executeContratoCommand("CriarContrato", "create", "", auditOptions, () => contratoService.create(payload), async (created, context) => auditoriaService.appendEntityEvent({ entity: "Contrato", action: "create", before: null, after: await contratoService.getById(created.id), command: context.command, context: context.auditContext }));
}

export function atualizarContrato(id, payload, auditOptions = {}) {
  let before;
  return executeContratoCommand("AtualizarContrato", "update", id, auditOptions, async () => { before = await contratoService.getById(id); return contratoService.update(id, payload); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Contrato", action: "update", before, after: contratoService.getById(id), command: context.command, context: context.auditContext }));
}

export function excluirContrato(id, auditOptions = {}) {
  let before;
  return executeContratoCommand("ExcluirContrato", "delete", id, auditOptions, async () => { before = await contratoService.getById(id); return contratoService.delete(id); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Contrato", action: "delete", before, after: null, command: context.command, context: context.auditContext }));
}
