import { addDaysToDateKey, localDateKey, parseDateKey } from "./production-dashboard";

// Graficos usam exclusivamente os registros que o usuario pode consultar.
// O eixo temporal usa PRAZO previsto, nao datas presumidas de publicacao.
const HEALTH_LABELS = [
  ["bloqueado", "Bloqueados"],
  ["atrasado", "Atrasados"],
  ["atencao", "Em atenção"],
  ["saudavel", "Saudáveis"],
  ["concluido", "Concluídos"],
];

function weekMonday(key) {
  const date = parseDateKey(key);
  if (!date) return "";
  const day = date.getDay() || 7;
  date.setDate(date.getDate() - day + 1);
  return localDateKey(date);
}

function labelOfWeek(key) {
  if (!key) return "";
  return key.slice(8, 10) + "/" + key.slice(5, 7);
}

export function buildManagementCharts({ overview, pecas = [], today = localDateKey() }) {
  const health = HEALTH_LABELS.map(([status, label]) => ({
    status, label, quantidade: overview.cycleHealth.filter((item) => item.health === status).length,
  })).filter((item) => item.quantidade > 0);

  const pipeline = overview.pipeline.map((item) => ({
    status: item.label,
    quantidade: item.count,
  }));

  const workload = overview.workload.slice(0, 6).map((item) => ({
    name: item.owner.length > 17 ? item.owner.slice(0, 16) + "…" : item.owner,
    openTasks: item.openTasks,
    overdue: item.overdue,
    fullName: item.owner,
  }));

  const initialWeek = addDaysToDateKey(weekMonday(today), -14);
  const weeks = Array.from({ length: 6 }, (_, index) => addDaysToDateKey(initialWeek, index * 7));
  const rows = weeks.map((week) => ({
    key: week, semana: labelOfWeek(week), previstos: 0, publicados: 0,
  }));
  const byWeek = new Map(rows.map((row) => [row.key, row]));
  for (const piece of pecas) {
    if (piece.arquivado === true || piece.status_da_peca === "cancelado") continue;
    const week = weekMonday(String(piece.prazo || "").slice(0, 10));
    const row = byWeek.get(week);
    if (!row) continue;
    row.previstos += 1;
    if (piece.status_da_peca === "publicado") row.publicados += 1;
  }

  return {
    health,
    pipeline,
    workload,
    deadlines: rows,
    hasDeadlines: rows.some((row) => row.previstos > 0),
  };
}
