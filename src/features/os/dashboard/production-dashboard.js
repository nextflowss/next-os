import {
  buildCycleOperationalSummary,
  getEffectiveTaskStatus,
  getTaskBlockers,
  isTaskOperationallyOpen,
} from "@/services/producao/production-state";
import { responsibleIdentity } from "@/lib/responsible-users";

export const DASHBOARD_QUERY_LIMIT = 500;

export const PIECE_PIPELINE_STAGES = [
  { value: "producao", label: "Produção" },
  { value: "aguardando_aprovacao", label: "Aguardando cliente" },
  { value: "aprovado", label: "Aprovadas" },
  { value: "publicado", label: "Publicadas" },
];

const CLOSED_TASK_STATUSES = new Set(["concluida", "cancelada"]);
const CLOSED_PIECE_STATUSES = new Set(["publicado", "cancelado"]);

function workflowPieceStatus(piece) {
  const status = String(piece?.status_da_peca || "producao");
  if (["briefing", "roteiro", "revisao_interna", "revisao"].includes(status)) return "producao";
  if (status === "aprovacao") return "aguardando_aprovacao";
  return status;
}
const ACTIVE_CYCLE_STATUSES = new Set(["planejamento", "em_andamento", "revisao", "aprovacao", "atrasado"]);
const PRIORITY_WEIGHT = { urgente: 0, alta: 1, normal: 2, baixa: 3 };
const HEALTH_WEIGHT = { bloqueado: 0, atrasado: 1, atencao: 2, saudavel: 3, concluido: 4 };

export function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addDaysToDateKey(dateKey, amount) {
  const parsed = parseDateKey(dateKey);
  if (!parsed) return "";
  parsed.setDate(parsed.getDate() + amount);
  return localDateKey(parsed);
}

export function parseDateKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return null;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(year, month - 1, day, 12, 0, 0, 0);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function dateDistanceInDays(fromKey, toKey) {
  const from = parseDateKey(fromKey);
  const to = parseDateKey(toKey);
  if (!from || !to) return null;
  return Math.round((to.getTime() - from.getTime()) / 86_400_000);
}

function ownerKey(value) {
  return String(value || "").trim().toLocaleLowerCase("pt-BR");
}

function recordOwnerKey(record) {
  return ownerKey(record?.responsavel_id || record?.responsavel);
}

function isOpenPiece(piece) {
  return piece?.arquivado !== true && !CLOSED_PIECE_STATUSES.has(piece?.status_da_peca);
}

function isTaskBlocked(task, tasks) {
  if (task?.status === "bloqueada") return true;
  if (!Array.isArray(task?.dependencias) || task.dependencias.length === 0) return false;
  return getEffectiveTaskStatus(task, tasks) === "bloqueada";
}

function operationalTaskDeadline(task, pieces = []) {
  const order = Number(task?.ordem || 0);
  const openPieces = pieces
    .filter((piece) => isOpenPiece(piece))
    .sort((a, b) => Number(a?.ordem_da_peca || 0) - Number(b?.ordem_da_peca || 0));
  const videoTypes = new Set(["reels", "video_curto", "video_institucional", "storytelling", "criativo_campanha"]);
  const openVideoPieces = openPieces.filter((piece) => videoTypes.has(String(piece?.tipo_de_peca || "")));

  if (order === 5) {
    const next = openVideoPieces.find((piece) => !String(piece?.link_brutos || "").trim());
    return next ? String(next?.prazo_gravacao || task?.prazo || "").slice(0, 10) : "";
  }
  if (order === 6) {
    const next = openVideoPieces.find((piece) =>
      !String(piece?.link_do_arquivo || "").trim()
      && !["aguardando_aprovacao", "aprovado"].includes(String(piece?.status_da_peca || "")));
    return next ? String(next?.prazo_edicao || task?.prazo || "").slice(0, 10) : "";
  }
  if (order === 7) {
    const next = openPieces[0];
    return next ? String(next?.prazo || next?.data_publicacao_prevista || task?.prazo || "").slice(0, 10) : "";
  }
  return String(task?.prazo || "").slice(0, 10);
}

function decorateTask(task, tasks, today, pieces = []) {
  const hasDependencies = Array.isArray(task?.dependencias) && task.dependencias.length > 0;
  const effectiveStatus = hasDependencies ? getEffectiveTaskStatus(task, tasks) : task?.arquivado === true ? "arquivada" : task?.status || "pendente";
  const blockers = hasDependencies ? getTaskBlockers(task, tasks) : [];
  const open = isTaskOperationallyOpen(task);
  const deadline = operationalTaskDeadline(task, pieces);
  return {
    task,
    deadline,
    effectiveStatus,
    blockers,
    isOpen: open,
    isOverdue: Boolean(open && deadline && deadline < today),
    isToday: Boolean(open && deadline === today),
    isBlocked: Boolean(open && (effectiveStatus === "bloqueada" || task.status === "bloqueada")),
  };
}

