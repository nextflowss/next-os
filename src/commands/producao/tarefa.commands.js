import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext, getAvailableUserIdentifier } from "@/services/auditoria/auditoria.service";
import { tarefaService } from "@/services/producao/tarefa.service";
import { loadPieceTaskGenerationState } from "@/services/producao/peca-task.service";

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

export async function gerarTarefasDaPeca({ peca, ciclo, cliente }, auditOptions = {}) {
  if (!peca?.id) throw new Error("Selecione uma peça válida.");
  const initial = await loadPieceTaskGenerationState(peca);
  const created = [];

  for (const template of initial.missingTemplates) {
    const current = await loadPieceTaskGenerationState(peca);
    if (!current.missingTemplates.some((item) => item.id === template.id && item.tipo === template.tipo)) continue;
    const templateIndex = initial.templates.findIndex((item) => item.id === template.id && item.tipo === template.tipo);
    const result = await criarTarefa({
      titulo: template.titulo,
      tipo: template.tipo,
      template_tarefa_id: template.id,
      peca_conteudo_id: peca.id,
      ciclo_mensal_id: peca.ciclo_mensal_id || "",
      cliente_id: peca.cliente_id || ciclo?.cliente_id || "",
      produto: peca.nome_peca,
      responsavel: peca.responsavel || cliente?.responsavel_interno || "",
      prazo: peca.prazo || ciclo?.prazo_do_mes || "",
      status: "pendente",
      prioridade: "normal",
      concluida: false,
      ordem: templateIndex + 1,
    }, auditOptions);
    created.push(result);
  }

  const finalState = await loadPieceTaskGenerationState(peca);
  return { created, skipped: initial.total - initial.missingTemplates.length, state: finalState };
}
