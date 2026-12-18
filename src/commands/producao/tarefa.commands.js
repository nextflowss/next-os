import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext, getAvailableUserIdentifier } from "@/services/auditoria/auditoria.service";
import { ServiceError } from "@/services/core/service-error";
import { loadPieceTaskGenerationState, planPieceTaskFormatReconciliation } from "@/services/producao/peca-task.service";
import { attachProductionRecalculation } from "@/services/producao/production-state.service";
import { ensureEditingPiecesForTask } from "@/services/producao/cycle-piece-generation.service";
import { isCycleRecordingTask } from "@/services/producao/recording-handoff.service";
import { authorizedDataService, getAuthorizedDeliveryGeneration } from "@/services/access/access.service";
import { agendaPatchFromTask } from "../../../base44/shared/agenda-task-state";
import { tarefaService } from "@/services/producao/tarefa.service";

const TASK_STATUSES = new Set(["pendente", "em_andamento", "concluida", "cancelada"]);

function executeTarefaCommand(command, operation, id, auditOptions, execute, audit) {
  const auditContext = createAuditContext(auditOptions);
  return executeAuditedEntityCommand({ command, entity: "Tarefa", operation, recordId: id || "", auditContext }, execute, audit);
}

function taskError(code, message, operation = "update") {
  return new ServiceError({ code, message, entity: "Tarefa", operation, cause: undefined });
}

function dependencyIds(task) {
  return [...new Set(Array.isArray(task?.dependencias) ? task.dependencias.filter(Boolean).map(String) : [])];
}

async function validateDependencies(taskId, payload, before = {}) {
  const ids = dependencyIds(payload);
  if (ids.length > 50) throw taskError("TASK_DEPENDENCY_LIMIT", "Uma tarefa pode ter no máximo 50 dependências.");
  if (taskId && ids.includes(taskId)) throw taskError("TASK_DEPENDENCY_CYCLE", "Uma tarefa não pode depender dela mesma.");
  if (ids.length === 0) return [];

  let dependencies;
  try {
    dependencies = await tarefaService.getMany(ids);
  } catch {
    throw taskError("TASK_DEPENDENCY_NOT_FOUND", "Uma das dependências selecionadas não existe ou não está acessível.");
  }
  const cycleId = payload.ciclo_mensal_id ?? before.ciclo_mensal_id ?? "";
  const projectId = payload.projeto_id ?? before.projeto_id ?? "";
  const clientId = payload.cliente_id ?? before.cliente_id ?? "";
  for (const dependency of dependencies) {
    if (cycleId && dependency.ciclo_mensal_id !== cycleId) {
      throw taskError("INVALID_TASK_DEPENDENCY_RELATIONSHIP", "A dependência precisa pertencer ao mesmo ciclo da tarefa.");
    }
    if (projectId && dependency.projeto_id !== projectId) {
      throw taskError("INVALID_TASK_DEPENDENCY_RELATIONSHIP", "A dependência precisa pertencer ao mesmo projeto da tarefa.");
    }
    if (clientId && dependency.cliente_id && dependency.cliente_id !== clientId) {
      throw taskError("INVALID_TASK_DEPENDENCY_RELATIONSHIP", "A dependência precisa pertencer ao mesmo cliente da tarefa.");
    }
  }

  if (taskId && cycleId) {
    const cycleTasks = await tarefaService.listByCycle(cycleId);
    const graph = new Map(cycleTasks.map((task) => [task.id, dependencyIds(task)]));
    graph.set(taskId, ids);
    const visits = new Set();
    const stack = new Set();
    const visit = (id) => {
      if (stack.has(id)) return true;
      if (visits.has(id)) return false;
      visits.add(id);
      stack.add(id);
      for (const dependencyId of graph.get(id) || []) if (visit(dependencyId)) return true;
      stack.delete(id);
      return false;
    };
    if (visit(taskId)) throw taskError("TASK_DEPENDENCY_CYCLE", "As dependências formam um ciclo e precisam ser corrigidas.");
  }
  return dependencies;
}

async function assertCanComplete(task) {
  const dependencies = await validateDependencies(task.id, task, task);
  const blockers = dependencies.filter((dependency) => dependency.arquivado === true || dependency.status !== "concluida");
  if (blockers.length > 0) {
    throw taskError("TASK_BLOCKED_BY_DEPENDENCY", `Conclua primeiro ${blockers.length} dependência(s) bloqueante(s).`, "complete");
  }
}