function todayQueueRank(item) {
  if (item.isOverdue) return 0;
  if (item.isBlocked && ["urgente", "alta"].includes(item.task.prioridade)) return 1;
  if (item.isToday) return 2;
  if (["urgente", "alta"].includes(item.task.prioridade)) return 3;
  if (item.isBlocked) return 4;
  return 5;
}

function compareTodayTasks(left, right) {
  return todayQueueRank(left) - todayQueueRank(right)
    || (PRIORITY_WEIGHT[left.task.prioridade] ?? 2) - (PRIORITY_WEIGHT[right.task.prioridade] ?? 2)
    || String(left.deadline || "9999-12-31").localeCompare(String(right.deadline || "9999-12-31"))
    || String(left.task.titulo || "").localeCompare(String(right.task.titulo || ""), "pt-BR");
}

function isRelevantTodayTask(item, today) {
  if (!item.isOpen) return false;
  if (item.isOverdue || item.isToday || item.isBlocked) return true;
  if (item.task.prioridade === "urgente") return true;
  const nextRelevantDate = addDaysToDateKey(today, 3);
  return Boolean(item.deadline && item.deadline > today && item.deadline <= nextRelevantDate);
}

export function buildTodayOperations({ tarefas = [], pecas = [], today = localDateKey() }) {
  const piecesByCycle = new Map();
  for (const piece of pecas) {
    if (!piece?.ciclo_mensal_id) continue;
    if (!piecesByCycle.has(piece.ciclo_mensal_id)) piecesByCycle.set(piece.ciclo_mensal_id, []);
    piecesByCycle.get(piece.ciclo_mensal_id).push(piece);
  }
  const decoratedTasks = tarefas.map((task) => decorateTask(task, tarefas, today, piecesByCycle.get(task.ciclo_mensal_id) || []));
  const queue = decoratedTasks.filter((item) => isRelevantTodayTask(item, today)).sort(compareTodayTasks);
  const approvals = pecas
    .filter((piece) => piece.arquivado !== true && workflowPieceStatus(piece) === "aguardando_aprovacao")
    .sort((a, b) => String(a.prazo || "9999-12-31").localeCompare(String(b.prazo || "9999-12-31")));
  const recordings = decoratedTasks
    .filter((item) => item.isOpen && item.task.tipo === "gravacao" && item.deadline === today)
    .sort(compareTodayTasks);
  const blocked = decoratedTasks.filter((item) => item.isBlocked).sort(compareTodayTasks);
  const dueTodayPieces = pecas
    .filter((piece) => isOpenPiece(piece) && piece.prazo === today)
    .sort((a, b) => String(a.nome_peca || "").localeCompare(String(b.nome_peca || ""), "pt-BR"));
  const overduePieces = pecas
    .filter((piece) => isOpenPiece(piece) && piece.prazo && piece.prazo < today)
    .sort((a, b) => String(a.prazo).localeCompare(String(b.prazo)) || String(a.nome_peca || "").localeCompare(String(b.nome_peca || ""), "pt-BR"));
  const deliveryEnd = addDaysToDateKey(today, 7);
  const piecesWithDeadline = pecas
    .filter((piece) => isOpenPiece(piece) && piece.status_da_peca !== "aguardando_aprovacao" && piece.prazo && piece.prazo >= today && piece.prazo <= deliveryEnd)
    .map((piece) => ({ kind: "piece", id: piece.id, title: piece.nome_peca, deadline: piece.prazo, record: piece }));
  const standalonePublicationTasks = decoratedTasks
    .filter((item) => item.isOpen && item.task.tipo === "publicacao" && !item.task.peca_conteudo_id && item.task.prazo && item.task.prazo >= today && item.task.prazo <= deliveryEnd)
    .map((item) => ({ kind: "task", id: item.task.id, title: item.task.titulo, deadline: item.task.prazo, record: item.task }));
  const deliveries = [...piecesWithDeadline, ...standalonePublicationTasks]
    .sort((a, b) => a.deadline.localeCompare(b.deadline) || a.title.localeCompare(b.title, "pt-BR"));

  return {
    today,
    queue,
    recordings,
    approvals,
    deliveries,
    blocked,
    dueTodayPieces,
    overduePieces,
    summary: {
      dueTodayTasks: decoratedTasks.filter((item) => item.isToday).length,
      dueTodayPieces: dueTodayPieces.length,
      dueToday: decoratedTasks.filter((item) => item.isToday).length + dueTodayPieces.length,
      overdueTasks: decoratedTasks.filter((item) => item.isOverdue).length,
      overduePieces: overduePieces.length,
      overdue: decoratedTasks.filter((item) => item.isOverdue).length + overduePieces.length,
      blocked: blocked.length,
      approvals: approvals.length,
    },
  };
}

