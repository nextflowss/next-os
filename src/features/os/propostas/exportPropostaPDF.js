// @ts-nocheck
import { previewPdfHtml } from "@/services/pdf/pdfDownload";
import { normalizeAIContent } from "@/services/ai/aiResponse";
/**
 * Exportador de Proposta Comercial IA - Next.
 * Gera PDF personalizado com logo, paleta da marca e cabeçalho claro/profissional.
 */

export function normalizeProposalCompanyIdentity(identity = {}) {
  return {
    razao_social: String(identity.razao_social || "").trim(),
    nome_fantasia: String(identity.nome_fantasia || "").trim(),
    cpf_cnpj: String(identity.cpf_cnpj || "").trim(),
    logo_url: String(identity.logo_url || "").trim(),
    email: String(identity.email || "").trim(),
    telefone: String(identity.telefone || "").trim(),
  };
}

export function hasCompleteProposalCompanyIdentity(identity = {}) {
  const normalized = normalizeProposalCompanyIdentity(identity);
  return Boolean((normalized.nome_fantasia || normalized.razao_social) && normalized.cpf_cnpj);
}

export function formatProposalCompanyLabel(identity = {}) {
  const normalized = normalizeProposalCompanyIdentity(identity);
  const name = normalized.nome_fantasia || normalized.razao_social;
  return name && normalized.cpf_cnpj ? `${name} | CNPJ ${normalized.cpf_cnpj}` : "";
}

export function proposalCompanyLogoUrl(identity = {}) {
  const normalized = normalizeProposalCompanyIdentity(identity);
  if (normalized.logo_url) return normalized.logo_url;
  const name = `${normalized.nome_fantasia} ${normalized.razao_social}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return /(^|\s)next(\s|$)/.test(name) ? "/next-logo-black.webp" : "";
}

function escapeHTML(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function normalizeProposalMarkdown(content = "") {
  let text = String(normalizeAIContent(content) || "").replace(/\r\n/g, "\n").trim();

  // Remove conversas antes da proposta final. Ex.: "Perfeito! Vou gerar agora..."
  const start = text.search(/^\s*#{0,3}\s*Proposta\s+Comercial\b/im);
  if (start > 0) text = text.slice(start).trim();

  // Remove mensagens pós-geração que não pertencem à proposta.
  const stopSignals = [
    /^\s*Proposta\s+gerada\s+com\s+sucesso!?/im,
    /^\s*Deseja\s+que\s+eu\s+ajuste/im,
    /^\s*Se\s+quiser,?\s+eu\s+posso/im,
    /^\s*Se\s+precisar,?\s+eu\s+posso/im,
    /^\s*Pronto[!.]?\s+.*$/im,
  ];
  for (const signal of stopSignals) {
    const match = text.search(signal);
    if (match > 0) text = text.slice(0, match).trim();
  }

  // Converte links markdown para texto legível no PDF impresso.
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1");

  return text.trim();
}

function markdownToHTML(md = "") {
  let html = escapeHTML(normalizeProposalMarkdown(md));

  html = html
    .replace(/^### (.+)$/gm, '<h3 data-pdf-block data-pdf-break-gutter="10" data-pdf-keep-with-next data-pdf-keep-with-next-lines="4">$1</h3>')
    .replace(/^## (.+)$/gm, '<h2 data-pdf-block data-pdf-break-gutter="12" data-pdf-keep-with-next data-pdf-keep-with-next-lines="5">$1</h2>')
    .replace(/^# (.+)$/gm, '<h1 data-pdf-block data-pdf-break-gutter="12" data-pdf-keep-with-next data-pdf-keep-with-next-lines="5">$1</h1>')
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/^---$/gm, "<hr>");

  html = html.replace(/\|(.+)\|\n\|[-| :]+\|\n((?:\|.+\|\n?)*)/g, (_match, header, rows) => {
    const ths = header.split("|").filter(Boolean).map((h) => `<th>${h.trim()}</th>`).join("");
    const trs = rows.trim().split("\n").filter(Boolean).map((row) => {
      const tds = row.split("|").filter(Boolean).map((d) => `<td>${d.trim()}</td>`).join("");
      return `<tr>${tds}</tr>`;
    }).join("");
    return `<table data-pdf-block data-pdf-split><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
  });

  const lines = html.split("\n");
  let out = "";
  let inList = false;
  for (const line of lines) {
    const bullet = line.match(/^[-*✅🚀📅💳📱📧🌟💡⏱️]\s*(.+)$/);
    const numbered = line.match(/^\d+\.\s+(.+)$/);
    if (bullet || numbered) {
      if (!inList) { out += '<ul data-pdf-block data-pdf-split>'; inList = true; }
      out += `<li>${bullet ? bullet[1] : numbered[1]}</li>`;
      continue;
    }
    if (inList) { out += "</ul>"; inList = false; }
    if (/^<h[123]>|^<hr>|^<table/.test(line.trim())) {
      out += line;
    } else if (line.trim()) {
      out += `<p data-pdf-block>${line}</p>`;
    }
  }
  if (inList) out += "</ul>";
  return out;
}

