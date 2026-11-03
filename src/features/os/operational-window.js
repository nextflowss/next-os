export const OPERATIONAL_WINDOW_KEY = "30d";
export const OPERATIONAL_WINDOW_DAYS = 30;

const ACTIVE_CYCLE_STATUSES = new Set(["planejamento", "em_andamento", "revisao", "aprovacao", "atrasado"]);
const ACTIVE_PROJECT_STATUSES = new Set(["planejamento", "agendado", "em_andamento", "aprovacao"]);
const CLOSED_TASK_STATUSES = new Set(["concluida", "cancelada"]);
const CLOSED_PIECE_STATUSES = new Set(["publicado", "cancelado"]);

function toDateKey(value) {
  const key = String(value || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : "";
}

function parseDateKey(value) {
  const key = toDateKey(value);
  if (!key) return null;
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function operationalWindowStart(today, days = OPERATIONAL_WINDOW_DAYS) {
  const date = parseDateKey(today);
  if (!date) return "";
  date.setDate(date.getDate() - Math.max(0, Number(days || 30) - 1));
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function dateInOperationalWindow(value, today, days = OPERATIONAL_WINDOW_DAYS) {
  const key = toDateKey(value);
  const start = operationalWindowStart(today, days);
  return Boolean(key && start && key >= start && key <= today);
}

export function isOperationalCycleActive(cycle) {
  return cycle?.arquivado !== true && ACTIVE_CYCLE_STATUSES.has(String(cycle?.status_do_ciclo || ""));
}

export function isOperationalProjectActive(project) {
  return project?.arquivado !== true && ACTIVE_PROJECT_STATUSES.has(String(project?.status || ""));
}

export function isOperationalTaskActive(task) {
  return task?.arquivado !== true && !CLOSED_TASK_STATUSES.has(String(task?.status || ""));
}

export function isOperationalPieceActive(piece) {
  return piece?.arquivado !== true && !CLOSED_PIECE_STATUSES.has(String(piece?.status_da_peca || ""));
}

export function cycleInOperationalWindow(cycle, today, days = OPERATIONAL_WINDOW_DAYS) {
  if (!cycle || cycle.arquivado === true) return false;
  if (isOperationalCycleActive(cycle)) return true;
  return dateInOperationalWindow(cycle.prazo_do_mes, today, days)
    || dateInOperationalWindow(cycle.status_recalculado_em, today, days)
    || dateInOperationalWindow(cycle.updated_date, today, days);
}

export function projectInOperationalWindow(project, today, days = OPERATIONAL_WINDOW_DAYS) {
  if (!project || project.arquivado === true) return false;
  if (isOperationalProjectActive(project)) return true;
  return dateInOperationalWindow(project.data_inicio, today, days)
    || dateInOperationalWindow(project.prazo, today, days)
    || dateInOperationalWindow(project.updated_date, today, days);
}

/** @param {any} task @param {{ cycle?: any, project?: any, today?: string, days?: number }} [options] */
export function taskInOperationalWindow(task, options = {}) {
  const { cycle = null, project = null, today = "", days = OPERATIONAL_WINDOW_DAYS } = options;
  if (!task || task.arquivado === true) return false;
  if (isOperationalTaskActive(task)) return true;
  if (cycleInOperationalWindow(cycle, today, days) || projectInOperationalWindow(project, today, days)) return true;
  return dateInOperationalWindow(task.data_conclusao, today, days)
    || dateInOperationalWindow(task.prazo, today, days)
    || dateInOperationalWindow(task.data_inicio, today, days)
    || dateInOperationalWindow(task.updated_date, today, days);
}

/** @param {any} piece @param {{ cycle?: any, project?: any, today?: string, days?: number }} [options] */
export function pieceInOperationalWindow(piece, options = {}) {
  const { cycle = null, project = null, today = "", days = OPERATIONAL_WINDOW_DAYS } = options;
  if (!piece || piece.arquivado === true) return false;
  if (isOperationalPieceActive(piece)) return true;
  if (cycleInOperationalWindow(cycle, today, days) || projectInOperationalWindow(project, today, days)) return true;
  return dateInOperationalWindow(piece.data_publicacao_real, today, days)
    || dateInOperationalWindow(piece.data_publicacao_prevista, today, days)
    || dateInOperationalWindow(piece.prazo, today, days)
    || dateInOperationalWindow(piece.updated_date, today, days);
}
