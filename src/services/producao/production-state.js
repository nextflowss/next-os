import { getDeliverableGroupProgress } from "@/features/os/pecas/deliverableProgress";

const CLOSED_TASK_STATUSES = new Set(["concluida", "cancelada"]);
const CLOSED_PIECE_STATUSES = new Set(["publicado", "cancelado"]);

export function isTaskComplete(task) {
  return task?.status === "concluida";
}

export function isTaskOperationallyOpen(task) {
  return task?.arquivado !== true && !CLOSED_TASK_STATUSES.has(task?.status);
}

export function isPiecePublished(piece) {
  return piece?.status_da_peca === "publicado";
}

export function getTaskDependencyIds(task) {
  return [...new Set(Array.isArray(task?.dependencias) ? task.dependencias.filter(Boolean) : [])];
}

export function getTaskBlockers(task, tasks = []) {
  const tasksById = new Map(tasks.map((item) => [item.id, item]));
  return getTaskDependencyIds(task).map((id) => tasksById.get(id) || { id, missing: true }).filter((dependency) => (
    dependency.missing || dependency.arquivado === true || dependency.status !== "concluida"
  ));
}

export function getEffectiveTaskStatus(task, tasks = []) {
  if (task?.arquivado === true) return "arquivada";
  if (!CLOSED_TASK_STATUSES.has(task?.status) && getTaskBlockers(task, tasks).length > 0) return "bloqueada";
  return task?.status || "pendente";
}

function parseDate(value) {
  if (!value) return null;
  const parsed = new Date(`${value}T23:59:59`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function deriveCycleOperationalHealth({ cycle, tasks = [], pieces = [], now = new Date(), attentionDays = 3 }) {
  if (cycle?.arquivado === true) return "arquivado";
  if (cycle?.status_do_ciclo === "concluido") return "concluido";

  const activeTasks = tasks.filter((task) => task.arquivado !== true && task.ciclo_mensal_id === cycle?.id);
  if (activeTasks.some((task) => getEffectiveTaskStatus(task, activeTasks) === "bloqueada" || task.status === "bloqueada")) {
    return "bloqueado";
  }

  const openTasks = activeTasks.filter(isTaskOperationallyOpen);
  const openPieces = pieces.filter((piece) => piece.arquivado !== true && !CLOSED_PIECE_STATUSES.has(piece.status_da_peca));
  const cycleDue = parseDate(cycle?.prazo_do_mes);
  const hasOverdueTask = openTasks.some((task) => {
    const due = parseDate(task.prazo);
    return due && due < now;
  });
  const hasOverduePiece = openPieces.some((piece) => {
    const due = parseDate(piece.prazo);
    return due && due < now;
  });
  if ((cycleDue && cycleDue < now) || hasOverdueTask || hasOverduePiece) return "atrasado";

  const attentionLimit = new Date(now);
  attentionLimit.setDate(attentionLimit.getDate() + attentionDays);
  const hasNearCycle = Boolean(cycleDue && cycleDue >= now && cycleDue <= attentionLimit);
  const hasNearTask = openTasks.some((task) => {
    const due = parseDate(task.prazo);
    return due && due >= now && due <= attentionLimit;
  });
  const hasNearPiece = openPieces.some((piece) => {
    const due = parseDate(piece.prazo);
    return due && due >= now && due <= attentionLimit;
  });
  return hasNearCycle || hasNearTask || hasNearPiece ? "atencao" : "saudavel";
}

export function formatCycleOperationalIssues(summary = {}) {
  const issues = [];
  if (summary.overdueTasks === 1) issues.push("1 tarefa atrasada");
  else if (summary.overdueTasks > 1) issues.push(`${summary.overdueTasks} tarefas atrasadas`);
  if (summary.overduePieces === 1) issues.push("1 entregável atrasado");
  else if (summary.overduePieces > 1) issues.push(`${summary.overduePieces} entregáveis atrasados`);
  if (summary.blocked === 1) issues.push("1 tarefa bloqueada");
  else if (summary.blocked > 1) issues.push(`${summary.blocked} tarefas bloqueadas`);
  return issues.length ? issues.join(" · ") : "Nenhum atraso ou bloqueio";
}

export function buildCycleOperationalSummary(cycle, tasks = [], pieces = [], now = new Date()) {
  const includeArchivedChildren = cycle?.arquivado === true;
  const cycleTasks = tasks.filter((task) => task.ciclo_mensal_id === cycle?.id && (includeArchivedChildren || task.arquivado !== true));
  const cyclePieces = pieces.filter((piece) => piece.ciclo_mensal_id === cycle?.id && (includeArchivedChildren || piece.arquivado !== true));
  const overdueTasks = cycleTasks.filter((task) => {
    const due = parseDate(task.prazo);
    return isTaskOperationallyOpen(task) && due && due < now;
  });
  const overduePieces = cyclePieces.filter((piece) => {
    const due = parseDate(piece.prazo);
    return piece.arquivado !== true && !CLOSED_PIECE_STATUSES.has(piece.status_da_peca) && due && due < now;
  });
  const cycleDue = parseDate(cycle?.prazo_do_mes);
  const blocked = cycleTasks.filter((task) => getEffectiveTaskStatus(task, cycleTasks) === "bloqueada");

  const deliverableProgress = getDeliverableGroupProgress(cyclePieces);

  return {
    tasks: { completed: cycleTasks.filter(isTaskComplete).length, total: cycleTasks.length },
    pieces: { completed: deliverableProgress.done, total: deliverableProgress.total },
    overdue: overdueTasks.length + overduePieces.length,
    overdueTasks: overdueTasks.length,
    overduePieces: overduePieces.length,
    cycleOverdue: Boolean(cycleDue && cycleDue < now),
    blocked: blocked.length,
    health: deriveCycleOperationalHealth({ cycle, tasks: cycleTasks, pieces: cyclePieces, now }),
  };
}
