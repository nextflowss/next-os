import { previewPdfHtml } from "@/services/pdf/pdfDownload";

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatCurrency(value) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(Number(value || 0));
}

function formatDateBR(value) {
  if (!value) return "—";
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleDateString("pt-BR");
}

function formatTimeBR(value) {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function formatCashDateTime(item) {
  const date = formatDateBR(item.data_pagamento || item.data_vencimento || item.created_date);
  const time = formatTimeBR(item.created_date || item.updated_date);
  return time ? `${date} ${time}` : date;
}

function splitFinancialLabel(label) {
  const text = String(label || "").trim();
  const divider = text.indexOf(" | ");
  if (divider < 0) return { code: text, detail: "" };
  return {
    code: text.slice(0, divider).trim(),
    detail: text.slice(divider + 3).trim(),
  };
}

function statusLabel(status) {
  return ({
    pendente: "Pendente",
    parcial: "Parcial",
    atrasado: "Atrasado",
    pago: "Baixado",
    cancelado: "Cancelado",
  })[status] || status || "Pendente";
}

function viewTitle(view) {
  if (view === "caixa") return "Relatório de Caixa";
  if (view === "pagar") return "Relatório de Contas a Pagar";
  return "Relatório de Contas a Receber";
}

function originLabel(item, contratos, projetos) {
  const projeto = projetos.find((record) => record.id === item.projeto_id);
  const contrato = contratos.find((record) => record.id === item.contrato_id);
  return projeto?.nome_projeto || contrato?.nome_contrato || item.categoria || item.origem_lancamento || "—";
}

function favoredLabel(item, clientes) {
  const cliente = clientes.find((record) => record.id === item.cliente_id);
  return item.favorecido || cliente?.nome || "—";
}

function buildSummary(view, items) {
  const entradas = items
    .filter((item) => item.tipo_movimento === "entrada")
    .reduce((sum, item) => sum + Number(item.total_previsto || 0), 0);
  const saidas = items
    .filter((item) => item.tipo_movimento === "saida")
    .reduce((sum, item) => sum + Number(item.total_previsto || 0), 0);
  const total = items.reduce((sum, item) => {
    if (view === "caixa") return sum + Number(item.total_previsto || 0);
    const original = Math.max(0, Number(item.total_previsto || 0));
    const settled = Math.min(original, Math.max(0, Number(item.total_baixado || (item.status_pagamento === "pago" ? original : 0))));
    const hasStored = item?.saldo_aberto !== undefined && item?.saldo_aberto !== null && item?.saldo_aberto !== "";
    const stored = Number(item.saldo_aberto);
    const balance = hasStored && Number.isFinite(stored) ? Math.max(0, stored) : Math.max(0, original - settled);
    return sum + (item.status_pagamento === "pago" ? original : balance);
  }, 0);

  if (view === "caixa") {
    return [
      ["Entradas", formatCurrency(entradas)],
      ["Saídas", formatCurrency(saidas)],
      ["Saldo do filtro", formatCurrency(entradas - saidas)],
      ["Movimentos", String(items.length)],
    ];
  }
  return [
    [view === "pagar" ? "Total selecionado" : "Total selecionado", formatCurrency(total)],
    ["Lançamentos", String(items.length)],
  ];
}

export async function exportFinanceiroPDF({
  view,
  items,
  clientes = [],
  contratos = [],
  projetos = [],
  filterLabel = "Todos",
  company = {},
}) {
  const title = viewTitle(view);
  const generatedAt = new Date().toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });
  const summary = buildSummary(view, items);
  const companyData = /** @type {any} */ (company || {});
  const companyName = String(companyData.nome_fantasia || companyData.razao_social || companyData.nome || "Empresa").trim();
  const companyLogoUrl = String(companyData.logo_url || "").trim();
  const companyBrand = companyLogoUrl
    ? `<img src="${escapeHtml(companyLogoUrl)}" alt="${escapeHtml(companyName)}" class="logo" />`
    : `<div class="company-wordmark">${escapeHtml(companyName)}</div>`;

  const rows = items.map((item) => {
    const label = splitFinancialLabel(item.registro_financeiro);
    const launch = `${escapeHtml(label.code)}${label.detail ? `<br/><span class="muted">${escapeHtml(label.detail)}</span>` : ""}<br/><span class="muted">${escapeHtml(favoredLabel(item, clientes))}</span>`;
    const movement = item.tipo_movimento === "saida" ? "Saída" : "Entrada";
    const dateValue = view === "caixa" ? formatCashDateTime(item) : formatDateBR(item.data_vencimento);
    if (view === "caixa") {
      return `<tr>
        <td>${escapeHtml(movement)}</td>
        <td>${launch}</td>
        <td>${escapeHtml(originLabel(item, contratos, projetos))}</td>
        <td class="money">${escapeHtml(formatCurrency(item.total_previsto))}</td>
        <td class="nowrap">${escapeHtml(dateValue)}</td>
      </tr>`;
    }
    return `<tr>
      <td>${launch}</td>
      <td>${escapeHtml(originLabel(item, contratos, projetos))}</td>
      <td class="money">${escapeHtml(formatCurrency(item.total_previsto))}${Number(item.total_baixado || 0) > 0 && item.status_pagamento !== "pago" ? `<br/><span class="muted">Baixado ${escapeHtml(formatCurrency(item.total_baixado))} · saldo ${escapeHtml(formatCurrency(item.saldo_aberto ?? (Number(item.total_previsto || 0) - Number(item.total_baixado || 0))))}</span>` : ""}</td>
      <td class="nowrap">${escapeHtml(dateValue)}</td>
      <td>${escapeHtml(statusLabel(item.status_pagamento))}</td>
    </tr>`;
  }).join("");

  const headers = view === "caixa"
    ? "<th>Movimento</th><th>Lançamento</th><th>Origem</th><th>Valor</th><th>Data / hora</th>"
    : "<th>Lançamento</th><th>Origem</th><th>Valor</th><th>Vencimento</th><th>Status</th>";

  const summaryCards = summary.map(([label, value]) => `
    <div class="summary-card" data-pdf-block>
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(value)}</strong>
    </div>`).join("");

  return previewPdfHtml({
    title: `${title} - ${filterLabel}`,
    html: `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  *{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#111827;background:#fff;margin:0;padding:30px;font-size:11px}
  .top{display:flex;align-items:flex-start;justify-content:space-between;border-bottom:2px solid #0f172a;padding-bottom:16px;margin-bottom:18px}
  .logo{height:34px;max-width:140px;object-fit:contain;object-position:left center}.company-wordmark{max-width:230px;font-size:18px;font-weight:800;line-height:1.1}.meta{text-align:right;color:#6b7280;font-size:10px;line-height:1.5}
  h1{font-size:22px;margin:0 0 4px}.subtitle{color:#6b7280;font-size:11px}.filter{display:inline-block;margin-top:8px;padding:5px 9px;border:1px solid #d1d5db;border-radius:999px;font-weight:700}
  .summary{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:16px 0}.summary-card{border:1px solid #e5e7eb;border-radius:10px;padding:10px}.summary-card span{display:block;color:#6b7280;font-size:9px;text-transform:uppercase;letter-spacing:.06em}.summary-card strong{display:block;margin-top:4px;font-size:14px}
  table{width:100%;border-collapse:collapse;margin-top:14px}thead{display:table-header-group}th{background:#f3f4f6;text-align:left;font-size:9px;text-transform:uppercase;letter-spacing:.05em;color:#4b5563;padding:8px;border-bottom:1px solid #d1d5db}td{padding:8px;border-bottom:1px solid #e5e7eb;vertical-align:top;line-height:1.35}.money{font-weight:700}.nowrap{white-space:nowrap}.muted{color:#6b7280;font-size:9px}.empty{text-align:center;padding:28px;color:#6b7280}.footer{margin-top:18px;padding-top:10px;border-top:1px solid #e5e7eb;color:#9ca3af;font-size:9px;text-align:center}
</style>
</head>
<body>
  <div class="top" data-pdf-block>
    <div>
      ${companyBrand}
      <h1>${escapeHtml(title)}</h1>
      <div class="subtitle">Histórico financeiro de ${escapeHtml(companyName)}</div>
      <div class="filter">Filtro: ${escapeHtml(filterLabel)}</div>
    </div>
    <div class="meta">Gerado em<br/><strong>${escapeHtml(generatedAt)}</strong></div>
  </div>
  <div class="summary">${summaryCards}</div>
  <table data-pdf-block data-pdf-split>
    <thead><tr>${headers}</tr></thead>
    <tbody>${rows || `<tr><td class="empty" colspan="${view === "caixa" ? 5 : 5}">Nenhum lançamento encontrado para este filtro.</td></tr>`}</tbody>
  </table>
  <div class="footer" data-pdf-footer>${escapeHtml(companyName)} · Relatório financeiro gerado a partir dos registros do sistema.</div>
</body>
</html>`,
  });
}