export function filterTodayQueue(queue, filters = {}, identityValues = []) {
  const identity = new Set(identityValues.map(ownerKey).filter(Boolean));
  return queue.filter((item) => {
    const task = item.task;
    if (filters.focus === "mine" && (!identity.size || !identity.has(recordOwnerKey(task)))) return false;
    if (filters.focus === "today" && !item.isToday) return false;
    if (filters.focus === "overdue" && !item.isOverdue) return false;
    if (filters.focus === "blocked" && !item.isBlocked) return false;
    if (filters.owner && filters.owner !== "all" && recordOwnerKey(task) !== ownerKey(filters.owner)) return false;
    if (filters.client && filters.client !== "all" && task.cliente_id !== filters.client) return false;
    return true;
  });
}

function startOfWeekKey(today) {
  const date = parseDateKey(today);
  if (!date) return today;
  const day = date.getDay() || 7;
  date.setDate(date.getDate() - day + 1);
  return localDateKey(date);
}

function buildWeeklyDeliveries(tarefas, pecas, today) {
  const weekStart = startOfWeekKey(today);
  const weekEnd = addDaysToDateKey(weekStart, 6);
  const pieceDeliveries = pecas
    .filter((piece) => piece.arquivado !== true && piece.prazo >= weekStart && piece.prazo <= weekEnd)
    .map((piece) => ({ deadline: piece.prazo, complete: piece.status_da_peca === "publicado" }));
  const standaloneTaskDeliveries = tarefas
    .filter((task) => task.arquivado !== true && task.tipo === "publicacao" && !task.peca_conteudo_id && task.prazo >= weekStart && task.prazo <= weekEnd)
    .map((task) => ({ deadline: task.prazo, complete: task.status === "concluida" }));
  const records = [...pieceDeliveries, ...standaloneTaskDeliveries];
  return {
    weekStart,
    weekEnd,
    planned: records.length,
    completed: records.filter((item) => item.complete).length,
    pending: records.filter((item) => !item.complete && item.deadline >= today).length,
    overdue: records.filter((item) => !item.complete && item.deadline < today).length,
  };
}

function buildWorkload(tarefas, pecas, today, responsibleDirectory = []) {
  const groups = new Map();
  const ensure = (record) => {
    const identity = responsibleIdentity(record, responsibleDirectory);
    const key = recordOwnerKey(record) || "__unassigned__";
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        owner: identity.name,
        inactive: identity.inactive,
        openTasks: 0,
        dueToday: 0,
        overdue: 0,
        blocked: 0,
        piecesInProgress: 0,
      });
    }
    return groups.get(key);
  };

  for (const task of tarefas) {
    if (!isTaskOperationallyOpen(task)) continue;
    const group = ensure(task);
    group.openTasks += 1;
    if (task.prazo === today) group.dueToday += 1;
    if (task.prazo && task.prazo < today) group.overdue += 1;
    if (isTaskBlocked(task, tarefas)) group.blocked += 1;
  }
  for (const piece of pecas) {
    if (!isOpenPiece(piece)) continue;
    ensure(piece).piecesInProgress += 1;
  }

  return [...groups.values()].sort((a, b) => b.overdue - a.overdue || b.blocked - a.blocked || b.openTasks - a.openTasks || a.owner.localeCompare(b.owner, "pt-BR"));
}

function buildPipeline(pecas) {
  return PIECE_PIPELINE_STAGES.map((stage) => ({
    ...stage,
    count: pecas.filter((piece) => piece.arquivado !== true && workflowPieceStatus(piece) === stage.value).length,
  }));
}

function daysSince(dateValue, today) {
  const dateKey = String(dateValue || "").slice(0, 10);
  const distance = dateDistanceInDays(dateKey, today);
  return distance === null ? 0 : distance;
}

