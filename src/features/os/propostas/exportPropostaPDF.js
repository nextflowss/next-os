// @ts-nocheck
/**
 * Exportador de Proposta Comercial IA — Next Agência.
 * Gera PDF personalizado com logo e paleta da marca.
 */

const NEXT_LOGO_URL = "https://media.base44.com/images/public/69caf8088ce80d700995055d/bafa0e69f_15.png";

function escapeHTML(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function markdownToHTML(md = "") {
  let html = escapeHTML(md);

  html = html
    .replace(/^### (.+)$/gm, "<h3>$1</h3>")
    .replace(/^## (.+)$/gm, "<h2>$1</h2>")
    .replace(/^# (.+)$/gm, "<h1>$1</h1>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/^---$/gm, "<hr>");

  html = html.replace(/\|(.+)\|\n\|[-| :]+\|\n((?:\|.+\|\n?)*)/g, (_match, header, rows) => {
    const ths = header.split("|").filter(Boolean).map((h) => `<th>${h.trim()}</th>`).join("");
    const trs = rows.trim().split("\n").filter(Boolean).map((row) => {
      const tds = row.split("|").filter(Boolean).map((d) => `<td>${d.trim()}</td>`).join("");
      return `<tr>${tds}</tr>`;
    }).join("");
    return `<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
  });

  const lines = html.split("\n");
  let out = "";
  let inList = false;
  for (const line of lines) {
    const bullet = line.match(/^[-*]\s+(.+)$/);
    const numbered = line.match(/^\d+\.\s+(.+)$/);
    if (bullet || numbered) {
      if (!inList) { out += "<ul>"; inList = true; }
      out += `<li>${bullet ? bullet[1] : numbered[1]}</li>`;
      continue;
    }
    if (inList) { out += "</ul>"; inList = false; }
    if (/^<h[123]>|^<hr>|^<table/.test(line.trim())) {
      out += line;
    } else if (line.trim()) {
      out += `<p>${line}</p>`;
    }
  }
  if (inList) out += "</ul>";
  return out;
}

function extractTitle(content = "") {
  const h1 = content.match(/^#\s+(.+)$/m);
  if (h1?.[1]) return h1[1].trim();
  const h2 = content.match(/^##\s+(.+)$/m);
  if (h2?.[1]) return h2[1].trim();
  return "Proposta Comercial";
}

export function isProposalContent(content = "") {
  const text = String(content || "").toLowerCase();
  // Must have a clear proposal header marker
  const hasHeader =
    /^#\s+proposta\s+comercial/im.test(content) ||
    /^##\s+proposta\s+comercial/im.test(content);
  if (!hasHeader) return false;
  // Must have at least 3 distinct structural sections of a final proposal
  const sectionSignals = [
    "apresentação",
    "diagnóstico",
    "contexto do cliente",
    "objetivo da proposta",
    "solução recomendada",
    "escopo",
    "metodologia",
    "cronograma",
    "investimento",
    "condições comerciais",
    "forma de pagamento",
    "validade da proposta",
    "próximos passos",
    "encerramento",
    "serviços inclusos",
    "plano recomendado",
  ];
  const matched = sectionSignals.filter((s) => text.includes(s));
  return matched.length >= 3;
}

const CSS = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111111; background: #ffffff; font-size: 13px; }
  .page { width: 100%; }
  .cover {
    min-height: 180px;
    padding: 34px 48px 28px;
    background: linear-gradient(135deg, #09090B 0%, #17121d 48%, #2a0825 100%);
    color: #ffffff;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .topbar { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; }
  .logo { height: 38px; object-fit: contain; margin-bottom: 14px; }
  .tag { font-size: 10px; letter-spacing: 2.4px; text-transform: uppercase; color: rgba(255,255,255,0.72); }
  .date { font-size: 11px; color: rgba(255,255,255,0.72); text-align: right; white-space: nowrap; }
  .cover h1 { margin-top: 28px; max-width: 640px; font-size: 30px; line-height: 1.05; font-weight: 900; letter-spacing: -0.8px; }
  .cover p { margin-top: 10px; max-width: 620px; color: rgba(255,255,255,0.78); font-size: 13px; line-height: 1.6; }
  .accent { height: 5px; background: linear-gradient(90deg, #FF00C8 0%, #00E5E5 100%); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .content { padding: 28px 48px 42px; }
  h1 { font-size: 22px; line-height: 1.2; font-weight: 900; margin: 22px 0 12px; color: #111111; }
  h2 { font-size: 17px; line-height: 1.25; font-weight: 850; margin: 24px 0 10px; padding-left: 12px; border-left: 4px solid #FF00C8; color: #111111; break-after: avoid; }
  h3 { font-size: 14px; line-height: 1.3; font-weight: 800; margin: 16px 0 6px; color: #24202a; }
  p { font-size: 13px; line-height: 1.68; color: #33313a; margin: 6px 0; }
  strong { color: #111111; font-weight: 800; }
  em { color: #444; }
  ul { padding-left: 18px; margin: 8px 0 12px; }
  li { font-size: 13px; line-height: 1.65; color: #33313a; margin: 3px 0; }
  table { width: 100%; border-collapse: collapse; margin: 14px 0 18px; font-size: 12px; page-break-inside: avoid; }
  thead { background: #111111; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  th { background: #111111; color: #ffffff; padding: 9px 10px; text-align: left; font-size: 10.5px; text-transform: uppercase; letter-spacing: .4px; }
  td { padding: 8px 10px; border-bottom: 1px solid #E7E7EA; color: #33313a; vertical-align: top; }
  tr:nth-child(even) td { background: #F7F7FA; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  hr { border: none; border-top: 1px solid #E7E7EA; margin: 18px 0; }
  .signature { margin-top: 32px; padding: 18px 20px; border: 1px solid #E7E7EA; border-radius: 18px; background: #FAFAFC; page-break-inside: avoid; }
  .signature strong { color: #FF00C8; }
  .footer { margin-top: 34px; padding-top: 14px; border-top: 2px solid #111111; display: flex; justify-content: space-between; gap: 24px; font-size: 10px; color: #666; }
  .footer b { color: #111111; }
  @media print {
    @page { margin: 0.45in; }
    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
`;

export function exportPropostaPDF(content, titulo = "Proposta Comercial") {
  if (!isProposalContent(content)) {
    alert("Essa mensagem ainda não parece uma proposta comercial final. Peça para a IA gerar a proposta final antes de exportar.");
    return;
  }

  const finalTitle = titulo || extractTitle(content);
  const today = new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
  const htmlContent = markdownToHTML(content);
  const win = window.open("", "_blank");
  if (!win) { alert("Permita pop-ups para gerar o PDF da proposta."); return; }

  win.document.write(`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${escapeHTML(finalTitle)}</title>
  <style>${CSS}</style>
</head>
<body>
  <div class="page">
    <section class="cover">
      <div class="topbar">
        <div>
          <img class="logo" src="${NEXT_LOGO_URL}" alt="Next Agência" />
          <div class="tag">Marketing · Sistemas · IA · Design · Impressos</div>
        </div>
        <div class="date">Gerado em<br><strong style="color:#fff">${today}</strong></div>
      </div>
      <h1>${escapeHTML(finalTitle)}</h1>
      <p>Documento personalizado pela Next Agência para apresentar estratégia, escopo, entregáveis, investimento e próximos passos.</p>
    </section>
    <div class="accent"></div>
    <main class="content">
      ${htmlContent}
      <div class="signature">
        <p><strong>NEXT.</strong> Agência de Marketing, Desenvolvimento, IA, Design e Impressos.</p>
        <p>Proposta gerada com apoio do Assistente de Propostas IA da Next OS.</p>
      </div>
      <div class="footer">
        <div><b>NEXT.</b> Proposta Comercial</div>
        <div>${today}</div>
      </div>
    </main>
  </div>
  <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 450); };</script>
</body>
</html>`);
  win.document.close();
}