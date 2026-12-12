import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canPerform, resolveAccessProfile } from "../../shared/nextos-access.ts";
import { hasFinalDeliverableFile, hasIncompletePhotoAlbum } from "../../shared/production-final-file.ts";
import { agendaPatchFromTask } from "../../shared/agenda-task-state.ts";

const READ_LIMIT = 500;
const ENGINE_VERSION = "production-state-v1";
const OPERATIONS = new Set([
  "recalculate_from_task",
  "recalculate_piece",
  "recalculate_cycle",
  "recalculate_cycle_graph",
  "resume_automatic_status",
  "preview_recalculation",
]);
const TASK_STATUSES = new Set(["pendente", "em_andamento", "bloqueada", "revisao", "concluida", "cancelada"]);
const PIECE_STATUSES = new Set(["briefing", "roteiro", "producao", "revisao_interna", "aguardando_aprovacao", "aprovado", "publicado", "cancelado"]);
const CYCLE_STATUSES = new Set(["planejamento", "em_andamento", "revisao", "aprovacao", "concluido", "atrasado", "cancelado"]);
const PRODUCTION_TASK_TYPES = new Set(["planejamento", "roteiro", "gravacao", "material_fotografico", "edicao", "revisao", "trafego_pago", "programacao", "estrategia_marketing", "producao"]);
const OPERATIONAL_TASK_TYPES = new Set(["gravacao", "material_fotografico", "edicao", "revisao", "trafego_pago", "programacao", "estrategia_marketing", "producao"]);

export type SyncProductionStateDependencies = {
  createClient: (request: Request) => any;
  now?: () => Date;
  uuid?: () => string;
  log?: (event: Record<string, unknown>) => void;
};

const defaultDependencies: SyncProductionStateDependencies = { createClient: createClientFromRequest };

class SafeFunctionError extends Error {
  status: number;
  code: string;
  partial: boolean;
  details: Record<string, unknown>;

  constructor(status: number, message: string, code: string, options: { partial?: boolean; details?: Record<string, unknown> } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.partial = options.partial === true;
    this.details = options.details || {};
  }
}

type Context = {
  entities: any;
  user: any;
  now: () => Date;
  requestId: string;
  correlationId: string;
};

type PieceCalculation = {
  status: string;
  reason: string;
  hash: string;
  taskSummary: { total: number; completed: number; cancelled: number; blocked: number };
  confirmedGate: "approval" | "publication" | "";
};

type CycleCalculation = {
  status: string;
  reason: string;
  hash: string;
  totalTasks: number;
  completedTasks: number;
  percentual: number;
  totalPieces: number;
  completedPieces: number;
  health: string;
  overdue: number;
  blocked: number;
};

function isAdmin(user: any) {
  return String(user?.role || "").toLowerCase() === "admin";
}

function normalizedEmail(value: unknown) {
  return String(value || "").trim().toLowerCase();
}

function canUpdateOwnedRecord(user: any, record: any, responsibleField = "responsavel", resource = "") {
  if (isAdmin(user)) return true;
  const profile = user?.nextos_profile;
  if (resource && profile && canPerform(profile, "update", resource)) return true;
  const email = normalizedEmail(user?.email);
  const accessId = String(profile?.id || "");
  const responsibleIds = [...new Set([
    String(record?.responsavel_id || ""),
    ...(Array.isArray(record?.responsaveis_ids) ? record.responsaveis_ids.map(String) : []),
  ].filter(Boolean))];
  return Boolean(email && (
    normalizedEmail(record?.created_by) === email
    || normalizedEmail(record?.[responsibleField]) === email
  )) || Boolean(accessId && responsibleIds.includes(accessId));
}

function canUpdateCycle(user: any, cycle: any) {
  return canUpdateOwnedRecord(user, cycle, "responsavel_id", "CicloMensal");
}

function assertPermission(allowed: boolean) {
  if (!allowed) throw new SafeFunctionError(403, "Você não tem permissão para recalcular este registro.", "FORBIDDEN");
}

function userIdentifier(user: any) {
  if (user?.id) return String(user.id);
  const email = String(user?.email || "");
  const [local, domain] = email.split("@");
  return domain ? `${local.slice(0, 1)}***@${domain}` : "usuario-autenticado";
}

function safeReason(value: unknown, fallback: string) {
  const reason = String(value || fallback).trim().slice(0, 80);
  return /^[a-z0-9_:-]+$/i.test(reason) ? reason : fallback;
}

function safeCode(error: unknown, fallback = "PRODUCTION_STATE_FAILED") {
  if (error instanceof SafeFunctionError) return error.code;
  const code = String((error as any)?.code || "");
  return /^[A-Z0-9_]{3,80}$/.test(code) ? code : fallback;
}

function safeLog(dependencies: SyncProductionStateDependencies, event: Record<string, unknown>) {
  if (dependencies.log) dependencies.log(event);
  else console.error("[syncProductionState]", event);
}

function taskStatus(task: any) {
  if (TASK_STATUSES.has(task?.status)) return task.status;
  return task?.concluida === true ? "concluida" : "pendente";
}

function pieceStatus(piece: any) {
  const status = PIECE_STATUSES.has(piece?.status_da_peca) ? String(piece.status_da_peca) : (piece?.publicado === true ? "publicado" : "producao");
  if (["briefing", "roteiro", "revisao_interna"].includes(status)) return "producao";
  return status;
}

function cycleStatus(cycle: any) {
  const status = CYCLE_STATUSES.has(cycle?.status_do_ciclo) ? String(cycle.status_do_ciclo) : "planejamento";
  if (["revisao", "aprovacao", "atrasado"].includes(status)) return "em_andamento";
  return status;
}