async function normalizeTaskPatch(before, payload) {
  const patch = { ...payload };
  if (patch.dependencias !== undefined) patch.dependencias = dependencyIds(patch);
  if (patch.responsaveis_ids !== undefined || patch.responsavel_id !== undefined) {
    const sourceIds = patch.responsaveis_ids !== undefined
      ? (Array.isArray(patch.responsaveis_ids) ? patch.responsaveis_ids : [])
      : patch.responsavel_id !== undefined ? [patch.responsavel_id]
        : Array.isArray(before?.responsaveis_ids) ? before.responsaveis_ids : [];
    const primaryId = String(patch.responsavel_id ?? sourceIds[0] ?? "").trim();
    const responsibleIds = [...new Set([primaryId, ...sourceIds]
      .filter(Boolean)
      .map((id) => String(id).trim())
      .filter(Boolean))];
    patch.responsaveis_ids = responsibleIds;
    patch.responsavel_id = responsibleIds[0] || "";
  }
  const nextStatus = patch.status ?? before?.status ?? "pendente";
  if (!TASK_STATUSES.has(nextStatus)) throw taskError("INVALID_TASK_STATUS", "Status de tarefa inválido.");
  const writesStatus = !before?.id || payload.status !== undefined || payload.concluida !== undefined;
  const completing = writesStatus && nextStatus === "concluida" && before?.status !== "concluida";
  if (writesStatus) {
    patch.status = nextStatus;
    patch.concluida = nextStatus === "concluida";
    if (completing) {
      await assertCanComplete({ ...before, ...patch });
      patch.data_conclusao = new Date().toISOString().slice(0, 10);
    } else if (nextStatus !== "concluida" && before?.status === "concluida") {
      patch.data_conclusao = "";
    }
    if (nextStatus === "em_andamento" && before?.status !== "em_andamento") {
      patch.data_inicio = before?.data_inicio || new Date().toISOString();
    }
  }
  // An owner/deadline edit must not resend an old status or change the date
  // of an already completed task. The backend still validates every write.
  const merged = { ...before, ...patch };
  const required = [
    ["titulo", "título"], ["tipo", "tipo"],
    ["status", "status"], ["prioridade", "prioridade"], ["prazo", "prazo"],
    ["responsavel_id", "responsável"],
  ];
  const missing = required.find(([field]) => !String(merged[field] || "").trim());
  if (missing) throw taskError("TASK_REQUIRED_FIELD", `Informe ${missing[1]} da tarefa.`, before?.id ? "update" : "create");
  if (!String(merged.ciclo_mensal_id || "").trim() && !String(merged.projeto_id || "").trim()) {
    throw taskError("TASK_CONTEXT_REQUIRED", "Vincule a tarefa a um ciclo ou projeto.", before?.id ? "update" : "create");
  }
  if (merged.template_tarefa_id && !merged.peca_conteudo_id) {
    throw taskError("PIECE_LINK_REQUIRED", "O entregável vinculado é obrigatório para uma tarefa gerada do entregável.", before?.id ? "update" : "create");
  }
  const relationshipChanged = !before?.id || ["dependencias", "ciclo_mensal_id", "projeto_id", "cliente_id"]
    .some((field) => patch[field] !== undefined);
  if (relationshipChanged && !completing) {
    await validateDependencies(before?.id || "", { ...before, ...patch }, before);
  }
  return patch;
}

function fortalezaToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(new Date());
}

async function syncAgendaFromTask(task, patch) {
  if (!task?.id || (patch?.status === undefined && patch?.responsavel_id === undefined)) {
    return { updated: 0, warnings: [] };
  }
  let events = [];
  try {
    events = await authorizedDataService.listRelatedRecords("Agenda", "tarefa_id", task.id, "data");
  } catch (error) {
    return { updated: 0, warnings: [`Tarefa atualizada, mas a Agenda não pôde ser sincronizada: ${error?.message || "erro de leitura"}.`] };
  }
  let updated = 0;
  const warnings = [];
  const today = fortalezaToday();
  for (const event of events) {
    const agendaPatch = agendaPatchFromTask(task, event, today);
    if (!Object.keys(agendaPatch).length) continue;
    try {
      await authorizedDataService.command("Agenda", "update", { id: event.id, data: agendaPatch });
      updated += 1;
    } catch (error) {
      warnings.push(`Não foi possível sincronizar o compromisso ${event.id}: ${error?.message || "erro inesperado"}.`);
    }
  }
  return { updated, warnings };
}