function extractTitle(content = "") {
  const clean = normalizeProposalMarkdown(content);
  const h1 = clean.match(/^#\s+(.+)$/m);
  if (h1?.[1]) return h1[1].trim();
  const h2 = clean.match(/^##\s+(.+)$/m);
  if (h2?.[1]) return h2[1].trim();
  const plain = clean.match(/^\s*Proposta\s+Comercial\s*[—-]\s*(.+)$/im);
  if (plain?.[1]) return `Proposta Comercial — ${plain[1].trim()}`;
  return "Proposta Comercial";
}

export function isProposalContent(content = "") {
  const clean = normalizeProposalMarkdown(content);
  const text = String(clean || "").toLowerCase();
  const hasHeader = /^\s*#{0,3}\s*proposta\s+comercial\b/im.test(clean);
  if (!hasHeader) return false;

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
  body { font-family: Arial, Helvetica, sans-serif; color: #141217; background: #ffffff; font-size: 13px; }
  .page { width: 100%; }
  .brand-strip { height: 7px; background: linear-gradient(90deg, #FF00C8 0%, #7A2CFF 48%, #00E5E5 100%); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .cover {
    min-height: 148px;
    padding: 22px 42px 19px;
    background: linear-gradient(135deg, #FFFFFF 0%, #FBF7FF 48%, #FFF3FB 100%);
    color: #141217;
    border-bottom: 1px solid #EBE7F1;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .topbar { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; }
  .brand { display: flex; align-items: center; gap: 13px; }
  .logo-wrap {
    width: 96px; min-height: 46px; padding: 9px 12px;
    border-radius: 16px;
    background: transparent;
    box-shadow: none; border: 1px solid #E9E3F0;
    display: flex; align-items: center; justify-content: center;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .logo { max-width: 86px; max-height: 38px; object-fit: contain; }
  .tag { font-size: 10px; letter-spacing: 2.2px; text-transform: uppercase; color: #6E6877; font-weight: 800; }
  .company { margin-top: 5px; font-size: 10.5px; color: #3B3742; font-weight: 700; }
  .date-card {
    min-width: 190px; padding: 10px 12px;
    border: 1px solid #E6E0EE;
    border-radius: 14px;
    background: rgba(255,255,255,.78);
    text-align: right; font-size: 10.5px; color: #6E6877; overflow-wrap: anywhere;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .date-card strong { color: #141217; font-size: 11px; }
  .cover h1 { margin-top: 19px; max-width: 720px; font-size: 27px; line-height: 1.08; font-weight: 900; letter-spacing: -.7px; color: #141217; }
  .cover p { margin-top: 8px; max-width: 720px; color: #4F4A56; font-size: 12.4px; line-height: 1.5; }
  .content { padding: 22px 42px 28px; }
  .content > h1:first-child { display: none; }
  h1 { font-size: 21px; line-height: 1.2; font-weight: 900; margin: 16px 0 10px; color: #141217; }
  h2 { font-size: 15.8px; line-height: 1.25; font-weight: 900; margin: 16px 0 8px; padding: 8px 11px; border-left: 4px solid #FF00C8; background: #FBF7FF; border-radius: 0 10px 10px 0; color: #141217; break-after: avoid; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  h3 { font-size: 13.6px; line-height: 1.3; font-weight: 850; margin: 12px 0 5px; color: #24202a; }
  p { font-size: 12.3px; line-height: 1.54; color: #383441; margin: 5px 0; widows: 3; orphans: 3; }
  strong { color: #141217; font-weight: 850; }
  em { color: #4E4858; }
  ul { padding-left: 18px; margin: 6px 0 9px; }
  li { font-size: 12.3px; line-height: 1.54; color: #383441; margin: 2px 0; }
  table { width: 100%; border-collapse: separate; border-spacing: 0; margin: 10px 0 14px; font-size: 11.2px; break-inside: auto; border: 1px solid #E7E2EE; border-radius: 12px; overflow: hidden; table-layout: fixed; }
  thead { background: #F2E8FF; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  th { background: #F2E8FF; color: #241B2F; padding: 8px 9px; text-align: left; font-size: 9.6px; text-transform: uppercase; letter-spacing: .4px; border-bottom: 1px solid #E1D7EA; vertical-align: middle; }
  td { padding: 7px 9px; border-bottom: 1px solid #EFEAF5; color: #383441; vertical-align: middle; overflow-wrap: anywhere; line-height: 1.35; }
  tr:last-child td { border-bottom: none; }
  tr:nth-child(even) td { background: #FCFAFF; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  hr { border: none; border-top: 1px solid #E7E2EE; margin: 18px 0; }
  .signature { margin-top: 20px; padding: 14px 16px; border: 1px solid #E7E2EE; border-radius: 14px; background: linear-gradient(135deg, #FAF7FF 0%, #FFFFFF 100%); page-break-inside: avoid; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .signature strong { color: #FF00C8; }
  .signature .small { font-size: 10.5px; color: #6E6877; margin-top: 3px; }
  .footer { margin-top: 28px; padding-top: 13px; border-top: 2px solid #141217; display: flex; justify-content: space-between; gap: 24px; font-size: 10px; color: #6E6877; }
  .footer b { color: #141217; }
  @media print {
    @page { margin: 0.45in; }
    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
`;

export async function exportPropostaPDF(content, titulo = "Proposta Comercial", companyIdentity = {}, proposalCode = "") {
  const cleanContent = normalizeProposalMarkdown(content);
  if (!isProposalContent(cleanContent)) {
    alert("Essa mensagem ainda não parece uma proposta comercial final. Peça para a IA gerar a proposta final antes de exportar.");
    return;
  }

  const company = normalizeProposalCompanyIdentity(companyIdentity);
  const companyLabel = formatProposalCompanyLabel(company);
  const companyLogoUrl = proposalCompanyLogoUrl(company);
  if (!companyLabel) {
    alert("Cadastre a identificação jurídica da empresa antes de exportar a proposta.");
    return;
  }

  const extractedTitle = extractTitle(cleanContent);
  const finalTitle = extractedTitle || titulo || "Proposta Comercial";
  const pdfTitle = proposalCode ? `${finalTitle} - ${proposalCode}` : finalTitle;
  const today = new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
  const htmlContent = markdownToHTML(cleanContent);
  return previewPdfHtml({ title: pdfTitle, html: `
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${escapeHTML(pdfTitle)}</title>
  <style>${CSS}</style>
</head>
<body>
  <div class="page">
    <div class="brand-strip"></div>
    <section class="cover" data-pdf-block>
      <div class="topbar">
        <div class="brand">
          ${companyLogoUrl ? `<div class="logo-wrap"><img class="logo" src="${escapeHTML(companyLogoUrl)}" alt="${escapeHTML(company.nome_fantasia || company.razao_social || "Empresa")}" /></div>` : ""}
          <div>
            <div class="tag">Proposta Comercial</div>
            <div class="company">${escapeHTML(companyLabel)}</div>
          </div>
        </div>
        <div class="date-card">${proposalCode ? `Proposta nº<br><strong>${escapeHTML(proposalCode)}</strong><br><br>` : ""}Gerado em<br><strong>${today}</strong></div>
      </div>
      <h1>${escapeHTML(finalTitle)}</h1>
      <p>Documento comercial personalizado para apresentar diagnóstico, solução recomendada, escopo, investimento e próximos passos com clareza profissional.</p>
    </section>
    <main class="content">
      ${htmlContent}
      <div class="signature" data-pdf-block data-pdf-prefer-page data-pdf-break-gutter="12">
        <p><strong>${escapeHTML(company.nome_fantasia || company.razao_social)}</strong></p>
        <p class="small">CNPJ ${escapeHTML(company.cpf_cnpj)}${company.email ? ` | ${escapeHTML(company.email)}` : ""}${company.telefone ? ` | ${escapeHTML(company.telefone)}` : ""} | Proposta gerada com apoio do Assistente de Propostas IA.</p>
      </div>
      <div class="footer" data-pdf-footer>
        <div><b>${escapeHTML(company.nome_fantasia || company.razao_social)}</b> · Proposta Comercial${proposalCode ? ` · ${escapeHTML(proposalCode)}` : ""}</div>
        <div>CNPJ ${escapeHTML(company.cpf_cnpj)} | ${today}</div>
      </div>
    </main>
  </div>
</body>
</html>` });
}