function dependencyIds(task: any) {
  const values: string[] = Array.isArray(task?.dependencias) ? task.dependencias.map(String).filter(Boolean) : [];
  return [...new Set<string>(values)].sort();
}

function stableHash(value: unknown) {
  const input = JSON.stringify(value);
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${ENGINE_VERSION}:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

async function safeFilter(entity: any, filter: Record<string, unknown>, order = "-created_date") {
  const rows = await entity.filter(filter, order, READ_LIMIT);
  if (!Array.isArray(rows)) return [];
  if (rows.length >= READ_LIMIT) {
    throw new SafeFunctionError(409, "O recálculo foi bloqueado porque o conjunto atingiu o limite seguro de leitura.", "PRODUCTION_SCOPE_LIMIT");
  }
  return rows;
}

async function getRecord(entity: any, id: string, label: string) {
  const record = await entity.get(id).catch(() => null);
  if (!record) throw new SafeFunctionError(404, `${label} não encontrada.`, `${label.toUpperCase()}_NOT_FOUND`);
  return record;
}

function contextTenantId(context: Context) {
  return String(context.user?.nextos_profile?.empresa_id || "").trim();
}

async function getContextRecord(context: Context, entity: any, id: string, label: string) {
  const record = await getRecord(entity, id, label);
  if (!contextTenantId(context) || String(record?.empresa_id || "") !== contextTenantId(context)) {
    throw new SafeFunctionError(404, `${label} não encontrada.`, `${label.toUpperCase()}_NOT_FOUND`);
  }
  return record;
}

function safeTenantFilter(context: Context, entity: any, filter: Record<string, unknown>, order = "-created_date") {
  return safeFilter(entity, { ...filter, empresa_id: contextTenantId(context) }, order);
}

function validatePieceCycle(piece: any, cycle: any) {
  if (piece.ciclo_mensal_id && piece.ciclo_mensal_id !== cycle.id) {
    throw new SafeFunctionError(409, "A peça não pertence ao ciclo informado.", "INVALID_PIECE_CYCLE_RELATIONSHIP");
  }
  if (piece.cliente_id && cycle.cliente_id && piece.cliente_id !== cycle.cliente_id) {
    throw new SafeFunctionError(409, "A peça e o ciclo pertencem a clientes diferentes.", "INVALID_CLIENT_RELATIONSHIP");
  }
}

function validateTaskPiece(task: any, piece: any) {
  if (task.peca_conteudo_id !== piece.id) {
    throw new SafeFunctionError(409, "A tarefa não pertence à peça informada.", "INVALID_TASK_PIECE_RELATIONSHIP");
  }
  if (task.ciclo_mensal_id && piece.ciclo_mensal_id && task.ciclo_mensal_id !== piece.ciclo_mensal_id) {
    throw new SafeFunctionError(409, "A tarefa e a peça pertencem a ciclos diferentes.", "INVALID_TASK_CYCLE_RELATIONSHIP");
  }
  if (task.cliente_id && piece.cliente_id && task.cliente_id !== piece.cliente_id) {
    throw new SafeFunctionError(409, "A tarefa e a peça pertencem a clientes diferentes.", "INVALID_CLIENT_RELATIONSHIP");
  }
}

function taskIsBlocked(task: any, tasksById: Map<string, any>) {
  return dependencyIds(task).some((id) => {
    const dependency = tasksById.get(id);
    return !dependency || dependency.arquivado === true || taskStatus(dependency) !== "concluida";
  });
}

function calculatePiece(piece: any, tasks: any[], confirmedGate: PieceCalculation["confirmedGate"] = ""): PieceCalculation {
  const activeTasks = tasks.filter((task) => task.arquivado !== true && taskStatus(task) !== "cancelada");
  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  const completed = activeTasks.filter((task) => taskStatus(task) === "concluida");
  const blocked = activeTasks.filter((task) => taskStatus(task) === "bloqueada" || taskIsBlocked(task, tasksById));
  const cancelled = tasks.filter((task) => task.arquivado !== true && taskStatus(task) === "cancelada");
  const current = pieceStatus(piece);
  const preserveHumanGate = piece.status_override_ativo !== true;
  const preservedGate = preserveHumanGate && ["publicado", "aprovado", "cancelado"].includes(current) ? current : "";
  const finalPhotoBatchIncomplete = hasIncompletePhotoAlbum(piece);
  const finalFileReady = hasFinalDeliverableFile(piece);
  let status = "producao";
  let reason = "no_linked_tasks";

  if (confirmedGate === "publication") {
    status = "publicado";
    reason = "publication_task_human_confirmed";
  } else if (confirmedGate === "approval") {
    status = "aprovado";
    reason = "approval_task_human_confirmed";
  } else if (preserveHumanGate && ["publicado", "aprovado", "cancelado"].includes(current)) {
    status = current;
    reason = "human_gate_preserved";
  } else if (finalPhotoBatchIncomplete) {
    status = "producao";
    reason = "photo_album_incomplete";
  } else if (finalFileReady) {
    // Um arquivo FINAL vinculado habilita o cliente a aprovar mesmo quando o
    // entregável não possui tarefas individuais. Não usar PDF de roteiro/brutos.
    // O gate humano de aprovado/publicado/cancelado permanece preservado acima.
    status = "aguardando_aprovacao";
    reason = "final_file_ready_waiting_client";
  } else if (activeTasks.length === 0) {
    // Sem tarefas e sem arquivo final, preservar fases operacionais legadas,
    // mas não deixar um item "Aguardando cliente" sem mídia disponível.
    status = current === "aguardando_aprovacao" ? "producao" : (current || "producao");
    reason = "no_linked_tasks_preserve_piece_state";
  } else {
    const productionTasks = activeTasks.filter((task) => PRODUCTION_TASK_TYPES.has(task.tipo));
    const operationalTasks = activeTasks.filter((task) => OPERATIONAL_TASK_TYPES.has(task.tipo));
    const allProductionCompleted = productionTasks.length > 0 && productionTasks.every((task) => taskStatus(task) === "concluida");
    const operationalStarted = operationalTasks.some((task) => ["em_andamento", "revisao", "concluida"].includes(taskStatus(task)));
    const roteiroStarted = activeTasks.some((task) => task.tipo === "roteiro" && ["em_andamento", "revisao", "concluida"].includes(taskStatus(task)));
    const anyStarted = activeTasks.some((task) => !["pendente", "bloqueada"].includes(taskStatus(task)));

    if (allProductionCompleted && !activeTasks.some((task) => task.status_manual_ativo === true)) {
      status = "aguardando_aprovacao";
      reason = "production_completed_waiting_client";
    } else if (operationalStarted || roteiroStarted || anyStarted) {
      status = "producao";
      reason = "work_in_progress";
    } else {
      status = "producao";
      reason = "work_pending";
    }
  }

  const hash = stableHash({
    piece: piece.id,
    preservedGate,
    override: piece.status_override_ativo === true,
    confirmedGate,
    finalFileReady,
    ...(finalPhotoBatchIncomplete ? { finalPhotoBatchIncomplete } : {}),
    tasks: tasks.map((task) => ({
      id: task.id,
      status: taskStatus(task),
      type: task.tipo || "",
      archived: task.arquivado === true,
      manual: task.status_manual_ativo === true,
      dependencies: dependencyIds(task),
    })).sort((a, b) => String(a.id).localeCompare(String(b.id))),
  });

  return {
    status,
    reason,
    hash,
    taskSummary: { total: activeTasks.length, completed: completed.length, cancelled: cancelled.length, blocked: blocked.length },
    confirmedGate,
  };
}

function dateOnly(date: Date) {
  return date.toISOString().slice(0, 10);
}

function legacyCycleHealth(health: string) {
  if (health === "concluido") return "otimo";
  if (health === "saudavel") return "bom";
  if (health === "atencao") return "atencao";
  return "critico";
}

function dueDate(value: unknown) {
  if (!value) return null;
  const parsed = new Date(`${String(value)}T23:59:59`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function calculateCycle(cycle: any, tasks: any[], pieces: any[], agenda: any[], now: Date): CycleCalculation {
  const activeTasks = tasks.filter((task) => task.arquivado !== true);
  const progressTasks = activeTasks.filter((task) => taskStatus(task) !== "cancelada");
  const activePieces = pieces.filter((piece) => piece.arquivado !== true);
  const activeAgenda = agenda.filter((item) => item.arquivado !== true && String(item.status || "agendado") !== "cancelado");
  const tasksById = new Map(activeTasks.map((task) => [task.id, task]));
  const completedTasks = progressTasks.filter((task) => taskStatus(task) === "concluida").length;
  const completedPieces = activePieces.filter((piece) => ["publicado", "cancelado"].includes(pieceStatus(piece))).length;
  const hasTrackedWork = activeTasks.length + activePieces.length + activeAgenda.length > 0;
  const allTasksComplete = activeTasks.every((task) => taskStatus(task) === "concluida");
  const allPiecesClosed = activePieces.every((piece) => ["publicado", "cancelado"].includes(pieceStatus(piece)));
  const allAgendaClosed = activeAgenda.every((item) => String(item.status || "agendado") === "realizado");
  const hasStarted = activeTasks.some((task) => !["pendente", "cancelada"].includes(taskStatus(task)))
    || activePieces.some((piece) => !["briefing", "cancelado"].includes(pieceStatus(piece)))
    || activeAgenda.length > 0;
  const current = cycleStatus(cycle);
  let status = "planejamento";
  let reason = "no_activity_started";

  if (current === "cancelado" && cycle.status_override_ativo !== true) {
    status = "cancelado";
    reason = "manual_cancellation_preserved";
  } else if (hasTrackedWork && allTasksComplete && allPiecesClosed && allAgendaClosed) {
    status = "concluido";
    reason = "tasks_agenda_and_deliverables_completed";
  } else if (hasStarted || activeTasks.some((task) => taskStatus(task) === "cancelada")) {
    status = "em_andamento";
    reason = "activity_in_progress";
  }

  const openTasks = activeTasks.filter((task) => !["concluida", "cancelada"].includes(taskStatus(task)));
  const openPieces = activePieces.filter((piece) => !["publicado", "cancelado"].includes(pieceStatus(piece)));
  const blocked = openTasks.filter((task) => taskStatus(task) === "bloqueada" || taskIsBlocked(task, tasksById)).length;
  const overdueTasks = openTasks.filter((task) => {
    const due = dueDate(task.prazo);
    return due && due < now;
  }).length;
  const overduePieces = openPieces.filter((piece) => {
    const due = dueDate(piece.prazo);
    return due && due < now;
  }).length;
  const cycleDue = dueDate(cycle.prazo_do_mes);
  const cycleOverdue = Boolean(cycleDue && cycleDue < now);
  const overdue = overdueTasks + overduePieces;
  const attentionLimit = new Date(now);
  attentionLimit.setDate(attentionLimit.getDate() + 3);
  const attention = Boolean(cycleDue && cycleDue >= now && cycleDue <= attentionLimit) || openTasks.some((task) => {
    const due = dueDate(task.prazo);
    return due && due >= now && due <= attentionLimit;
  }) || openPieces.some((piece) => {
    const due = dueDate(piece.prazo);
    return due && due >= now && due <= attentionLimit;
  });
  const health = status === "concluido" ? "concluido" : blocked > 0 ? "bloqueado" : (cycleOverdue || overdue > 0) ? "atrasado" : attention ? "atencao" : "saudavel";
  const percentual = progressTasks.length ? (completedTasks === progressTasks.length ? 100 : Math.min(99, Math.round((completedTasks / progressTasks.length) * 100))) : 0;
  const hash = stableHash({
    cycle: cycle.id,
    analysisDate: dateOnly(now),
    cycleDue: cycle.prazo_do_mes || "",
    preservedCancellation: current === "cancelado" && cycle.status_override_ativo !== true ? current : "",
    override: cycle.status_override_ativo === true,
    tasks: activeTasks.map((task) => ({ id: task.id, status: taskStatus(task), archived: task.arquivado === true, dependencies: dependencyIds(task), due: task.prazo || "" })).sort((a, b) => String(a.id).localeCompare(String(b.id))),
    pieces: activePieces.map((piece) => ({ id: piece.id, status: pieceStatus(piece), archived: piece.arquivado === true, due: piece.prazo || "" })).sort((a, b) => String(a.id).localeCompare(String(b.id))),
    agenda: activeAgenda.map((item) => ({ id: item.id, status: String(item.status || "agendado"), date: item.data || "" })).sort((a, b) => String(a.id).localeCompare(String(b.id))),
  });

  return { status, reason, hash, totalTasks: progressTasks.length, completedTasks, percentual, totalPieces: activePieces.length, completedPieces, health, overdue, blocked };
}

function changedPatch(record: any, patch: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(patch).filter(([key, value]) => record?.[key] !== value));
}

async function appendEvent(context: Context, options: {
  entity: string;
  id: string;
  command: string;
  beforeStatus?: string;
  newStatus?: string;
  source?: string;
  reason?: string;
  errorCode?: string;
}) {
  const timestamp = context.now().toISOString();
  const metadata = {
    entidade: options.entity,
    id: options.id,
    status_anterior: options.beforeStatus || "",
    status_novo: options.newStatus || "",
    origem_status: options.source || "automatico",
    motivo: options.reason || "",
    usuario: userIdentifier(context.user),
    timestamp,
    request_id: context.requestId,
    codigo_erro: options.errorCode || "",
  };
  return context.entities.EventoSistema.create({
    empresa_id: contextTenantId(context),
    entidade: options.entity,
    registro_id: options.id,
    acao: "update",
    dados_anteriores: JSON.stringify({ entidade: options.entity, id: options.id, status: options.beforeStatus || "" }),
    dados_posteriores: JSON.stringify(metadata),
    usuario_id: userIdentifier(context.user),
    origem: "funcao_backend",
    comando: options.command,
    correlation_id: context.requestId,
    causation_id: context.correlationId,
    status_processamento: "nao_aplicavel",
    processado_pelo_agente: false,
    erro_processamento: "",
    data_evento: timestamp,
  });
}

async function auditWithWarning(context: Context, options: Parameters<typeof appendEvent>[1]) {
  try {
    await appendEvent(context, options);
    return [];
  } catch {
    return ["O status foi atualizado, mas o EventoSistema não pôde ser registrado."];
  }
}

async function syncLinkedAgendaFromTask(context: Context, task: any) {
  if (task?.status_manual_ativo === true) return [];
  const warnings: string[] = [];
  try {
    const agendaItems = await safeTenantFilter(context, context.entities.Agenda, { tarefa_id: String(task.id || "") }, "data");
    const status = taskStatus(task);
    const today = context.now().toISOString().slice(0, 10);
    for (const item of agendaItems) {
      if (item?.arquivado === true) continue;
      const current = String(item?.status || "agendado");
      const patch = agendaPatchFromTask(task, item, today);
      if (!Object.keys(patch).length) continue;
      const next = patch.status || current;
      await context.entities.Agenda.update(item.id, patch);
      warnings.push(...await auditWithWarning(context, {
        entity: "Agenda",
        id: item.id,
        command: "agenda_status_synchronized_from_task",
        beforeStatus: current,
        newStatus: next,
        source: "automatico",
        reason: `task_${status}`,
      }));
    }
  } catch {
    warnings.push("A tarefa foi atualizada, mas o status da agenda vinculada não pôde ser sincronizado.");
  }
  return warnings;
}

async function ensureProjectInternalCostFromDeliverables(context: Context, piece: any) {
  const projectId = String(piece?.projeto_id || "");
  if (!projectId) return null;
  const project = await context.entities.Projeto.get(projectId).catch(() => null);
  const cost = Number(project?.custo_interno || 0);
  if (!project || String(project.empresa_id || "") !== contextTenantId(context) || !(cost > 0)) return null;
  const pieces = await safeTenantFilter(context, context.entities.PecaConteudo, { projeto_id: projectId }, "ordem_da_peca");
  const activePieces = pieces.filter((item: any) => item.arquivado !== true && pieceStatus(item) !== "cancelado");
  if (activePieces.length === 0 || !activePieces.every((item: any) => pieceStatus(item) === "publicado")) return null;
  const key = `custo-interno:projeto:${projectId}`;
  const existing = await safeTenantFilter(context, context.entities.Financeiro, { chave_idempotencia: key }, "-created_date");
  if (existing.length > 0) return existing[0];
  const date = context.now().toISOString().slice(0, 10);
  return context.entities.Financeiro.create({
    empresa_id: contextTenantId(context),
    registro_financeiro: `Custo interno | ${String(project.nome_projeto || "Projeto")}`,
    tipo_movimento: "saida",
    natureza: "saida_avulsa",
    origem_lancamento: project.tipo_projeto === "servico_avulso" ? "servico_avulso" : "projeto",
    projeto_id: projectId,
    cliente_id: String(project.cliente_id || ""),
    contrato_id: String(project.contrato_id || ""),
    categoria: "Custo interno",
    favorecido: "Custo interno do serviço",
    descricao: `Custo interno fixo após finalização dos entregáveis: ${String(project.nome_projeto || "Projeto")}`,
    data_pagamento: date,
    data_vencimento: date,
    dias_para_vencer: 0,
    dre_classificacao: "custo_direto",
    saude_financeira: "em_dia",
    status_pagamento: "pago",
    total_previsto: cost,
    valor_mensal: cost,
    tipo_agendamento: "unica",
    chave_idempotencia: key,
    observacoes: "Lançamento automático do custo interno após todos os entregáveis do projeto serem finalizados.",
  });
}

async function applyPiece(context: Context, piece: any, calculation: PieceCalculation, options: { reason: string; resumeOverride?: boolean } = { reason: "piece_recalculated" }) {
  if (piece.arquivado === true) return { record: piece, changed: false, skipped: "archived", warnings: [] };
  const overrideActive = piece.status_override_ativo === true && options.resumeOverride !== true;
  const timestamp = context.now().toISOString();
  const current = pieceStatus(piece);
  const nextStatus = overrideActive ? current : calculation.status;
  const patch: Record<string, unknown> = {
    status_automatico_calculado: calculation.status,
    status_recalculo_hash: calculation.hash,
    status_recalculado_em: timestamp,
    status_recalculo_motivo: safeReason(options.reason, "piece_recalculated"),
  };

  if (!overrideActive) {
    patch.status_da_peca = nextStatus;
    patch.publicado = nextStatus === "publicado";
    patch.status_source = calculation.confirmedGate ? "manual" : "automatico";
    patch.status_override_ativo = false;
    patch.status_override_por = "";
    patch.status_override_em = "";
    if (nextStatus === "publicado" && current !== "publicado") patch.data_publicacao_real = dateOnly(context.now());
  } else if (piece.publicado !== (current === "publicado")) {
    patch.publicado = current === "publicado";
  }

  const changed = changedPatch(piece, patch);
  if (Object.keys(changed).length === 0 || (
    piece.status_recalculo_hash === calculation.hash
    && piece.status_automatico_calculado === calculation.status
    && nextStatus === current
    && options.resumeOverride !== true
    && piece.publicado === (current === "publicado")
  )) {
    await ensureProjectInternalCostFromDeliverables(context, piece);
    return { record: piece, changed: false, skipped: "idempotent", warnings: [] };
  }

  const updated = await context.entities.PecaConteudo.update(piece.id, changed);
  await ensureProjectInternalCostFromDeliverables(context, updated);
  const command = options.resumeOverride ? "production_status_override_removed" : "piece_status_recalculated";
  const warnings = await auditWithWarning(context, {
    entity: "PecaConteudo",
    id: piece.id,
    command,
    beforeStatus: current,
    newStatus: pieceStatus(updated),
    source: calculation.confirmedGate ? "manual" : "automatico",
    reason: calculation.reason,
  });
  return { record: updated, changed: true, skipped: "", warnings };
}

async function ensureCycleInternalCostExpense(context: Context, cycle: any, resultingStatus: string) {
  if (resultingStatus !== "concluido" || !cycle?.id || !cycle?.contrato_id) return null;
  const contract = await context.entities.Contrato.get(cycle.contrato_id).catch(() => null);
  const cost = Number(contract?.custo_interno || 0);
  if (!contract || String(contract.empresa_id || "") !== contextTenantId(context) || !(cost > 0)) return null;
  const key = `custo-interno:ciclo:${cycle.id}`;
  const existing = await safeTenantFilter(context, context.entities.Financeiro, { chave_idempotencia: key }, "-created_date");
  if (existing.length > 0) return existing[0];
  const date = context.now().toISOString().slice(0, 10);
  return context.entities.Financeiro.create({
    empresa_id: contextTenantId(context),
    registro_financeiro: `Custo interno | ${String(cycle.nome_ciclo || cycle.mes_referencia || "Ciclo mensal")}`,
    tipo_movimento: "saida",
    natureza: "saida_avulsa",
    origem_lancamento: "ciclo",
    ciclo_mensal_id: String(cycle.id),
    cliente_id: String(cycle.cliente_id || contract?.cliente_id || ""),
    contrato_id: String(cycle.contrato_id || ""),
    categoria: "Custo interno",
    favorecido: "Custo interno da assinatura",
    descricao: `Custo interno fixo da assinatura após conclusão do ciclo ${String(cycle.mes_referencia || "")}`.trim(),
    data_pagamento: date,
    data_vencimento: date,
    dias_para_vencer: 0,
    dre_classificacao: "custo_direto",
    saude_financeira: "em_dia",
    status_pagamento: "pago",
    total_previsto: cost,
    valor_mensal: cost,
    tipo_agendamento: "unica",
    chave_idempotencia: key,
    observacoes: "Lançamento automático do custo interno fixado no contrato após conclusão dos entregáveis do ciclo.",
  });
}

async function applyCycle(context: Context, cycle: any, calculation: CycleCalculation, options: { reason: string; resumeOverride?: boolean } = { reason: "cycle_recalculated" }) {
  if (cycle.arquivado === true) return { record: cycle, changed: false, skipped: "archived", warnings: [] };
  const overrideActive = cycle.status_override_ativo === true && options.resumeOverride !== true;
  const current = cycleStatus(cycle);
  const nextStatus = overrideActive ? current : calculation.status;
  const patch: Record<string, unknown> = {
    total_tarefas: calculation.totalTasks,
    tarefas_concluidas: calculation.completedTasks,
    percentual_do_ciclo: calculation.percentual,
    saude_do_ciclo: legacyCycleHealth(calculation.health),
    status_automatico_calculado: calculation.status,
    status_recalculo_hash: calculation.hash,
    status_recalculado_em: context.now().toISOString(),
    status_recalculo_motivo: safeReason(options.reason, "cycle_recalculated"),
  };
  if (!overrideActive) {
    patch.status_do_ciclo = nextStatus;
    patch.status_source = nextStatus === "cancelado" ? "manual" : "automatico";
    patch.status_override_ativo = false;
    patch.status_override_por = "";
    patch.status_override_em = "";
  }
  const changed = changedPatch(cycle, patch);
  if (Object.keys(changed).length === 0 || (
    cycle.status_recalculo_hash === calculation.hash
    && cycle.status_automatico_calculado === calculation.status
    && nextStatus === current
    && Number(cycle.total_tarefas || 0) === calculation.totalTasks
    && Number(cycle.tarefas_concluidas || 0) === calculation.completedTasks
    && Number(cycle.percentual_do_ciclo || 0) === calculation.percentual
    && cycle.saude_do_ciclo === legacyCycleHealth(calculation.health)
    && options.resumeOverride !== true
  )) {
    await ensureCycleInternalCostExpense(context, cycle, nextStatus);
    return { record: cycle, changed: false, skipped: "idempotent", warnings: [] };
  }

  const updated = await context.entities.CicloMensal.update(cycle.id, changed);
  await ensureCycleInternalCostExpense(context, updated, cycleStatus(updated));
  const command = options.resumeOverride ? "production_status_override_removed" : "cycle_status_recalculated";
  const warnings = await auditWithWarning(context, {
    entity: "CicloMensal",
    id: cycle.id,
    command,
    beforeStatus: current,
    newStatus: cycleStatus(updated),
    source: "automatico",
    reason: calculation.reason,
  });
  return { record: updated, changed: true, skipped: "", warnings };
}

async function verifiedHumanGate(context: Context, task: any) : Promise<PieceCalculation["confirmedGate"]> {
  if (task?.status_manual_ativo === true || !context.correlationId || taskStatus(task) !== "concluida" || !["aprovacao", "publicacao"].includes(task.tipo)) return "";
  const events = await safeTenantFilter(context, context.entities.EventoSistema, { entidade: "Tarefa", registro_id: task.id }, "-data_evento");
  const latest = [...events].sort((left: any, right: any) => String(right.data_evento || "").localeCompare(String(left.data_evento || "")))[0];
  const confirmed = latest?.correlation_id === context.correlationId
    && latest?.comando === "ConcluirTarefa"
    && latest?.origem === "usuario";
  if (!confirmed) return "";
  return task.tipo === "publicacao" ? "publication" : "approval";
}

async function loadPieceTasks(context: Context, piece: any) {
  const tasks = await safeTenantFilter(context, context.entities.Tarefa, { peca_conteudo_id: piece.id }, "ordem");
  for (const task of tasks) validateTaskPiece(task, piece);
  return tasks;
}

async function loadCycleGraph(context: Context, cycle: any) {
  const [tasks, pieces, agenda] = await Promise.all([
    safeTenantFilter(context, context.entities.Tarefa, { ciclo_mensal_id: cycle.id }, "ordem"),
    safeTenantFilter(context, context.entities.PecaConteudo, { ciclo_mensal_id: cycle.id }, "ordem_da_peca"),
    safeTenantFilter(context, context.entities.Agenda, { ciclo_mensal_id: cycle.id }, "data"),
  ]);
  const piecesById = new Map(pieces.map((piece: any) => [piece.id, piece]));
  for (const piece of pieces) validatePieceCycle(piece, cycle);
  for (const task of tasks) {
    if (!task.peca_conteudo_id) continue;
    const piece = piecesById.get(task.peca_conteudo_id);
    if (!piece) throw new SafeFunctionError(409, "Existe tarefa ligada a uma peça ausente ou de outro ciclo.", "INVALID_TASK_PIECE_RELATIONSHIP");
    validateTaskPiece(task, piece);
  }
  return { tasks, pieces, agenda };
}

async function recalculateCycleOnly(context: Context, cycle: any, reason: string, resumeOverride = false) {
  const graph = await loadCycleGraph(context, cycle);
  const calculation = calculateCycle(cycle, graph.tasks, graph.pieces, graph.agenda, context.now());
  const applied = await applyCycle(context, cycle, calculation, { reason, resumeOverride });
  return { calculation, applied };
}

async function recalculateFromTask(context: Context, taskId: string, reason: string) {
  const task = await getContextRecord(context, context.entities.Tarefa, taskId, "task");
  assertPermission(canUpdateOwnedRecord(context.user, task, "responsavel", "Tarefa"));
  const affected: Record<string, unknown> = { taskId };
  const warnings: string[] = [];
  let pieceChanged = false;
  let piece: any = null;
  let cycle: any = null;
  if (task.peca_conteudo_id) {
    piece = await getContextRecord(context, context.entities.PecaConteudo, task.peca_conteudo_id, "piece");
    validateTaskPiece(task, piece);
    assertPermission(canUpdateOwnedRecord(context.user, piece, "responsavel", "PecaConteudo"));
  }
  const cycleId = task.ciclo_mensal_id || piece?.ciclo_mensal_id || "";
  if (cycleId) {
    cycle = await getContextRecord(context, context.entities.CicloMensal, cycleId, "cycle");
    if (piece) validatePieceCycle(piece, cycle);
    assertPermission(canUpdateCycle(context.user, cycle));
  }
  try {
    warnings.push(...await syncLinkedAgendaFromTask(context, task));
    if (piece) {
      const tasks = await loadPieceTasks(context, piece);
      const gate = await verifiedHumanGate(context, task);
      const calculation = calculatePiece(piece, tasks, gate);
      const applied = await applyPiece(context, piece, calculation, { reason });
      pieceChanged = applied.changed;
      affected.pieceId = piece.id;
      affected.pieceStatus = pieceStatus(applied.record);
      warnings.push(...applied.warnings);
    }
    if (cycle) {
      const result = await recalculateCycleOnly(context, cycle, reason);
      affected.cycleId = cycle.id;
      affected.cycleStatus = result.calculation.status;
      affected.health = result.calculation.health;
      warnings.push(...result.applied.warnings);
    }
    return { ok: true, operation: "recalculate_from_task", affected, warnings };
  } catch (error) {
    if (pieceChanged) throw new SafeFunctionError(409, "A peça foi recalculada, mas o ciclo precisa ser retomado.", "PRODUCTION_PARTIAL_FAILURE", { partial: true, details: { affected, errorCode: safeCode(error) } });
    throw error;
  }
}

async function recalculatePieceAndCycle(context: Context, piece: any, reason: string, resumeOverride = false) {
  let cycle: any = null;
  if (piece.ciclo_mensal_id) {
    cycle = await getContextRecord(context, context.entities.CicloMensal, piece.ciclo_mensal_id, "cycle");
    validatePieceCycle(piece, cycle);
    assertPermission(canUpdateCycle(context.user, cycle));
  }
  const tasks = await loadPieceTasks(context, piece);
  const calculation = calculatePiece(piece, tasks);
  const applied = await applyPiece(context, piece, calculation, { reason, resumeOverride });
  const warnings = [...applied.warnings];
  let cycleResult = null;
  if (cycle) {
    try {
      cycleResult = await recalculateCycleOnly(context, cycle, reason);
      warnings.push(...cycleResult.applied.warnings);
    } catch (error) {
      if (applied.changed) throw new SafeFunctionError(409, "A peça foi recalculada, mas o ciclo precisa ser retomado.", "PRODUCTION_PARTIAL_FAILURE", { partial: true, details: { pieceId: piece.id, errorCode: safeCode(error) } });
      throw error;
    }
  }
  return { calculation, applied, cycleResult, warnings };
}

async function recalculateCycleGraph(context: Context, cycle: any, reason: string) {
  const graph = await loadCycleGraph(context, cycle);
  const tasksByPiece = new Map<string, any[]>();
  for (const task of graph.tasks) {
    if (!task.peca_conteudo_id) continue;
    const current = tasksByPiece.get(task.peca_conteudo_id) || [];
    current.push(task);
    tasksByPiece.set(task.peca_conteudo_id, current);
  }
  const updatedPieces: any[] = [];
  const changedPieceIds: string[] = [];
  const warnings: string[] = [];
  try {
    for (const piece of graph.pieces) {
      const calculation = calculatePiece(piece, tasksByPiece.get(piece.id) || []);
      const applied = await applyPiece(context, piece, calculation, { reason });
      updatedPieces.push(applied.record);
      if (applied.changed) changedPieceIds.push(piece.id);
      warnings.push(...applied.warnings);
    }
    const cycleCalculation = calculateCycle(cycle, graph.tasks, updatedPieces, graph.agenda, context.now());
    const cycleApplied = await applyCycle(context, cycle, cycleCalculation, { reason });
    warnings.push(...cycleApplied.warnings);
    return { ok: true, operation: "recalculate_cycle_graph", affected: { cycleId: cycle.id, pieceIds: changedPieceIds }, cycle: cycleCalculation, warnings };
  } catch (error) {
    if (changedPieceIds.length > 0) throw new SafeFunctionError(409, "O grafo foi atualizado parcialmente e pode ser recalculado novamente.", "PRODUCTION_PARTIAL_FAILURE", { partial: true, details: { cycleId: cycle.id, changedPieceIds, errorCode: safeCode(error) } });
    throw error;
  }
}

async function preview(context: Context, entity: string, id: string) {
  if (entity === "piece") {
    const piece = await getContextRecord(context, context.entities.PecaConteudo, id, "piece");
    assertPermission(canUpdateOwnedRecord(context.user, piece, "responsavel", "PecaConteudo"));
    const calculation = calculatePiece(piece, await loadPieceTasks(context, piece));
    return { ok: true, operation: "preview_recalculation", entity, id, currentStatus: pieceStatus(piece), automaticStatus: calculation.status, overrideActive: piece.status_override_ativo === true, wouldChange: pieceStatus(piece) !== calculation.status, summary: calculation.taskSummary, reason: calculation.reason };
  }
  const cycle = await getContextRecord(context, context.entities.CicloMensal, id, "cycle");
  assertPermission(canUpdateCycle(context.user, cycle));
  const graph = await loadCycleGraph(context, cycle);
  const calculation = calculateCycle(cycle, graph.tasks, graph.pieces, graph.agenda, context.now());
  return { ok: true, operation: "preview_recalculation", entity: "cycle", id, currentStatus: cycleStatus(cycle), automaticStatus: calculation.status, overrideActive: cycle.status_override_ativo === true, wouldChange: cycleStatus(cycle) !== calculation.status, summary: calculation, reason: calculation.reason };
}

async function executeOperation(context: Context, body: any) {
  const operation = String(body.operation || "");
  const reason = safeReason(body.reason, operation);
  if (operation === "recalculate_from_task") return recalculateFromTask(context, String(body.taskId || ""), reason);
  if (operation === "recalculate_piece") {
    const piece = await getContextRecord(context, context.entities.PecaConteudo, String(body.pieceId || ""), "piece");
    assertPermission(canUpdateOwnedRecord(context.user, piece, "responsavel", "PecaConteudo"));
    const result = await recalculatePieceAndCycle(context, piece, reason);
    return { ok: true, operation, affected: { pieceId: piece.id, cycleId: piece.ciclo_mensal_id || "" }, piece: result.calculation, cycle: result.cycleResult?.calculation || null, warnings: result.warnings };
  }
  if (operation === "recalculate_cycle") {
    const cycle = await getContextRecord(context, context.entities.CicloMensal, String(body.cycleId || ""), "cycle");
    assertPermission(canUpdateCycle(context.user, cycle));
    const result = await recalculateCycleOnly(context, cycle, reason);
    return { ok: true, operation, affected: { cycleId: cycle.id }, cycle: result.calculation, warnings: result.applied.warnings };
  }
  if (operation === "recalculate_cycle_graph") {
    const cycle = await getContextRecord(context, context.entities.CicloMensal, String(body.cycleId || ""), "cycle");
    assertPermission(canUpdateCycle(context.user, cycle));
    return recalculateCycleGraph(context, cycle, reason);
  }
  if (operation === "resume_automatic_status") {
    const entity = String(body.entity || "");
    const id = String(body.id || "");
    if (entity === "piece") {
      const piece = await getContextRecord(context, context.entities.PecaConteudo, id, "piece");
      assertPermission(canUpdateOwnedRecord(context.user, piece, "responsavel", "PecaConteudo"));
      const result = await recalculatePieceAndCycle(context, piece, "resume_automatic_status", true);
      return { ok: true, operation, affected: { pieceId: id, cycleId: piece.ciclo_mensal_id || "" }, piece: result.calculation, warnings: result.warnings };
    }
    const cycle = await getContextRecord(context, context.entities.CicloMensal, id, "cycle");
    assertPermission(canUpdateCycle(context.user, cycle));
    const result = await recalculateCycleOnly(context, cycle, "resume_automatic_status", true);
    return { ok: true, operation, affected: { cycleId: id }, cycle: result.calculation, warnings: result.applied.warnings };
  }
  return preview(context, String(body.entity || ""), String(body.id || ""));
}

async function appendFailureEvent(context: Context, body: any, error: SafeFunctionError) {
  const entity = body.taskId ? "Tarefa" : (body.pieceId || body.entity === "piece") ? "PecaConteudo" : "CicloMensal";
  const id = String(body.taskId || body.pieceId || body.cycleId || body.id || "unknown");
  await appendEvent(context, { entity, id, command: "production_status_recalculation_failed", source: "automatico", reason: safeReason(body.reason, String(body.operation || "recalculation")), errorCode: error.code });
}

function errorResponse(error: SafeFunctionError) {
  return Response.json({ error: error.message, code: error.code, partial: error.partial, ...error.details }, { status: error.status });
}

export async function handleRequest(request: Request, dependencies: SyncProductionStateDependencies = defaultDependencies) {
  const base44 = dependencies.createClient(request);
  const now = dependencies.now || (() => new Date());
  const uuid = dependencies.uuid || (() => globalThis.crypto.randomUUID());
  let context: Context | null = null;
  let body: any = {};
  try {
    const user = await base44.auth.me();
    if (!user) throw new SafeFunctionError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHORIZED");
    body = await request.json().catch(() => ({}));
    const access = await resolveAccessProfile(user, base44.asServiceRole.entities, { allowBootstrap: true, touchLastAccess: false, empresaId: String(body?.empresaId || "") });
    if (!access.allowed || !access.rawProfile || !canPerform(access.rawProfile, "update", "Tarefa")) {
      throw new SafeFunctionError(403, "Acesso negado.", "FORBIDDEN");
    }
    user.nextos_profile = access.rawProfile;
    const operation = String(body.operation || "").trim();
    if (!OPERATIONS.has(operation)) throw new SafeFunctionError(400, "Operação de recálculo inválida.", "INVALID_OPERATION");
    const requestIdCandidate = String(body.requestId || "");
    const requestId = /^[a-zA-Z0-9:_-]{8,120}$/.test(requestIdCandidate) ? requestIdCandidate : uuid();
    const correlationIdCandidate = String(body.correlationId || "");
    const correlationId = /^[a-zA-Z0-9:_-]{8,120}$/.test(correlationIdCandidate) ? correlationIdCandidate : "";
    context = { entities: base44.asServiceRole.entities, user, now, requestId, correlationId };
    const result = await executeOperation(context, body);
    return Response.json({ ...result, requestId });
  } catch (caught) {
    const failure = caught instanceof SafeFunctionError ? caught : new SafeFunctionError(500, "Não foi possível recalcular o estado de produção.", "PRODUCTION_STATE_FAILED");
    if (context) await appendFailureEvent(context, body, failure).catch(() => undefined);
    safeLog(dependencies, { function: "syncProductionState", status: failure.status, code: failure.code, partial: failure.partial, request_id: context?.requestId || "" });
    return errorResponse(failure);
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