function transitionCommand(before, patch, fallback) {
  if (patch.status === undefined) return fallback;
  if (patch.status === "concluida" && before?.status !== "concluida") return "ConcluirTarefa";
  if (patch.status === "cancelada" && before?.status !== "cancelada") return "CancelarTarefa";
  if (before?.status === "concluida" && patch.status !== "concluida") return "ReabrirTarefa";
  if (patch.status === "em_andamento" && before?.status !== "em_andamento") return "IniciarTarefa";
  return fallback;
}

async function atualizarTarefaAuditoria(command, id, payload, auditOptions = {}) {
  /** @type {any} */ let before = null;
  /** @type {any} */ let normalizedPatch = null;
  let effectiveCommand = command;
  const result = await executeTarefaCommand(command, "update", id, auditOptions, async () => {
    before = await tarefaService.getById(id);
    normalizedPatch = await normalizeTaskPatch(before, payload);
    effectiveCommand = transitionCommand(before, normalizedPatch, command);
    return auditOptions.nativeTaskCommand
      ? tarefaService.update(id, normalizedPatch, auditOptions.nativeTaskCommand)
      : tarefaService.update(id, normalizedPatch);
  }, async (_, context) => auditoriaService.appendEntityEvent({ entity: "Tarefa", action: "update", before, after: await tarefaService.getById(id), command: effectiveCommand, context: context.auditContext }));
  const mutableResult = /** @type {any} */ (result);
  if (mutableResult.meta) mutableResult.meta.command = effectiveCommand;
  if (result.success !== true) return result;

  const agendaSync = await syncAgendaFromTask(result.data || { ...before, ...normalizedPatch }, normalizedPatch);
  if (mutableResult.meta) {
    mutableResult.meta.agenda_updated = agendaSync.updated;
    mutableResult.meta.warnings = [...(mutableResult.meta.warnings || []), ...agendaSync.warnings];
  }
  // A criacao das pecas do ciclo agora ocorre na mesma funcao backend que
  // confirma o status, nao em uma sequencia de chamadas no navegador.
  const delivery = getAuthorizedDeliveryGeneration(result.data);
  if (delivery && mutableResult.meta) {
    mutableResult.meta.pieces_created = Number(delivery.pieces_created || 0);
    mutableResult.meta.pieces_skipped = Number(delivery.pieces_skipped || 0);
    mutableResult.meta.warnings = [...(mutableResult.meta.warnings || []), ...(delivery.warnings || [])];
  }

  const isProjectOperationalHandoff = Boolean(before?.projeto_id)
    && ["producao", "edicao"].includes(String(before?.tipo || ""));
  const editingHandoff = (before?.tipo === "edicao" || isProjectOperationalHandoff)
    && ["em_andamento", "concluida"].includes(String(normalizedPatch?.status || ""))
    && before?.status !== normalizedPatch?.status
    && !before?.peca_conteudo_id;
  const recordingHandoff = isCycleRecordingTask(before)
    && normalizedPatch?.status === "concluida" && before?.status !== "concluida";
  // Projetos One-Demand continuam com o handoff legado ate que a sua
  // automacao propria seja migrada. Nunca gerar novamente pecas de ciclos
  // a partir do iPhone: o backend ja responde por essa operacao.
  if (editingHandoff && isProjectOperationalHandoff) {
    try {
      const generation = await ensureEditingPiecesForTask({ ...before, ...normalizedPatch });
      if (mutableResult.meta) {
        mutableResult.meta.pieces_created = generation.created.length;
        mutableResult.meta.pieces_skipped = generation.skipped;
        if (generation.warning) mutableResult.meta.warnings = [...(mutableResult.meta.warnings || []), generation.warning];
      }
    } catch (error) {
      const caught = /** @type {any} */ (error);
      if (mutableResult.meta) {
        mutableResult.meta.warnings = [...(mutableResult.meta.warnings || []), `A etapa foi atualizada, mas a geração dos entregáveis está pendente: ${caught?.message || "erro inesperado"}. Inicie a edição para tentar novamente.`];
      }
    }
  }

  const projectOnly = Boolean((normalizedPatch?.projeto_id ?? before?.projeto_id) && !(normalizedPatch?.ciclo_mensal_id ?? before?.ciclo_mensal_id));
  const finalResult = auditOptions.deferProductionSync === true || projectOnly
    ? result
    : await attachProductionRecalculation(result, { taskId: id, reason: recordingHandoff ? "recording_completed_and_pieces_ensured" : editingHandoff ? "editing_handoff_and_pieces_ensured" : "task_status_or_relationship_changed" });
  return finalResult;
}

