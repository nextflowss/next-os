import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext, getAvailableUserIdentifier } from "@/services/auditoria/auditoria.service";
import { cicloService } from "@/services/ciclos/ciclo.service";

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

export function arquivarCiclo(id, motivo = "", auditOptions = {}) {
  let before;
  return executeCicloCommand("ArquivarCiclo", "update", id, auditOptions, async () => { before = await cicloService.getById(id); return cicloService.update(id, { arquivado: true, arquivado_em: new Date().toISOString(), arquivado_por: await getAvailableUserIdentifier(), motivo_arquivamento: String(motivo || "").trim() }); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "CicloMensal", action: "update", before, after: cicloService.getById(id), command: context.command, context: context.auditContext }));
}
export function restaurarCiclo(id, auditOptions = {}) { let before; return executeCicloCommand("RestaurarCiclo", "update", id, auditOptions, async () => { before = await cicloService.getById(id); return cicloService.update(id, { arquivado: false, arquivado_em: "", arquivado_por: "", motivo_arquivamento: "" }); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "CicloMensal", action: "update", before, after: cicloService.getById(id), command: context.command, context: context.auditContext })); }
