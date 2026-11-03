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

export function buildManagementCharts({ overview, pecas = [], today = localDateKey(), month = "" }) {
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

  const monthly = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
  const operationalWindow = month === "30d";
  const initialWeek = monthly
    ? weekMonday(`${month}-01`)
    : operationalWindow
      ? addDaysToDateKey(weekMonday(today), -28)
      : addDaysToDateKey(weekMonday(today), -14);
  const lastDay = monthly ? localDateKey(new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0, 12)) : "";
  const weekCount = operationalWindow ? 5 : 6;
  const weeks = Array.from({ length: weekCount }, (_, index) => addDaysToDateKey(initialWeek, index * 7))
    .filter((week) => !monthly || week <= lastDay);
  const rows = weeks.map((week) => ({
    key: week, semana: labelOfWeek(week), previstos: 0, publicados: 0,
  }));
  const byWeek = new Map(rows.map((row) => [row.key, row]));
  for (const piece of pecas) {
    if (piece.arquivado === true || piece.status_da_peca === "cancelado") continue;
    const deadline = String(piece.data_publicacao_prevista || piece.prazo || "").slice(0, 10);
    const week = weekMonday(deadline);
    let row = byWeek.get(week);
    if (monthly && (!week || deadline.slice(0, 7) !== month)) {
      const key = week ? "outside" : "undated";
      if (!byWeek.has(key)) {
        const extra = { key, semana: week ? "Fora do mês" : "Sem prazo", previstos: 0, publicados: 0 };
        rows.push(extra);
        byWeek.set(key, extra);
      }
      row = byWeek.get(key);
    }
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