export async function criarTarefa(payload, auditOptions = {}) {
  const normalized = await normalizeTaskPatch({}, payload);
  const result = await executeTarefaCommand("CriarTarefa", "create", "", auditOptions, () => auditOptions.nativeTaskCommand
    ? tarefaService.create(normalized, auditOptions.nativeTaskCommand)
    : tarefaService.create(normalized), async (created, context) => auditoriaService.appendEntityEvent({ entity: "Tarefa", action: "create", before: null, after: await tarefaService.getById(created.id), command: context.command, context: context.auditContext }));
  const taskId = result?.data?.id;
  const finalResult = auditOptions.deferProductionSync === true || (normalized.projeto_id && !normalized.ciclo_mensal_id)
    ? result
    : await attachProductionRecalculation(result, { taskId, reason: "task_created" });
  return finalResult;
}

export function atualizarTarefa(id, payload, auditOptions = {}) {
  return atualizarTarefaAuditoria("AtualizarTarefa", id, payload, auditOptions);
}

export async function arquivarTarefa(id, motivo = "", auditOptions = {}) {
  /** @type {any} */ let before = null;
  const result = await executeTarefaCommand("ArquivarTarefa", "update", id, auditOptions, async () => {
    before = await tarefaService.getById(id);
    return tarefaService.update(id, { arquivado: true, arquivado_em: new Date().toISOString(), arquivado_por: await getAvailableUserIdentifier(), motivo_arquivamento: String(motivo || "").trim() });
  }, async (_, context) => auditoriaService.appendEntityEvent({ entity: "Tarefa", action: "update", before, after: await tarefaService.getById(id), command: context.command, context: context.auditContext }));
  const finalResult = before?.projeto_id && !before?.ciclo_mensal_id
    ? result
    : await attachProductionRecalculation(result, { taskId: id, reason: "task_archived" });
  return finalResult;
}

export async function restaurarTarefa(id, auditOptions = {}) {
  /** @type {any} */ let before = null;
  const result = await executeTarefaCommand("RestaurarTarefa", "update", id, auditOptions, async () => {
    before = await tarefaService.getById(id);
    return tarefaService.update(id, { arquivado: false, arquivado_em: "", arquivado_por: "", motivo_arquivamento: "" });
  }, async (_, context) => auditoriaService.appendEntityEvent({ entity: "Tarefa", action: "update", before, after: await tarefaService.getById(id), command: context.command, context: context.auditContext }));
  const finalResult = before?.projeto_id && !before?.ciclo_mensal_id
    ? result
    : await attachProductionRecalculation(result, { taskId: id, reason: "task_restored" });
  return finalResult;
}

export function iniciarTarefa(id, auditOptions = {}) {
  return atualizarTarefaAuditoria("IniciarTarefa", id, { status: "em_andamento" }, auditOptions);
}

// Ação explícita, separada do fluxo guiado e dos gatilhos de produção.
// Permissões, auditoria, consistência e data são validadas pelo backend.
export async function alterarStatusTarefaManualmente(id, status, auditOptions = {}) {
  if (!TASK_STATUSES.has(status)) throw taskError("INVALID_TASK_STATUS", "Status de tarefa inválido.");
  /** @type {any} */ let before = null;
  const result = await executeTarefaCommand("AlterarStatusTarefaManualmente", "update", id, auditOptions, async () => {
    before = await tarefaService.getById(id);
    return tarefaService.update(id, { status, status_manual_ativo: true });
  }, async (_, context) => auditoriaService.appendEntityEvent({
    entity: "Tarefa", action: "update", before, after: await tarefaService.getById(id),
    command: "AlterarStatusTarefaManualmente", context: context.auditContext,
  }));
  return auditOptions.deferProductionSync === true || (before?.projeto_id && !before?.ciclo_mensal_id)
    ? result : attachProductionRecalculation(result, { taskId: id, reason: "task_status_manual" });
}

export function concluirTarefa(id, auditOptions = {}) {
  return atualizarTarefaAuditoria("ConcluirTarefa", id, { status: "concluida" }, auditOptions);
}

export function reabrirTarefa(id, auditOptions = {}) {
  return atualizarTarefaAuditoria("ReabrirTarefa", id, { status: "pendente" }, auditOptions);
}

