import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext } from "@/services/auditoria/auditoria.service";
import { cicloService } from "@/services/ciclos/ciclo.service";
import { cycleCascadeService } from "@/services/ciclos/cycle-cascade.service";
import { commandFailure, commandSuccess } from "@/services/core/command-result";

function executeCicloCommand(command, operation, id, auditOptions, execute, audit) {
  const auditContext = createAuditContext(auditOptions);
  return executeAuditedEntityCommand({ command, entity: "CicloMensal", operation, recordId: id || "", auditContext }, execute, audit);
}

export function criarCiclo(payload, auditOptions = {}) {
  return executeCicloCommand("CriarCiclo", "create", "", auditOptions, () => cicloService.create(payload), async (created, context) => auditoriaService.appendEntityEvent({ entity: "CicloMensal", action: "create", before: null, after: await cicloService.getById(created.id), command: context.command, context: context.auditContext }));
}

export function atualizarCiclo(id, payload, auditOptions = {}) {
  let before;
  return executeCicloCommand("AtualizarCiclo", "update", id, auditOptions, async () => { before = await cicloService.getById(id); return cicloService.update(id, payload); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "CicloMensal", action: "update", before, after: cicloService.getById(id), command: context.command, context: context.auditContext }));
}

async function executeCycleCascadeCommand(command, operation, id, execute) {
  try {
    return commandSuccess(await execute());
  } catch (error) {
    return commandFailure(error, { command, entity: "CicloMensal", operation, recordId: id });
  }
}

export function previewCycleCascade(id) {
  return executeCycleCascadeCommand("PreviewCycleCascade", "preview", id, () => cycleCascadeService.preview(id));
}

export function archiveCycleCascade(id, motivo = "") {
  return executeCycleCascadeCommand("ArchiveCycleCascade", "archive", id, () => cycleCascadeService.archive(id, motivo));
}

export function restoreCycleCascade(id) {
  return executeCycleCascadeCommand("RestoreCycleCascade", "restore", id, () => cycleCascadeService.restore(id));
}

export function purgeCycleCascade(id, confirmation) {
  return executeCycleCascadeCommand("PurgeCycleCascade", "purge", id, () => cycleCascadeService.purge(id, confirmation));
}

export function arquivarCiclo(id, motivo = "") { return archiveCycleCascade(id, motivo); }
export function restaurarCiclo(id) { return restoreCycleCascade(id); }
