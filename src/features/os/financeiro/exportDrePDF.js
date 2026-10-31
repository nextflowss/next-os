import { previewPdfHtml } from "@/services/pdf/pdfDownload";
import { dreBreakdownRows, formatDrePeriod } from "@/features/os/financeiro/dre";

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function money(value) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(value || 0));
}

function line(label, value, strong = false, negative = false) {
  return `<tr class="${strong ? "strong" : ""}"><td>${esc(label)}</td><td class="money ${negative ? "negative" : ""}">${negative ? "- " : ""}${esc(money(Math.abs(value)))}</td></tr>`;
}

function detailRows(map, sign = "-") {
  return dreBreakdownRows(map).map(([label, value]) => `<tr class="detail"><td>${esc(label)}</td><td class="money">${sign === "-" ? "- " : "+ "}${esc(money(Math.abs(value)))}</td></tr>`).join("");
}

export function exportDrePDF({ dre, period, mode = "realizado", itemCount = 0, company = {} }) {
  const title = "DRE Gerencial";
  const modeLabel = mode === "previsto" ? "Previsto" : "Realizado";
  const companyData = /** @type {any} */ (company || {});
  const companyName = String(companyData.nome_fantasia || companyData.razao_social || companyData.nome || "Empresa").trim();
  const companyLogoUrl = String(companyData.logo_url || "").trim();
  const companyBrand = companyLogoUrl
    ? `<img src="${esc(companyLogoUrl)}" class="logo" alt="${esc(companyName)}"/>`
    : `<div class="company-wordmark">${esc(companyName)}</div>`;
  const rows = [
    line("Receita bruta", dre.receita_bruta, true),
    detailRows(dre.breakdown.deducao_receita, "-"),
    line("(-) Deduções / impostos sobre receita", dre.deducao_receita, false, true),
    line("(=) Receita líquida", dre.receita_liquida, true),
    detailRows(dre.breakdown.custo_direto, "-"),
    line("(-) Custos diretos", dre.custo_direto, false, true),
    line("(=) Lucro bruto", dre.lucro_bruto, true),
    detailRows(dre.breakdown.despesa_operacional, "-"),
    line("(-) Despesas operacionais", dre.despesa_operacional, false, true),
    line("(=) Resultado operacional", dre.resultado_operacional, true),
    detailRows(dre.breakdown.outra_receita, "+"),
    line("(+) Outras receitas", dre.outra_receita),
    detailRows(dre.breakdown.outra_despesa, "-"),
    line("(-) Outras despesas", dre.outra_despesa, false, true),
    line("(=) Lucro / prejuízo do período", dre.resultado_final, true),
  ].join("");

  return previewPdfHtml({
    title: `${title} - ${formatDrePeriod(period)}`,
    html: `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"/><title>${esc(title)}</title><style>
      *{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#111827;background:#fff;margin:0;padding:32px;font-size:11px}
      .header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #111827;padding-bottom:16px;margin-bottom:18px}.logo{height:34px;max-width:150px;object-fit:contain}.company-wordmark{max-width:240px;font-size:18px;font-weight:800;line-height:1.1}.meta{text-align:right;color:#6b7280;line-height:1.55}
      h1{font-size:24px;margin:10px 0 4px}.subtitle{color:#6b7280}.badges{display:flex;gap:8px;margin-top:10px}.badge{border:1px solid #d1d5db;border-radius:999px;padding:5px 9px;font-weight:700}
      .cards{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:16px 0}.card{border:1px solid #e5e7eb;border-radius:10px;padding:11px}.card span{display:block;color:#6b7280;font-size:9px;text-transform:uppercase;letter-spacing:.05em}.card strong{font-size:15px;display:block;margin-top:4px}.positive{color:#047857}.negative-text{color:#b91c1c}
      table{width:100%;border-collapse:collapse;margin-top:16px}td{padding:9px 10px;border-bottom:1px solid #e5e7eb}.money{text-align:right;white-space:nowrap}.strong td{font-weight:800;background:#f9fafb}.detail td:first-child{padding-left:28px;color:#6b7280;font-size:10px}.negative{color:#991b1b}
      .note{margin-top:18px;padding:12px;border:1px solid #fde68a;background:#fffbeb;border-radius:10px;color:#92400e;line-height:1.45}.footer{margin-top:18px;padding-top:10px;border-top:1px solid #e5e7eb;color:#9ca3af;font-size:9px;text-align:center}
    </style></head><body>
      <div class="header" data-pdf-block><div>${companyBrand}<h1>DRE Gerencial</h1><div class="subtitle">Demonstração gerencial do resultado de ${esc(companyName)}</div><div class="badges"><span class="badge">${esc(modeLabel)}</span><span class="badge">${esc(formatDrePeriod(period))}</span></div></div><div class="meta">Gerado em<br/><strong>${esc(new Date().toLocaleString("pt-BR"))}</strong><br/>${itemCount} lançamentos considerados</div></div>
      <div class="cards">
        <div class="card"><span>Receita líquida</span><strong>${esc(money(dre.receita_liquida))}</strong></div>
        <div class="card"><span>Lucro bruto</span><strong>${esc(money(dre.lucro_bruto))}</strong></div>
        <div class="card"><span>Resultado final</span><strong class="${dre.resultado_final >= 0 ? "positive" : "negative-text"}">${esc(money(dre.resultado_final))}</strong></div>
        <div class="card"><span>Margem líquida</span><strong>${esc(`${Number(dre.margem_liquida || 0).toFixed(1)}%`)}</strong></div>
      </div>
      <table data-pdf-block data-pdf-split><tbody>${rows}</tbody></table>
      <div class="note" data-pdf-block><strong>Relatório gerencial.</strong> O modo Realizado usa movimentos efetivamente registrados no Caixa; o modo Previsto usa contas a receber e a pagar pela data de vencimento. A classificação DRE de cada lançamento pode ser ajustada no cadastro financeiro.</div>
      <div class="footer" data-pdf-footer>${esc(companyName)} · DRE gerencial</div>
    </body></html>`,
  });
}
