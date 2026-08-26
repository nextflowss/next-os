export const DRE_CLASS_OPTIONS = [
  { value: "automatico", label: "Automático pela movimentação" },
  { value: "receita_bruta", label: "Receita bruta" },
  { value: "deducao_receita", label: "Deduções / impostos sobre receita" },
  { value: "custo_direto", label: "Custos diretos dos serviços" },
  { value: "despesa_operacional", label: "Despesas operacionais" },
  { value: "outra_receita", label: "Outras receitas" },
  { value: "outra_despesa", label: "Outras despesas" },
  { value: "nao_considerar", label: "Não considerar no DRE" },
];

export const DRE_PERIOD_OPTIONS = [
  { value: "mes", label: "Mês" },
  { value: "trimestre", label: "Trimestre" },
  { value: "semestre", label: "Semestre" },
  { value: "ano", label: "Ano" },
  { value: "personalizado", label: "Período personalizado" },
];

function pad(value) {
  return String(value).padStart(2, "0");
}

function isoDate(year, monthIndex, day) {
  return `${year}-${pad(monthIndex + 1)}-${pad(day)}`;
}

function endOfMonth(year, monthIndex) {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/**
 * @param {{ preset?: string, referenceMonth?: string, customStart?: string, customEnd?: string }} [options]
 */
export function getDrePeriod({ preset = "mes", referenceMonth, customStart, customEnd } = {}) {
  const fallback = new Date();
  const match = String(referenceMonth || "").match(/^(\d{4})-(\d{2})$/);
  const year = match ? Number(match[1]) : fallback.getFullYear();
  const monthIndex = match ? Number(match[2]) - 1 : fallback.getMonth();

  if (preset === "personalizado") {
    return {
      start: customStart || isoDate(year, monthIndex, 1),
      end: customEnd || isoDate(year, monthIndex, endOfMonth(year, monthIndex)),
    };
  }

  if (preset === "trimestre") {
    const startMonth = Math.floor(monthIndex / 3) * 3;
    const endMonth = startMonth + 2;
    return {
      start: isoDate(year, startMonth, 1),
      end: isoDate(year, endMonth, endOfMonth(year, endMonth)),
    };
  }

  if (preset === "semestre") {
    const startMonth = monthIndex < 6 ? 0 : 6;
    const endMonth = startMonth + 5;
    return {
      start: isoDate(year, startMonth, 1),
      end: isoDate(year, endMonth, endOfMonth(year, endMonth)),
    };
  }

  if (preset === "ano") {
    return { start: `${year}-01-01`, end: `${year}-12-31` };
  }

  return {
    start: isoDate(year, monthIndex, 1),
    end: isoDate(year, monthIndex, endOfMonth(year, monthIndex)),
  };
}

export function formatDrePeriod(period) {
  const format = (value) => {
    const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? `${match[3]}/${match[2]}/${match[1]}` : value || "—";
  };
  return `${format(period?.start)} a ${format(period?.end)}`;
}

export function isCashLedgerRecord(item) {
  const nature = item?.natureza || "";
  if (["entrada_avulsa", "saida_avulsa"].includes(nature)) return true;
  const observations = String(item?.observacoes || "");
  return item?.status_pagamento === "pago"
    && ["conta_receber", "conta_pagar"].includes(nature)
    && !observations.includes("[CAIXA_BAIXA_SEPARADA]");
}

export function resolveDreClassification(item) {
  const explicit = item?.dre_classificacao;
  if (explicit && explicit !== "automatico") return explicit;
  return item?.tipo_movimento === "saida" ? "despesa_operacional" : "receita_bruta";
}

function itemDate(item, mode) {
  const raw = mode === "previsto"
    ? item?.data_vencimento
    : (item?.data_pagamento || item?.created_date);
  return raw ? String(raw).slice(0, 10) : "";
}

/**
 * @param {any[]} items
 * @param {{ mode?: string, period?: { start?: string, end?: string }, includePaidAccounts?: boolean }} [options]
 */
export function selectDreItems(items, { mode = "realizado", period, includePaidAccounts = false } = {}) {
  return (items || []).filter((item) => {
    if (resolveDreClassification(item) === "nao_considerar") return false;
    if (mode === "realizado") {
      const realizedRecord = includePaidAccounts
        ? ["conta_receber", "conta_pagar"].includes(item.natureza)
        : isCashLedgerRecord(item);
      if (item.status_pagamento !== "pago" || !realizedRecord) return false;
    } else {
      if (!["conta_receber", "conta_pagar"].includes(item.natureza)) return false;
      if (item.status_pagamento === "cancelado") return false;
    }
    const date = itemDate(item, mode);
    if (!date || !period?.start || !period?.end) return false;
    return date >= period.start && date <= period.end;
  });
}

function signedValue(item, classification) {
  const amount = Number(item?.total_previsto || 0);
  const isEntry = item?.tipo_movimento !== "saida";
  const revenueClass = ["receita_bruta", "outra_receita"].includes(classification);
  if (revenueClass) return isEntry ? amount : -amount;
  return isEntry ? -amount : amount;
}

function addBreakdown(target, item, value) {
  const label = String(item?.categoria || "Sem categoria").trim() || "Sem categoria";
  target[label] = (target[label] || 0) + value;
}

export function calculateDre(items) {
  const values = {
    receita_bruta: 0,
    deducao_receita: 0,
    custo_direto: 0,
    despesa_operacional: 0,
    outra_receita: 0,
    outra_despesa: 0,
  };
  const breakdown = {
    deducao_receita: {},
    custo_direto: {},
    despesa_operacional: {},
    outra_receita: {},
    outra_despesa: {},
  };

  (items || []).forEach((item) => {
    const classification = resolveDreClassification(item);
    if (!(classification in values)) return;
    const value = signedValue(item, classification);
    values[classification] += value;
    if (breakdown[classification]) addBreakdown(breakdown[classification], item, value);
  });

  const receitaLiquida = values.receita_bruta - values.deducao_receita;
  const lucroBruto = receitaLiquida - values.custo_direto;
  const resultadoOperacional = lucroBruto - values.despesa_operacional;
  const resultadoFinal = resultadoOperacional + values.outra_receita - values.outra_despesa;
  const margemLiquida = receitaLiquida !== 0 ? (resultadoFinal / receitaLiquida) * 100 : 0;

  return {
    ...values,
    receita_liquida: receitaLiquida,
    lucro_bruto: lucroBruto,
    resultado_operacional: resultadoOperacional,
    resultado_final: resultadoFinal,
    margem_liquida: margemLiquida,
    breakdown,
  };
}

export function dreBreakdownRows(map) {
  return Object.entries(map || {})
    .filter(([, value]) => Math.abs(Number(value || 0)) > 0.0001)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
}
