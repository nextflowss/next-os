// Pure legacy on-demand production-state calculation; reusable without Base44 SDK or writes.
const ENGINE_VERSION = "production-state-v1";

const TASK_STATUSES = new Set(["pendente", "em_andamento", "bloqueada", "revisao", "concluida", "cancelada"]);
const PIECE_STATUSES = new Set(["briefing", "roteiro", "producao", "revisao_interna", "aguardando_aprovacao", "aprovado", "publicado", "cancelado"]);
const CYCLE_STATUSES = new Set(["planejamento", "em_andamento", "revisao", "aprovacao", "concluido", "atrasado", "cancelado"]);

export type CycleCalculation = {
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

export function taskStatus(task: any) {
  if (TASK_STATUSES.has(task?.status)) return task.status;
  return task?.concluida === true ? "concluida" : "pendente";
}

export function pieceStatus(piece: any) {
  const status = PIECE_STATUSES.has(piece?.status_da_peca) ? String(piece.status_da_peca) : (piece?.publicado === true ? "publicado" : "producao");
  if (["briefing", "roteiro", "revisao_interna"].includes(status)) return "producao";
  return status;
}

export function cycleStatus(cycle: any) {
  const status = CYCLE_STATUSES.has(cycle?.status_do_ciclo) ? String(cycle.status_do_ciclo) : "planejamento";
  if (["revisao", "aprovacao", "atrasado"].includes(status)) return "em_andamento";
  return status;
}

export function dependencyIds(task: any) {
  const values: string[] = Array.isArray(task?.dependencias) ? task.dependencias.map(String).filter(Boolean) : [];
  return [...new Set<string>(values)].sort();
}

export function stableHash(value: unknown) {
  const input = JSON.stringify(value);
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${ENGINE_VERSION}:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export function taskIsBlocked(task: any, tasksById: Map<string, any>) {
  return dependencyIds(task).some((id) => {
    const dependency = tasksById.get(id);
    return !dependency || dependency.arquivado === true || taskStatus(dependency) !== "concluida";
  });
}

export function dateOnly(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function legacyCycleHealth(health: string) {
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

export function calculateCycle(cycle: any, tasks: any[], pieces: any[], agenda: any[], now: Date): CycleCalculation {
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
