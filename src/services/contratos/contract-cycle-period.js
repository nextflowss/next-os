import { calculateContractEndDate } from "./contract-term.js";

const MONTH_ABBR = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

function validIsoDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "").slice(0, 10));
}

function addDaysIso(value, days) {
  if (!validIsoDate(value)) return "";
  const [year, month, day] = String(value).slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + Number(days || 0))).toISOString().slice(0, 10);
}

function monthParts(value) {
  const match = /^(\d{4})-(\d{2})/.exec(String(value || ""));
  return match ? { year: Number(match[1]), month: Number(match[2]) } : null;
}

function monthName(monthRef) {
  const parts = monthParts(monthRef);
  if (!parts) return monthRef || "";
  return new Date(Date.UTC(parts.year, parts.month - 1, 1)).toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function periodLabel(startDate, endDate) {
  const start = monthParts(startDate);
  const end = monthParts(endDate);
  if (!start || !end) return "";
  if (start.year === end.year && start.month === end.month) return monthName(`${start.year}-${String(start.month).padStart(2, "0")}`);
  const startAbbr = MONTH_ABBR[start.month - 1];
  const endAbbr = MONTH_ABBR[end.month - 1];
  if (start.year === end.year) return `${startAbbr}/${endAbbr} ${start.year}`;
  return `${startAbbr} ${start.year}/${endAbbr} ${end.year}`;
}

// Ciclo operacional usa datas reais, mesmo quando atravessa meses.
// A competencia YYYY-MM continua interna para compatibilidade com contratos/Drive.
export function validateOperationalCycleDates(startDate, endDate, dueDate = endDate) {
  const calendarDate = (value) => {
    const key = String(value || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return "";
    const [year, month, day] = key.split("-").map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return parsed.toISOString().slice(0, 10) === key ? key : "";
  };
  const start = calendarDate(startDate);
  const end = calendarDate(endDate);
  const deadline = calendarDate(dueDate);
  if (!start || !end) throw new Error("Informe datas válidas de início e fim do ciclo.");
  if (end < start) throw new Error("O fim do período não pode ser anterior ao início do ciclo.");
  if (!deadline) throw new Error("Informe uma data limite válida para o ciclo.");
  if (deadline < start) throw new Error("A data limite não pode ser anterior ao início do ciclo.");
  return { startDate: start, endDate: end, dueDate: deadline, monthRef: start.slice(0, 7) };
}

export function contractCyclePeriodAtIndex(contract = {}, index = 0) {
  let startDate = String(contract?.data_inicio || "").slice(0, 10);
  if (!validIsoDate(startDate) || !Number.isInteger(index) || index < 0) return null;

  for (let current = 0; current < index; current += 1) {
    const endDate = calculateContractEndDate(startDate, 1);
    if (!endDate) return null;
    startDate = addDaysIso(endDate, 1);
  }

  let endDate = calculateContractEndDate(startDate, 1);
  if (!endDate) return null;
  const contractEnd = String(contract?.data_fim || "").slice(0, 10);
  if (validIsoDate(contractEnd) && endDate > contractEnd) endDate = contractEnd;
  if (endDate < startDate) return null;

  return {
    index,
    startDate,
    endDate,
    monthRef: startDate.slice(0, 7),
    label: periodLabel(startDate, endDate),
  };
}

export function contractCyclePeriods(contract = {}, maxPeriods = 120) {
  const duration = Number(contract?.duracao_minima_meses || 0);
  const limit = Number.isInteger(duration) && duration > 0 ? Math.min(duration, maxPeriods) : maxPeriods;
  const periods = [];
  for (let index = 0; index < limit; index += 1) {
    const period = contractCyclePeriodAtIndex(contract, index);
    if (!period) break;
    periods.push(period);
    const contractEnd = String(contract?.data_fim || "").slice(0, 10);
    if (validIsoDate(contractEnd) && period.endDate >= contractEnd) break;
  }
  return periods;
}

export function contractCyclePeriodForMonth(contract = {}, monthRef = "") {
  if (!/^\d{4}-\d{2}$/.test(String(monthRef || ""))) return null;
  return contractCyclePeriods(contract).find((period) => period.monthRef === monthRef) || null;
}

export function contractCyclePeriodForDate(contract = {}, dateIso = new Date().toISOString().slice(0, 10)) {
  const target = String(dateIso || "").slice(0, 10);
  const periods = contractCyclePeriods(contract);
  if (!periods.length || !validIsoDate(target)) return periods[0] || null;
  if (target < periods[0].startDate) return periods[0];
  return periods.find((period) => target >= period.startDate && target <= period.endDate) || null;
}

export function contractCyclePeriodForCycle(cycle = {}, contract = {}) {
  const storedStart = String(cycle?.periodo_inicio || "").slice(0, 10);
  const storedEnd = String(cycle?.periodo_fim || cycle?.prazo_do_mes || "").slice(0, 10);
  if (validIsoDate(storedStart) && validIsoDate(storedEnd) && storedEnd >= storedStart) {
    return {
      index: Number(cycle?.periodo_indice || 0),
      startDate: storedStart,
      endDate: storedEnd,
      monthRef: storedStart.slice(0, 7),
      label: periodLabel(storedStart, storedEnd),
    };
  }
  const dueDate = String(cycle?.prazo_do_mes || "").slice(0, 10);
  const contractStart = String(contract?.data_inicio || "").slice(0, 10);
  const contractEnd = String(contract?.data_fim || "").slice(0, 10);
  if (validIsoDate(dueDate)) {
    if (validIsoDate(contractStart) && dueDate < contractStart) return null;
    if (validIsoDate(contractEnd) && dueDate > contractEnd) return null;
    const byDue = contractCyclePeriodForDate(contract, dueDate);
    if (byDue) return byDue;
  }
  const monthRef = String(cycle?.mes_referencia || "").slice(0, 7);
  return contractCyclePeriodForMonth(contract, monthRef);
}

// A competência pode continuar sendo a do início; a lista usa o intervalo civil.
export function cycleIntersectsCalendarMonth(cycle, contract, month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return false;
  const period = contractCyclePeriodForCycle(cycle, contract);
  if (!period) return false;
  try {
    const { startDate, endDate } = validateOperationalCycleDates(period.startDate, period.endDate);
    return startDate.slice(0, 7) <= month && month <= endDate.slice(0, 7);
  } catch {
    return false;
  }
}

function dateParts(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || "").slice(0, 10));
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

export function formatCyclePeriodNumeric(period) {
  const start = dateParts(period?.startDate);
  const end = dateParts(period?.endDate);
  if (!start || !end) return "";
  const startShort = `${String(start.day).padStart(2, "0")}/${String(start.month).padStart(2, "0")}`;
  const endShort = `${String(end.day).padStart(2, "0")}/${String(end.month).padStart(2, "0")}`;
  return start.year === end.year
    ? `${startShort} a ${endShort}`
    : `${startShort}/${start.year} a ${endShort}/${end.year}`;
}

export function formatCyclePeriodCompact(period) {
  const start = dateParts(period?.startDate);
  const end = dateParts(period?.endDate);
  if (!start || !end) return "";
  const startYear = start.year !== end.year ? ` ${start.year}` : "";
  const endYear = start.year !== end.year ? ` ${end.year}` : "";
  return `${start.day} ${MONTH_ABBR[start.month - 1]}${startYear} → ${end.day} ${MONTH_ABBR[end.month - 1]}${endYear}`;
}

export function cyclePeriodDisplay(cycle = {}, contract = {}, style = "compact") {
  const period = contractCyclePeriodForCycle(cycle, contract);
  if (period) return style === "numeric" ? formatCyclePeriodNumeric(period) : formatCyclePeriodCompact(period);
  const dueDate = String(cycle?.prazo_do_mes || "").slice(0, 10);
  const contractStart = String(contract?.data_inicio || "").slice(0, 10);
  const contractEnd = String(contract?.data_fim || "").slice(0, 10);
  if (validIsoDate(dueDate) && (
    (validIsoDate(contractStart) && dueDate < contractStart)
    || (validIsoDate(contractEnd) && dueDate > contractEnd)
  )) return "Fora da vigência do contrato";
  return "";
}

export function cyclePeriodLabelFromCycle(cycle = {}) {
  const storedStart = String(cycle?.periodo_inicio || "").slice(0, 10);
  const storedEnd = String(cycle?.periodo_fim || "").slice(0, 10);
  if (validIsoDate(storedStart) && validIsoDate(storedEnd) && storedEnd >= storedStart) {
    return periodLabel(storedStart, storedEnd);
  }
  const startMonth = String(cycle?.mes_referencia || "").slice(0, 7);
  const dueDate = String(cycle?.prazo_do_mes || "").slice(0, 10);
  if (!/^\d{4}-\d{2}$/.test(startMonth)) return String(cycle?.nome_ciclo || "");
  if (!validIsoDate(dueDate)) return monthName(startMonth);
  const syntheticStart = `${startMonth}-01`;
  return periodLabel(syntheticStart, dueDate);
}

export function cycleNameForPeriod(period, clientName = "Cliente") {
  if (!period) return "";
  const periodName = formatCyclePeriodCompact(period);
  return `Ciclo ${periodName || period.label} - ${String(clientName || "Cliente").trim() || "Cliente"}`;
}

function isoDate(year, monthIndex, day) {
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, monthIndex, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

export function paymentDueDateAfterPeriod(periodEnd, dueDay) {
  if (!validIsoDate(periodEnd)) return "";
  const day = Number(dueDay);
  if (!Number.isInteger(day) || day < 1 || day > 31) return "";
  const [year, month] = String(periodEnd).slice(0, 10).split("-").map(Number);
  let candidate = isoDate(year, month - 1, day);
  if (candidate <= periodEnd) candidate = isoDate(year, month, day);
  return candidate;
}
