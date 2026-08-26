function localDateKey(value) {
  if (!value) return "";
  const match = String(value).match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function cashMovementDate(item) {
  return localDateKey(item?.data_pagamento || item?.created_date || item?.data_vencimento);
}

export function isCashMovement(item) {
  if (!item || item.status_pagamento !== "pago") return false;
  const nature = String(item.natureza || "");
  if (["entrada_avulsa", "saida_avulsa"].includes(nature)) return true;
  const observations = String(item.observacoes || "");
  return ["conta_receber", "conta_pagar"].includes(nature) && !observations.includes("[CAIXA_BAIXA_SEPARADA]");
}

function addDays(dateKey, offset) {
  const [year, month, day] = String(dateKey).split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function todayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function cashHistoryDays(items, referenceDate = todayKey(), minimum = 30, maximum = 366) {
  const keys = (items || []).filter(isCashMovement).map(cashMovementDate).filter(Boolean).sort();
  if (!keys.length) return minimum;
  const [ry, rm, rd] = referenceDate.split("-").map(Number);
  const [ey, em, ed] = keys[0].split("-").map(Number);
  const reference = new Date(ry, rm - 1, rd);
  const earliest = new Date(ey, em - 1, ed);
  const span = Math.floor((reference.getTime() - earliest.getTime()) / 86400000) + 1;
  return Math.max(minimum, Math.min(maximum, Number.isFinite(span) ? span : minimum));
}

export function buildDailyCashSessions(items, { days = 30, referenceDate = todayKey() } = {}) {
  const movements = (items || []).filter(isCashMovement);
  const byDate = new Map();
  for (const movement of movements) {
    const key = cashMovementDate(movement);
    if (!key) continue;
    if (!byDate.has(key)) byDate.set(key, []);
    byDate.get(key).push(movement);
  }

  const sessions = [];
  for (let index = 0; index < days; index += 1) {
    const date = addDays(referenceDate, -index);
    const dayMovements = [...(byDate.get(date) || [])].sort((a, b) => String(a.created_date || a.updated_date || "").localeCompare(String(b.created_date || b.updated_date || "")));
    const entradas = dayMovements.filter((item) => item.tipo_movimento === "entrada").reduce((sum, item) => sum + Number(item.total_previsto || 0), 0);
    const saidas = dayMovements.filter((item) => item.tipo_movimento === "saida").reduce((sum, item) => sum + Number(item.total_previsto || 0), 0);
    const users = [...new Set(dayMovements.map((item) => String(item.lancado_por_nome || item.created_by || "").trim()).filter(Boolean))];
    const openedAt = dayMovements.length
      ? String(dayMovements[0].created_date || dayMovements[0].updated_date || `${date}T00:00:00`)
      : "";
    sessions.push({
      date,
      status: dayMovements.length === 0 ? "nao_aberto" : date === referenceDate ? "aberto" : "fechado",
      openedAt,
      closedAt: dayMovements.length === 0 ? "" : `${date}T23:59:59`,
      entradas,
      saidas,
      saldo: entradas - saidas,
      movements: dayMovements,
      users,
    });
  }
  return sessions;
}

export function buildCashChartData(sessions, count = 7) {
  return [...sessions].slice(0, count).reverse().map((session) => ({
    date: session.date.slice(8, 10) + "/" + session.date.slice(5, 7),
    entradas: session.entradas,
    saidas: session.saidas,
    saldo: session.saldo,
  }));
}