export function cancelarTarefa(id, auditOptions = {}) {
  return atualizarTarefaAuditoria("CancelarTarefa", id, { status: "cancelada" }, auditOptions);
}

export async function reconcilePieceTasksAfterFormatChange({ beforePiece, afterPiece, ciclo }, auditOptions = {}) {
  if (!afterPiece?.id || !afterPiece?.ciclo_mensal_id) {
    return { archived: 0, updated: 0, created: 0, completedPreserved: 0, warnings: [] };
  }

  const tasks = await tarefaService.listByCycle(afterPiece.ciclo_mensal_id);
  const plan = planPieceTaskFormatReconciliation(beforePiece, afterPiece, tasks);
  const warnings = [];

  for (const task of plan.archive) {
    await arquivarTarefa(task.id, `Formato do entregável alterado de ${beforePiece?.tipo_de_peca || "anterior"} para ${afterPiece?.tipo_de_peca || "novo"}.`, { ...auditOptions, deferProductionSync: true });
  }

  for (const item of plan.keep) {
    if (!item.titleChanged) continue;
    await atualizarTarefa(item.task.id, { titulo: item.template.titulo, produto: afterPiece.nome_peca }, { ...auditOptions, deferProductionSync: true });
  }

  const missingResponsibleTypes = [...new Set(plan.create
    .filter((template) => !String(plan.assignmentsByType[template.tipo] || "").trim())
    .map((template) => template.tipo))];
  if (missingResponsibleTypes.length) {
    warnings.push(`Não foi possível gerar automaticamente tarefas sem responsável para: ${missingResponsibleTypes.join(", ")}.`);
  }

  let created = 0;
  const canGenerateAll = missingResponsibleTypes.length === 0;
  if (plan.create.length && canGenerateAll) {
    const generation = await gerarTarefasDaPeca({ peca: afterPiece, ciclo, assignmentsByType: plan.assignmentsByType }, { ...auditOptions, deferProductionSync: true });
    created = generation.created.length;
    if (generation.warning) warnings.push(generation.warning);
  }

  const syncResult = await attachProductionRecalculation({ success: true, data: afterPiece, meta: { warnings: [] } }, { pieceId: afterPiece.id, reason: "piece_format_tasks_reconciled" });
  if (syncResult.meta?.production_status !== "synchronized" && syncResult.meta?.warnings?.length) {
    warnings.push(syncResult.meta.warnings.at(-1));
  }

  return {
    archived: plan.archive.length,
    updated: plan.keep.filter((item) => item.titleChanged).length,
    created,
    completedPreserved: plan.completed.length,
    warnings,
  };
}

export async function gerarTarefasDaPeca({ peca, ciclo, assignmentsByType = {} }, auditOptions = {}) {
  if (!peca?.id) throw new Error("Selecione um entregável válido.");
  const initial = await loadPieceTaskGenerationState(peca);
  const created = [];

  for (const template of initial.missingTemplates) {
    const current = await loadPieceTaskGenerationState(peca);
    if (!current.missingTemplates.some((item) => item.id === template.id && item.tipo === template.tipo)) continue;
    const responsibleId = String(assignmentsByType[template.tipo] || "").trim();
    if (!responsibleId) throw new Error(`Selecione o responsável para tarefas do tipo ${template.tipo}.`);
    const templateIndex = initial.templates.findIndex((item) => item.id === template.id && item.tipo === template.tipo);
    const result = await criarTarefa({
      titulo: template.titulo,
      tipo: template.tipo,
      template_tarefa_id: template.id,
      peca_conteudo_id: peca.id,
      ciclo_mensal_id: peca.ciclo_mensal_id || "",
      cliente_id: peca.cliente_id || ciclo?.cliente_id || "",
      produto: peca.nome_peca,
      responsavel_id: responsibleId,
      prazo: peca.prazo || ciclo?.prazo_do_mes || "",
      status: "pendente",
      prioridade: "normal",
      ordem: templateIndex + 1,
    }, { ...auditOptions, deferProductionSync: true });
    created.push(result);
  }

  const finalState = await loadPieceTaskGenerationState(peca);
  const syncResult = await attachProductionRecalculation({ success: true, data: peca, meta: { warnings: [] } }, { pieceId: peca.id, reason: "piece_tasks_generated" });
  const warning = syncResult.meta?.production_status === "synchronized" ? "" : syncResult.meta?.warnings?.at(-1) || "";
  return { created, skipped: initial.total - initial.missingTemplates.length, state: finalState, warning };
}