// @ts-nocheck
import { previewPdfHtml } from "@/services/pdf/pdfDownload";
import { PREMIUM_PROPOSAL_CSS } from "./premiumProposalCss";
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
    .replace(/^### (.+)$/gm, (_match, label) => (
      '<h3 data-pdf-block data-pdf-keep-with-next data-pdf-break-gutter="8">' + label + '</h3>'
    ))
    .replace(/^## (.+)$/gm, (_match, label) => {
      const numbered = label.match(/^(\d{1,2})\.\s*(.+)$/);
      const kind = /investimento/i.test(label)
        ? "section-investment"
        : /encerramento/i.test(label)
          ? "section-closing"
          : "";
      const index = numbered
        ? '<span class="section-index">' + numbered[1].padStart(2, "0") + '</span>'
        : "";
      const title = numbered ? numbered[2] : label;
      return '<h2 class="proposal-heading ' + kind + '" data-pdf-block data-pdf-keep-with-next data-pdf-break-gutter="10">' + index + '<span class="section-title">' + title + '</span></h2>';
    })
    .replace(/^# (.+)$/gm, (_match, label) => '<h1 data-pdf-block>' + label + '</h1>')
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/^---$/gm, "<hr>");

  html = html.replace(/\|(.+)\|\n\|[-| :]+\|\n((?:\|.+\|\n?)*)/g, (_match, header, rows) => {
    const ths = header.split("|").filter(Boolean).map((value) => "<th>" + value.trim() + "</th>").join("");
    const trs = rows.trim().split("\n").filter(Boolean).map((row) => {
      const cells = row.split("|").filter(Boolean).map((value) => value.trim());
      const isTotal = /^(?:<strong>)?\s*total\b/i.test(cells[0] || "");
      const tds = cells.map((value) => "<td>" + value + "</td>").join("");
      return '<tr' + (isTotal ? ' class="proposal-total-row"' : "") + ">" + tds + "</tr>";
    }).join("");
    return "<table data-pdf-block data-pdf-split><thead><tr>" + ths + "</tr></thead><tbody>" + trs + "</tbody></table>";
  });
  // A expressão da tabela pode consumir a quebra antes do próximo título.
  // Restaurá-la impede que duas seções acabem dentro do mesmo módulo.
  html = html.replace(/<\/table>(?=\S)/g, "</table>\n");

  const lines = html.split("\n");
  let out = "";
  let listType = "";
  let coverTitleRemoved = false;
  let foundSection = false;
  let factsOpen = false;
  let investmentOpen = false;
  let closingOpen = false;
  let currentRole = "";

  const closeList = () => {
    if (listType) out += "</" + listType + ">";
    listType = "";
  };
  const closeFacts = () => {
    if (factsOpen) out += "</div>";
    factsOpen = false;
  };
  const closeInvestment = () => {
    if (investmentOpen) out += "</section>";
    investmentOpen = false;
  };
  const closeClosing = () => {
    if (closingOpen) out += "</section>";
    closingOpen = false;
  };

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed) { closeList(); return; }
    const isH1 = /^<h1(?:\s|>)/i.test(trimmed);
    const isPlainTitle = /^Proposta\s+Comercial\b/i.test(trimmed);
    if (!coverTitleRemoved && (isH1 || (!out && isPlainTitle))) {
      closeList();
      coverTitleRemoved = true;
      return;
    }

    const isH2 = /^<h2(?:\s|>)/i.test(trimmed);
    const isInvestment = isH2 && trimmed.includes("section-investment");
    const isClosing = isH2 && trimmed.includes("section-closing");
    if (isH2) {
      closeList();
      closeFacts();
      closeInvestment();
      closeClosing();
      foundSection = true;
      currentRole = isInvestment ? "investment" : /cronograma/i.test(trimmed) ? "timeline" : "";
      if (isInvestment) {
        const remaining = lines.slice(index + 1);
        const nextHeading = remaining.findIndex((entry) => /^<h2(?:\s|>)/i.test(entry.trim()));
        const nextTable = remaining.findIndex((entry) => /^<table(?:\s|>)/i.test(entry.trim()));
        if (nextTable >= 0 && (nextHeading < 0 || nextTable < nextHeading)) {
          out += '<section class="proposal-investment-module" data-pdf-block>';
          investmentOpen = true;
        }
      }
      if (isClosing) {
        out += '<section class="proposal-closing-panel" data-pdf-block>';
        closingOpen = true;
      }
    }

    const fact = !foundSection && /^(?:<strong>)?(?:Aos cuidados de|Projeto|Proponente|Data)\s*:/i.test(trimmed);
    if (fact) {
      closeList();
      if (!factsOpen) {
        out += '<div class="proposal-facts" data-pdf-block>';
        factsOpen = true;
      }
      out += '<div class="proposal-fact">' + trimmed + "</div>";
      return;
    }
    closeFacts();

    if (closingOpen && /Proposta\s+v[aá]lida\s+por/i.test(trimmed)) {
      closeClosing();
    }

    const bullet = trimmed.match(/^[-*•✅🚀📅💳📱📧🌟💡⏱️]\s+(.+)$/);
    const numbered = trimmed.match(/^\d+[.)]\s+(.+)$/);
    const nextListType = bullet ? "ul" : numbered ? "ol" : "";
    if (nextListType) {
      if (listType !== nextListType) {
        closeList();
        out += "<" + nextListType + " data-pdf-block data-pdf-split>";
        listType = nextListType;
      }
      out += "<li>" + (bullet ? bullet[1] : numbered[1]) + "</li>";
      return;
    }
    closeList();

    if (/^<table(?:\s|>)/i.test(trimmed)) {
      const columnCount = (trimmed.match(/<th>/g) || []).length;
      out += trimmed.replace("<table ", '<table class="proposal-table" data-columns="' + columnCount + '" data-role="' + currentRole + '" ');
      if (investmentOpen) closeInvestment();
    } else if (/^<(?:h[123]|hr)(?:\s|>)/i.test(trimmed)) {
      out += trimmed;
    } else {
      out += '<p data-pdf-block>' + trimmed + "</p>";
    }
  });
  closeList();
  closeFacts();
  closeInvestment();
  closeClosing();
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
  body { font-family: Arial, Helvetica, sans-serif; color: #20192B; background: #FFFFFF; font-size: 14px; }
  .page { width: 100%; background: #FFFFFF; }
  .brand-strip { height: 6px; background: linear-gradient(90deg, #FF00C8 0%, #7A2CFF 49%, #00D9E8 100%); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .cover {
    min-height: 172px; padding: 25px 43px 23px;
    background: linear-gradient(124deg, #FFFFFF 0%, #FAF6FF 59%, #FFF4FB 100%);
    color: #20192B; border-bottom: 1px solid #EBE4F0;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .topbar { display: flex; justify-content: space-between; align-items: flex-start; gap: 19px; }
  .brand { display: flex; align-items: center; gap: 13px; min-width: 0; }
  .logo-wrap {
    width: 100px; min-height: 47px; padding: 9px 12px; flex: 0 0 auto;
    border-radius: 14px; border: 1px solid #EAE1F2;
    background: #FFFFFF; box-shadow: 0 5px 18px rgba(67, 35, 111, .065);
    display: flex; align-items: center; justify-content: center;
  }
  .logo { max-width: 86px; max-height: 38px; object-fit: contain; }
  .tag { font-size: 10.2px; letter-spacing: 2.3px; text-transform: uppercase; color: #6B547A; font-weight: 800; }
  .company { margin-top: 6px; font-size: 10.8px; color: #494153; font-weight: 700; overflow-wrap: anywhere; }
  .date-card {
    width: 194px; flex: 0 0 194px; padding: 10px 12px;
    border: 1px solid #E9DFF2; border-radius: 12px;
    background: rgba(255, 255, 255, .94);
    box-shadow: 0 6px 19px rgba(64, 34, 112, .06);
    text-align: right; font-size: 10.7px; line-height: 1.4; color: #6C6277; overflow-wrap: anywhere;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .date-card strong { color: #23162E; font-size: 10.8px; }
  .cover h1 { margin-top: 18px; max-width: 710px; font-size: 30px; line-height: 1.12; font-weight: 900; letter-spacing: -.72px; color: #1E1628; }
  .cover p { margin-top: 9px; max-width: 675px; color: #575064; font-size: 13px; line-height: 1.42; }
  .content { padding: 23px 43px 28px; }
  h1 { font-size: 23px; line-height: 1.25; font-weight: 900; margin: 18px 0 11px; color: #21172D; }
  h2 {
    font-size: 17.5px; line-height: 1.3; font-weight: 850;
    margin: 19px 0 9px; padding: 8px 12px 9px;
    border-left: 4px solid #E900B8; border-radius: 0 8px 8px 0;
    background: linear-gradient(90deg, #F8EFFC 0%, #FCFAFD 85%, #FFFFFF 100%);
    color: #251B31; break-after: avoid;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  h3 { font-size: 14.8px; line-height: 1.35; font-weight: 850; margin: 14px 0 6px; color: #31253D; break-after: avoid; }
  p { font-size: 14.1px; line-height: 1.49; color: #433B4C; margin: 5px 0 7px; widows: 3; orphans: 3; }
  strong { color: #241A30; font-weight: 850; }
  em { color: #66596D; }
  ul, ol { padding-left: 20px; margin: 7px 0 11px; }
  li { font-size: 14px; line-height: 1.47; color: #433B4C; margin: 3px 0; }
  li::marker { color: #8744C2; }
  table {
    width: 100%; border-collapse: separate; border-spacing: 0;
    margin: 13px 0 16px; font-size: 12.6px; table-layout: auto;
    border: 1px solid #E7E0EF; border-radius: 9px; break-inside: auto;
  }
  thead { background: #F2E8FA; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  th {
    background: #F2E8FA; color: #3F2F4D;
    padding: 10px 10px; text-align: left; font-size: 10.7px;
    text-transform: uppercase; letter-spacing: .5px;
    border-bottom: 1px solid #DED4E7; vertical-align: middle;
  }
  td {
    padding: 9px 10px; border-bottom: 1px solid #EEE9F3;
    color: #443B4D; vertical-align: top; overflow-wrap: anywhere;
    font-size: 12.5px; line-height: 1.43;
  }
  tr { break-inside: avoid; page-break-inside: avoid; }
  tr:last-child td { border-bottom: none; }
  tbody tr:nth-child(even) td { background: #FCFAFE; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  hr { border: none; border-top: 1px solid #EAE4F0; margin: 17px 0; }
  .signature {
    margin-top: 16px; padding: 13px 15px;
    border: 1px solid #E8DFF0; border-radius: 12px;
    background: linear-gradient(120deg, #FAF4FF 0%, #FFFFFF 100%);
    box-shadow: 0 5px 17px rgba(70, 40, 110, .045);
    break-inside: avoid; page-break-inside: avoid;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .signature p { margin: 2px 0; }
  .signature strong { color: #A90098; }
  .signature .small { font-size: 11px; color: #72677B; line-height: 1.45; overflow-wrap: anywhere; }
  .footer { margin-top: 19px; padding-top: 11px; border-top: 1px solid #EAE4F0; display: flex; justify-content: space-between; gap: 14px; font-size: 10px; color: #6C6474; }
  .footer b { color: #241A30; }
  @media print {
    @page { size: A4; margin: 0.45in; }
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
  <style>${CSS}
${PREMIUM_PROPOSAL_CSS}</style>
</head>
<body data-pdf-layout="compact" data-pdf-flow-pages="proposal" class="proposal-pdf">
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
      <div class="cover-kicker">Projeto &amp; execução</div>
      <h1>${escapeHTML(finalTitle)}</h1>
      <p>Solução recomendada, escopo de trabalho, investimento e próximos passos apresentados com clareza para decisão.</p>
    </section>
    <main class="content">
      ${htmlContent}
      <div class="footer" data-pdf-footer>
        <div><b>${escapeHTML(company.nome_fantasia || company.razao_social)}</b> · Proposta Comercial${proposalCode ? ` · ${escapeHTML(proposalCode)}` : ""}</div>
        <div>CNPJ ${escapeHTML(company.cpf_cnpj)} | ${today}</div>
      </div>
    </main>
  </div>
</body>
</html>` });
}
