// @ts-nocheck
/**
 * exportRelatorioPDF.js
 * Gera PDFs profissionais a partir das respostas da Central IA.
 * Usa window.open() + CSS para impressão — sem dependências de canvas.
 */

function markdownToHTML(md) {
  if (!md) return "";
  return md
    // Headers
    .replace(/^### (.+)$/gm, "<h3>$1</h3>")
    .replace(/^## (.+)$/gm, "<h2>$1</h2>")
    .replace(/^# (.+)$/gm, "<h1>$1</h1>")
    // Bold/italic
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    // Markdown tables
    .replace(/\|(.+)\|\n\|[-| ]+\|\n((?:\|.+\|\n?)*)/g, (match, header, rows) => {
      const ths = header.split("|").filter(Boolean).map(h => `<th>${h.trim()}</th>`).join("");
      const trs = rows.trim().split("\n").map(row => {
        const tds = row.split("|").filter(Boolean).map(d => `<td>${d.trim()}</td>`).join("");
        return `<tr>${tds}</tr>`;
      }).join("");
      return `<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
    })
    // Unordered lists
    .replace(/^[-*] (.+)$/gm, "<li>$1</li>")
    .replace(/(<li>.*<\/li>)/s, "<ul>$1</ul>")
    // Ordered lists
    .replace(/^\d+\. (.+)$/gm, "<li>$1</li>")
    // Horizontal rules
    .replace(/^---$/gm, "<hr>")
    // Line breaks
    .replace(/\n\n/g, "</p><p>")
    .replace(/\n/g, "<br>");
}

export function exportRelatorioPDF(content, titulo = "Relatório Central IA", subtitulo = "") {
  if (!content || content.trim().length < 10) {
    alert("Não há conteúdo suficiente para gerar o relatório.");
    return;
  }

  const today = new Date().toLocaleDateString("pt-BR", {
    day: "2-digit", month: "long", year: "numeric",
  });
  const htmlContent = markdownToHTML(content);

  const win = window.open("", "_blank");
  if (!win) {
    alert("Permita pop-ups para baixar o PDF.");
    return;
  }

  win.document.write(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <title>${titulo}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: 'Arial', sans-serif;
      color: #1a1a2e;
      background: #fff;
    }
    /* Cover */
    .cover {
      background: linear-gradient(135deg, #d6167a 0%, #7c3aed 100%);
      color: white;
      padding: 60px 50px 50px;
      min-height: 220px;
      page-break-after: always;
    }
    .cover .brand { font-size: 13px; font-weight: 600; letter-spacing: 3px; text-transform: uppercase; opacity: 0.8; margin-bottom: 24px; }
    .cover h1 { font-size: 32px; font-weight: 800; line-height: 1.2; margin-bottom: 12px; }
    .cover .subtitle { font-size: 16px; opacity: 0.85; margin-bottom: 32px; }
    .cover .meta { font-size: 12px; opacity: 0.7; border-top: 1px solid rgba(255,255,255,0.3); padding-top: 16px; }
    /* Content */
    .content { padding: 48px 50px; max-width: 800px; margin: 0 auto; }
    h1 { font-size: 22px; font-weight: 800; color: #1a1a2e; margin: 28px 0 12px; border-bottom: 2px solid #d6167a; padding-bottom: 8px; }
    h2 { font-size: 17px; font-weight: 700; color: #2d1b69; margin: 22px 0 8px; }
    h3 { font-size: 14px; font-weight: 600; color: #4a4a6a; margin: 16px 0 6px; }
    p { font-size: 13px; line-height: 1.7; color: #333; margin: 8px 0; }
    ul, ol { padding-left: 20px; margin: 8px 0; }
    li { font-size: 13px; line-height: 1.7; color: #333; margin: 3px 0; }
    strong { font-weight: 700; color: #1a1a2e; }
    em { font-style: italic; }
    hr { border: none; border-top: 1px solid #e5e7eb; margin: 20px 0; }
    /* Tables */
    table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 12px; }
    th { background: #f3f0ff; color: #2d1b69; font-weight: 700; padding: 10px 12px; text-align: left; border: 1px solid #e0d9ff; }
    td { padding: 9px 12px; border: 1px solid #e9e9f0; color: #333; }
    tr:nth-child(even) td { background: #fafafa; }
    /* Print */
    @media print {
      .cover { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      th { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      body { print-color-adjust: exact; }
    }
    .footer { margin-top: 48px; padding-top: 16px; border-top: 1px solid #e5e7eb; font-size: 11px; color: #9ca3af; text-align: center; }
  </style>
</head>
<body>
  <div class="cover">
    <div class="brand">Next Agência Digital</div>
    <h1>${titulo}</h1>
    ${subtitulo ? `<div class="subtitle">${subtitulo}</div>` : ""}
    <div class="meta">Gerado em: ${today} &nbsp;|&nbsp; Central IA — Next OS</div>
  </div>
  <div class="content">
    <p>${htmlContent}</p>
    <div class="footer">Relatório gerado automaticamente pela Central IA · Next Agência Digital</div>
  </div>
  <script>
    window.onload = function () {
      setTimeout(function () { window.print(); }, 300);
    };
  </script>
</body>
</html>`);
  win.document.close();
}