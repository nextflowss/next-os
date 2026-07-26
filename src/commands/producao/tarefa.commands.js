import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext, getAvailableUserIdentifier } from "@/services/auditoria/auditoria.service";
import { tarefaService } from "@/services/producao/tarefa.service";

function executeTarefaCommand(command, operation, id, auditOptions, execute, audit) {
  const auditContext = createAuditContext(auditOptions);
  return executeAuditedEntityCommand({ command, entity: "Tarefa", operation, recordId: id || "", auditContext }, execute, audit);
}

function atualizarTarefaAuditoria(command, id, payload, auditOptions = {}) {
  let before;
  return executeTarefaCommand(command, "update", id, auditOptions, async () => { before = await tarefaService.getById(id); return tarefaService.update(id, payload); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Tarefa", action: "update", before, after: tarefaService.getById(id), command: context.command, context: context.auditContext }));
}

export function criarTarefa(payload, auditOptions = {}) {
  return executeTarefaCommand("CriarTarefa", "create", "", auditOptions, () => tarefaService.create(payload), async (created, context) => auditoriaService.appendEntityEvent({ entity: "Tarefa", action: "create", before: null, after: await tarefaService.getById(created.id), command: context.command, context: context.auditContext }));
}

export function atualizarTarefa(id, payload, auditOptions = {}) { return atualizarTarefaAuditoria("AtualizarTarefa", id, payload, auditOptions); }

export function arquivarTarefa(id, motivo = "", auditOptions = {}) {
  let before;
  return executeTarefaCommand("ArquivarTarefa", "update", id, auditOptions, async () => { before = await tarefaService.getById(id); return tarefaService.update(id, { arquivado: true, arquivado_em: new Date().toISOString(), arquivado_por: await getAvailableUserIdentifier(), motivo_arquivamento: String(motivo || "").trim() }); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Tarefa", action: "update", before, after: tarefaService.getById(id), command: context.command, context: context.auditContext }));
}
export function restaurarTarefa(id, auditOptions = {}) { let before; return executeTarefaCommand("RestaurarTarefa", "update", id, auditOptions, async () => { before = await tarefaService.getById(id); return tarefaService.update(id, { arquivado: false, arquivado_em: "", arquivado_por: "", motivo_arquivamento: "" }); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Tarefa", action: "update", before, after: tarefaService.getById(id), command: context.command, context: context.auditContext })); }

export function concluirTarefa(id, auditOptions = {}) { return atualizarTarefaAuditoria("ConcluirTarefa", id, { concluida: true, status: "concluida" }, auditOptions); }

export function reabrirTarefa(id, auditOptions = {}) { return atualizarTarefaAuditoria("ReabrirTarefa", id, { concluida: false, status: "pendente" }, auditOptions); }