export function buildProductionOverview({ clientes = [], ciclos = [], tarefas = [], pecas = [], responsibleDirectory = [], today = localDateKey() }) {
  const clientsById = new Map(clientes.map((client) => [client.id, client]));
  const tasksByCycle = new Map();
  const piecesByCycle = new Map();
  for (const task of tarefas) {
    if (!task.ciclo_mensal_id) continue;
    if (!tasksByCycle.has(task.ciclo_mensal_id)) tasksByCycle.set(task.ciclo_mensal_id, []);
    tasksByCycle.get(task.ciclo_mensal_id).push(task);
  }
  for (const piece of pecas) {
    if (!piece.ciclo_mensal_id) continue;
    if (!piecesByCycle.has(piece.ciclo_mensal_id)) piecesByCycle.set(piece.ciclo_mensal_id, []);
    piecesByCycle.get(piece.ciclo_mensal_id).push(piece);
  }
  const activeCycles = ciclos.filter((cycle) => cycle.arquivado !== true && ACTIVE_CYCLE_STATUSES.has(cycle.status_do_ciclo));
  const cycleHealth = activeCycles.map((cycle) => {
    const summary = buildCycleOperationalSummary(cycle, tasksByCycle.get(cycle.id) || [], piecesByCycle.get(cycle.id) || [], parseDateKey(today) || new Date());
    return {
      cycle,
      client: clientsById.get(cycle.cliente_id) || null,
      responsible: responsibleIdentity(cycle, responsibleDirectory, { idField: "responsavel_id", snapshotField: "responsavel_nome_snapshot", legacyField: "" }),
      ...summary,
    };
  }).sort((a, b) => (HEALTH_WEIGHT[a.health] ?? 99) - (HEALTH_WEIGHT[b.health] ?? 99)
    || b.overdue - a.overdue
    || b.blocked - a.blocked
    || String(a.cycle.prazo_do_mes || "9999-12-31").localeCompare(String(b.cycle.prazo_do_mes || "9999-12-31")));

  const openTasks = tarefas.filter(isTaskOperationallyOpen);
  const overdueTasks = openTasks.filter((task) => task.prazo && task.prazo < today);
  const overduePieces = pecas.filter((piece) => isOpenPiece(piece) && piece.prazo && piece.prazo < today);
  const overdueCycles = cycleHealth.filter((item) => item.cycleOverdue).length;
  const blockedTasks = openTasks.filter((task) => isTaskBlocked(task, tarefas));
  const piecesInProduction = pecas.filter((piece) => piece.arquivado !== true && workflowPieceStatus(piece) === "producao");
  const approvals = pecas.filter((piece) => piece.arquivado !== true && workflowPieceStatus(piece) === "aguardando_aprovacao");
  const stalledPieces = pecas.filter((piece) => isOpenPiece(piece) && daysSince(piece.updated_date, today) > 7);
  const uniqueBlockers = new Set(blockedTasks.flatMap((task) => getTaskBlockers(task, tarefas).map((blocker) => blocker.id)).filter(Boolean));
  const ownerlessTasks = openTasks.filter((task) => !recordOwnerKey(task)).length;

  return {
    today,
    kpis: {
      activeCycles: activeCycles.length,
      tasksInProgress: openTasks.filter((task) => task.status === "em_andamento").length,
      overdueTasks: overdueTasks.length,
      overduePieces: overduePieces.length,
      overdueCycles,
      overdueDeadlines: overdueTasks.length + overduePieces.length,
      blockedTasks: blockedTasks.length,
      piecesInProduction: piecesInProduction.length,
      pendingApprovals: approvals.length,
    },
    cycleHealth,
    workload: buildWorkload(tarefas, pecas, today, responsibleDirectory),
    pipeline: buildPipeline(pecas),
    cancelledPieces: pecas.filter((piece) => piece.arquivado !== true && piece.status_da_peca === "cancelado").length,
    weeklyDeliveries: buildWeeklyDeliveries(tarefas, pecas, today),
    bottlenecks: {
      overdueTasks: overdueTasks.length,
      overduePieces: overduePieces.length,
      overdueCycles,
      overdueDeadlines: overdueTasks.length + overduePieces.length,
      maxOverdueTaskDays: Math.max(0, ...overdueTasks.map((task) => dateDistanceInDays(task.prazo, today) || 0)),
      maxOverduePieceDays: Math.max(0, ...overduePieces.map((piece) => dateDistanceInDays(piece.prazo, today) || 0)),
      maxOverdueDays: Math.max(0, ...overdueTasks.map((task) => dateDistanceInDays(task.prazo, today) || 0), ...overduePieces.map((piece) => dateDistanceInDays(piece.prazo, today) || 0)),
      blockedTasks: blockedTasks.length,
      blockingDependencies: uniqueBlockers.size,
      riskyCycles: cycleHealth.filter((item) => ["bloqueado", "atrasado", "atencao"].includes(item.health)).length,
      stalledPieces: stalledPieces.length,
      ownerlessTasks,
    },
  };
}

export function getDashboardDataScope(collections) {
  const truncated = Object.entries(collections)
    .filter(([, records]) => records.length >= DASHBOARD_QUERY_LIMIT)
    .map(([name]) => name);
  return {
    limit: DASHBOARD_QUERY_LIMIT,
    potentiallyTruncated: truncated.length > 0,
    truncated,
  };
}
