// Filtros por datas operacionais, sem usar competencia mensal como periodo.
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const RANGE_DAYS = { "7d": 7, "15d": 15, "30d": 30 };

export function validDateKey(value) {
  const key = String(value || "").slice(0, 10);
  if (!DATE_RE.test(key)) return "";
  const [year, month, day] = key.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.toISOString().slice(0, 10) === key ? key : "";
}

export function localDateKey(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

// Datas civis do negócio em Fortaleza; timestamps de auditoria continuam em UTC.
export function businessDateKey(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const value = (type) => parts.find(part => part.type === type)?.value;
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function daysBefore(dateKey, days) {
  const key = validDateKey(dateKey);
  if (!key) return "";
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - Number(days || 0))).toISOString().slice(0, 10);
}

export function resolveOperationalDateRange(selection, { from = "", to = "", today = localDateKey() } = {}) {
  if (selection === "todos" || !selection) return null;
  if (selection === "custom") {
    const start = validDateKey(from);
    const end = validDateKey(to);
    return start && end && start <= end ? { start, end } : { invalid: true };
  }
  if (Object.hasOwn(RANGE_DAYS, selection)) {
    const end = validDateKey(today);
    return end ? { start: daysBefore(end, RANGE_DAYS[selection] - 1), end } : { invalid: true };
  }
  return null;
}

function overlapsRange(range, start, end = start) {
  const first = validDateKey(start);
  const last = validDateKey(end);
  return Boolean(first && last && first <= range.end && last >= range.start);
}

// Usa o prazo da tarefa/peca antes das datas do ciclo. O ciclo e somente
// fallback para registros legados sem data individual, sem duplicar resultados.
export function recordMatchesDateRange(record, selection, {
  kind = "task", from = "", to = "", today = localDateKey(),
  cycle = null, project = null,
} = {}) {
  const range = resolveOperationalDateRange(selection, { from, to, today });
  if (!range) return true;
  if (range.invalid) return false;
  const relevantDate = kind === "piece"
    ? (record?.data_publicacao_real && record?.status_da_peca === "publicado"
      ? record.data_publicacao_real
      : record?.data_publicacao_prevista || record?.prazo || record?.data_publicacao_real)
    : record?.prazo || record?.data_inicio || record?.data_conclusao;
  if (validDateKey(relevantDate)) return overlapsRange(range, relevantDate);
  const cycleStart = validDateKey(cycle?.periodo_inicio);
  const cycleEnd = validDateKey(cycle?.periodo_fim || cycle?.prazo_do_mes);
  if (cycleStart && cycleEnd) return overlapsRange(range, cycleStart, cycleEnd);
  if (cycleEnd) return overlapsRange(range, cycleEnd);
  if (cycleStart) return overlapsRange(range, cycleStart);
  const projectStart = validDateKey(project?.data_inicio);
  const projectEnd = validDateKey(project?.prazo);
  if (projectStart && projectEnd) return overlapsRange(range, projectStart, projectEnd);
  if (projectStart || projectEnd) return overlapsRange(range, projectStart || projectEnd);
  // Para ciclos muito antigos sem datas, a competencia serve somente como fallback.
  const oldMonth = String(cycle?.mes_referencia || "");
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(oldMonth)) {
    const [y, m] = oldMonth.split("-").map(Number);
    const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    return overlapsRange(range, `${oldMonth}-01`, end);
  }
  return false;
}
