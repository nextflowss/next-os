function cashLedgerRecord(item) {
  const nature = String(item?.natureza || "");
  if (["entrada_avulsa", "saida_avulsa"].includes(nature)) return item?.status_pagamento === "pago";
  const observations = String(item?.observacoes || "");
  return item?.status_pagamento === "pago"
    && ["conta_receber", "conta_pagar"].includes(nature)
    && !observations.includes("[CAIXA_BAIXA_SEPARADA]");
}

function paidAccountRecord(item) {
  return item?.status_pagamento === "pago" && ["conta_receber", "conta_pagar"].includes(String(item?.natureza || ""));
}

export function realizedFinancialItems(items, { hasCashAccess = false } = {}) {
  return (items || []).filter((item) => hasCashAccess ? cashLedgerRecord(item) : paidAccountRecord(item));
}

function labelMap(list, idField, labelField) {
  return new Map((list || []).map((item) => [String(item?.[idField] || ""), String(item?.[labelField] || item?.nome || item?.nome_fantasia || "").trim()]));
}

export function calculateProfitability(items, {
  dimension = "cliente",
  hasCashAccess = false,
  clientes = [],
  projetos = [],
  ciclos = [],
} = {}) {
  const clientNames = labelMap(clientes, "id", "nome");
  const projectNames = labelMap(projetos, "id", "nome_projeto");
  const cycleNames = labelMap(ciclos, "id", "nome_ciclo");
  const config = dimension === "projeto"
    ? { field: "projeto_id", labels: projectNames, fallback: "Projeto não vinculado" }
    : dimension === "ciclo"
      ? { field: "ciclo_mensal_id", labels: cycleNames, fallback: "Ciclo não vinculado" }
      : { field: "cliente_id", labels: clientNames, fallback: "Cliente não vinculado" };

  const groups = new Map();
  for (const item of realizedFinancialItems(items, { hasCashAccess })) {
    const id = String(item?.[config.field] || "").trim() || "__unlinked__";
    if (!groups.has(id)) groups.set(id, { id, label: config.labels.get(id) || config.fallback, receita: 0, custos: 0, resultado: 0, margem: 0, movimentos: 0 });
    const row = groups.get(id);
    const value = Number(item.total_previsto || 0);
    if (item.tipo_movimento === "saida") row.custos += value;
    else row.receita += value;
    row.movimentos += 1;
  }

  return [...groups.values()].map((row) => {
    const resultado = row.receita - row.custos;
    return {
      ...row,
      resultado,
      margem: row.receita > 0 ? (resultado / row.receita) * 100 : 0,
    };
  }).sort((a, b) => b.resultado - a.resultado);
}

export function profitabilityTotals(rows) {
  const receita = (rows || []).reduce((sum, row) => sum + Number(row.receita || 0), 0);
  const custos = (rows || []).reduce((sum, row) => sum + Number(row.custos || 0), 0);
  const resultado = receita - custos;
  return { receita, custos, resultado, margem: receita > 0 ? (resultado / receita) * 100 : 0 };
}

export function calculateManagerialBalance(items, { hasCashAccess = false, patrimonios = [] } = {}) {
  const rows = items || [];
  const paid = realizedFinancialItems(rows, { hasCashAccess });
  const caixa = paid.reduce((sum, item) => sum + (item.tipo_movimento === "saida" ? -1 : 1) * Number(item.total_previsto || 0), 0);
  const openBalance = (item) => {
    const total = Math.max(0, Number(item?.total_previsto || 0));
    const settled = Math.min(total, Math.max(0, Number(item?.total_baixado || (item?.status_pagamento === "pago" ? total : 0))));
    const hasStored = item?.saldo_aberto !== undefined && item?.saldo_aberto !== null && item?.saldo_aberto !== "";
    const stored = Number(item?.saldo_aberto);
    return hasStored && Number.isFinite(stored) ? Math.max(0, stored) : Math.max(0, total - settled);
  };
  const contasReceber = rows.filter((item) => item.natureza === "conta_receber" && !["pago", "cancelado"].includes(item.status_pagamento))
    .reduce((sum, item) => sum + openBalance(item), 0);
  const contasPagar = rows.filter((item) => item.natureza === "conta_pagar" && !["pago", "cancelado"].includes(item.status_pagamento))
    .reduce((sum, item) => sum + openBalance(item), 0);
  const imobilizado = (patrimonios || [])
    .filter((item) => item?.arquivado !== true && item?.status === "ativo")
    .reduce((sum, item) => {
      const acquisition = Number(item?.valor_aquisicao || 0);
      const depreciation = Math.max(0, Number(item?.depreciacao_acumulada || 0));
      const residual = Math.max(0, Number(item?.valor_residual || 0));
      return sum + Math.max(residual, acquisition - depreciation, 0);
    }, 0);
  const ativoTotal = caixa + contasReceber + imobilizado;
  const passivoTotal = contasPagar;
  const patrimonioLiquido = ativoTotal - passivoTotal;
  return {
    caixa,
    contas_receber: contasReceber,
    imobilizado,
    ativo_total: ativoTotal,
    contas_pagar: contasPagar,
    passivo_total: passivoTotal,
    patrimonio_liquido: patrimonioLiquido,
  };
}
