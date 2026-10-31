// @ts-nocheck
import { previewPdfHtml } from "@/services/pdf/pdfDownload";
import { normalizeAIContent } from "@/services/ai/aiResponse";
/**
 * exportRelatorioPDF.js
 * Gera PDF profissional a partir das respostas da Central IA.
 * Layout compacto — conteúdo começa na página 1, sem folha de rosto separada.
 * Paleta: preto #111111, magenta #FF00C8, ciano #00E5E5, fundo branco.
 */

// ─── Markdown → HTML ──────────────────────────────────────────────────────────

function markdownToHTML(md) {
  if (!md) return "";
  const escaped = String(md)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
  return escaped
    .replace(/^### (.+)$/gm, '<h3 data-pdf-block data-pdf-break-gutter="10" data-pdf-keep-with-next data-pdf-keep-with-next-lines="4">$1</h3>')
    .replace(/^## (.+)$/gm, '<h2 data-pdf-block data-pdf-break-gutter="12" data-pdf-keep-with-next data-pdf-keep-with-next-lines="5">$1</h2>')
    .replace(/^# (.+)$/gm, '<h1 data-pdf-block data-pdf-break-gutter="12" data-pdf-keep-with-next data-pdf-keep-with-next-lines="5">$1</h1>')
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/\|(.+)\|\n\|[-| :]+\|\n((?:\|.+\|\n?)*)/g, (_match, header, rows) => {
      const ths = header.split("|").filter(Boolean).map(h => `<th>${h.trim()}</th>`).join("");
      const trs = rows.trim().split("\n").map(row => {
        const tds = row.split("|").filter(Boolean).map(d => `<td>${d.trim()}</td>`).join("");
        return `<tr>${tds}</tr>`;
      }).join("");
      return `<table data-pdf-block data-pdf-split><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
    })
    .replace(/^[-*] (.+)$/gm, "<li>$1</li>")
    .replace(/(<li>[\s\S]*?<\/li>)/g, '<ul data-pdf-block data-pdf-split>$1</ul>')
    .replace(/^\d+\. (.+)$/gm, '<li data-pdf-block>$1</li>')
    .replace(/^---$/gm, "<hr>")
    .replace(/\n\n/g, "</p><p>")
    .replace(/\n/g, "<br>");
}

// ─── CSS ──────────────────────────────────────────────────────────────────────

const CSS = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: Arial, sans-serif; color: #111111; background: #fff; font-size: 13px; }

  /* ── Cabeçalho compacto — sem page-break, sem 100vh ── */
  .doc-header {
    padding: 20px 48px 0;
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    border-bottom: 3px solid #111111;
    padding-bottom: 14px;
  }
  .doc-header .brand-block {}
  .doc-header .brand-name {
    font-size: 20px; font-weight: 900; letter-spacing: -0.5px; color: #111111;
  }
  .doc-header .brand-name span { color: #FF00C8; }
  .doc-header .brand-sub {
    font-size: 10px; color: #555555; letter-spacing: 2px; text-transform: uppercase; margin-top: 2px;
  }
  .doc-header .doc-date {
    font-size: 11px; color: #555555; text-align: right;
  }
  .accent-bar {
    height: 3px;
    background: linear-gradient(90deg, #FF00C8 0%, #00E5E5 100%);
    margin: 0 48px;
  }

  /* ── Título do relatório ── */
  .doc-title-section {
    padding: 24px 48px 0;
  }
  .doc-title-section h1 {
    font-size: 22px; font-weight: 900; color: #111111; line-height: 1.2; margin-bottom: 4px;
  }
  .doc-title-section .doc-subtitle {
    font-size: 12px; color: #555555;
  }
  .title-divider {
    margin: 16px 48px 0;
    border: none; border-top: 1px solid #E5E5E5;
  }

  /* ── Conteúdo ── */
  .content { padding: 18px 44px 34px; }
  h1 { font-size: 16px; font-weight: 800; color: #111111; margin: 17px 0 7px; border-left: 3px solid #FF00C8; padding-left: 10px; }
  h2 { font-size: 14px; font-weight: 750; color: #111111; margin: 15px 0 6px; }
  h3 { font-size: 13px; font-weight: 650; color: #333333; margin: 12px 0 4px; }
  p { font-size: 12.5px; line-height: 1.58; color: #333333; margin: 5px 0; widows: 3; orphans: 3; }
  ul, ol { padding-left: 18px; margin: 5px 0 8px; }
  li { font-size: 12.5px; line-height: 1.58; color: #333333; margin: 2px 0; }
  strong { font-weight: 700; color: #111111; }
  em { font-style: italic; color: #444444; }
  hr { border: none; border-top: 1px solid #E5E5E5; margin: 16px 0; }

  /* ── Tabelas ── */
  table { width: 100%; border-collapse: collapse; margin: 11px 0 14px; font-size: 11.5px; page-break-inside: auto; }
  thead { background: #111111; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  tr { break-inside: avoid; }
  th { background: #111111; color: #FFFFFF; font-weight: 700; padding: 8px 10px; text-align: left; font-size: 10px; letter-spacing: 0.45px; text-transform: uppercase; vertical-align: middle; }
  td { padding: 7px 10px; border-bottom: 1px solid #E5E5E5; color: #333333; vertical-align: middle; line-height: 1.4; }
  tr:nth-child(even) td { background: #F5F5F7; }
  tr:hover td { background: #F0F0F5; }

  /* ── Rodapé ── */
  .doc-footer {
    margin-top: 40px; padding: 14px 48px;
    border-top: 2px solid #111111;
    display: flex; justify-content: space-between; align-items: center;
    font-size: 10px; color: #555555;
  }
  .doc-footer .footer-brand { font-weight: 700; color: #111111; }
  .doc-footer .footer-accent { color: #FF00C8; }

  @media print {
    thead, .doc-header, .accent-bar {
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .content { padding-top: 16px; }
  }
`;

// ─── Export ───────────────────────────────────────────────────────────────────

export async function exportRelatorioPDF(content, titulo = "Relatório Central IA", subtitulo = "", branding = {}) {
  const normalizedContent = normalizeAIContent(content);
  if (typeof normalizedContent !== "string" || normalizedContent.trim().length < 10) {
    alert("Não há conteúdo suficiente para gerar o relatório.");
    return;
  }

  const today = new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
  const htmlContent = markdownToHTML(normalizedContent);
  const safeTitle = String(titulo).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character]);
  const safeSubtitle = String(subtitulo || "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character]);
  const companyName = String(branding?.nome_fantasia || branding?.razao_social || branding?.nome || "Empresa").trim();
  const companyLogoUrl = String(branding?.logo_url || "").trim();
  const safeCompanyName = companyName.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character]);
  const safeLogoUrl = companyLogoUrl.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character]);
  const companyBrand = safeLogoUrl
    ? `<img src="${safeLogoUrl}" alt="${safeCompanyName}" style="height: 32px; max-width: 160px; object-fit: contain; object-position: left center; margin-bottom: 8px;">`
    : `<div style="font-size:18px;font-weight:800;line-height:1.1;margin-bottom:8px">${safeCompanyName}</div>`;

  return previewPdfHtml({ title: titulo, html: `
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <title>${safeTitle}</title>
  <style>${CSS}</style>
</head>
<body>

  <!-- Cabeçalho compacto (NÃO ocupa página inteira) -->
  <div class="doc-header" data-pdf-block>
    <div class="brand-block">
      ${companyBrand}
      <div style="font-size: 11px; color: #555555; letter-spacing: 2px; text-transform: uppercase; margin-top: 4px;">Central IA · ${safeCompanyName}</div>
    </div>
    <div class="doc-date">Gerado em: ${today}</div>
  </div>
  <div class="accent-bar"></div>

  <!-- Título do relatório — ainda na página 1 -->
  <div class="doc-title-section" data-pdf-block>
    <h1 style="border:none;padding:0;margin-bottom:4px;font-size:20px">${safeTitle}</h1>
    ${safeSubtitle ? `<div class="doc-subtitle">${safeSubtitle}</div>` : ""}
  </div>
  <hr class="title-divider">

  <!-- Conteúdo principal -->
  <div class="content" data-pdf-block>
    ${htmlContent}
  </div>

  <!-- Rodapé -->
  <div class="doc-footer" data-pdf-footer>
    <div><span class="footer-brand">${safeCompanyName}</span> · Relatório gerado automaticamente pela <span class="footer-accent">Central IA</span></div>
    <div>${today}</div>
  </div>

</body>
</html>` });
}
