import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext, getAvailableUserIdentifier } from "@/services/auditoria/auditoria.service";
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
  return executeContratoCommand("AtualizarContrato", "update", id, auditOptions, async () => { before = await contratoService.getById(id); return contratoService.update(id, payload); }, async (_, context) => auditoriaService.appendEntityEvent({ entity: "Contrato", action: "update", before, after: await contratoService.getById(id), command: context.command, context: context.auditContext }));
}

export function arquivarContrato(id, motivo = "", auditOptions = {}) {
  let before;
  return executeContratoCommand("ArquivarContrato", "update", id, auditOptions, async () => { before = await contratoService.getById(id); return contratoService.update(id, { arquivado: true, arquivado_em: new Date().toISOString(), arquivado_por: await getAvailableUserIdentifier(), motivo_arquivamento: String(motivo || "").trim() }); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Contrato", action: "update", before, after: contratoService.getById(id), command: context.command, context: context.auditContext }));
}
export function restaurarContrato(id, auditOptions = {}) { let before; return executeContratoCommand("RestaurarContrato", "update", id, auditOptions, async () => { before = await contratoService.getById(id); return contratoService.update(id, { arquivado: false, arquivado_em: "", arquivado_por: "", motivo_arquivamento: "" }); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Contrato", action: "update", before, after: contratoService.getById(id), command: context.command, context: context.auditContext })); }

export function excluirContratoPermanentemente(id, auditOptions = {}) {
  let before;
  return executeContratoCommand("ExcluirContratoPermanentemente", "delete", id, auditOptions, async () => {
    before = await contratoService.getById(id);
    return contratoService.hardDelete(id);
  }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Contrato", action: "delete", before, after: null, command: context.command, context: context.auditContext }));
}
