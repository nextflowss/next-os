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

function formatProposalInline(text = "") {
  return escapeHTML(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
}

// Formata somente a exibicao das datas em celulas de tabelas; o Markdown
// original e as datas nos paragrafos permanecem inalterados.
function formatProposalTableCell(value = "") {
  const compactDates = String(value)
    .replace(/\b(\d{2}\/\d{2}\/)(?:19|20)(\d{2})\b/g, "$1$2")
    .replace(/\b(?:De\s+)?(\d{2}\/\d{2}\/\d{2})\s*(?:a|até|[-–—])\s*(\d{2}\/\d{2}\/\d{2})\b/gi, "$1 - $2");
  return formatProposalInline(compactDates)
    .replace(/\b(\d{2}\/\d{2}\/\d{2})\s*-\s*(\d{2}\/\d{2}\/\d{2})\b/g,
      '<span class="proposal-table-date-range">$1 - $2</span>');
}

function proposalTableCells(line = "") {
  return String(line).trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "")
    .split(/(?<!\\)\|/).map((value) => value.trim().replace(/\\\|/g, "|"));
}

function isProposalTableSeparator(line = "") {
  const cells = proposalTableCells(line);
  return cells.length > 1 && cells.every((value) => /^:?-{3,}:?$/.test(value));
}

function markdownToHTML(md = "") {
  const lines = normalizeProposalMarkdown(md).split("\n");
  const html = [];
  let listType = "";
  const coverTitle = extractTitle(md);

  const closeList = () => {
    if (!listType) return;
    html.push("</" + listType + ">");
    listType = "";
  };

  const startsTable = (position) => {
    const header = lines[position] || "";
    const separator = lines[position + 1] || "";
    return header.includes("|") && isProposalTableSeparator(separator)
      && proposalTableCells(header).length === proposalTableCells(separator).length;
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (!line) { closeList(); continue; }

    // As linhas de tabela e os titulos devem ser irmaos no DOM. Nunca envolver
    // <h2>, <table>, <ul> ou <ol> em paragrafos: isso invalida a paginacao.
    if (startsTable(index)) {
      closeList();
      const headers = proposalTableCells(line);
      const headerText = headers.join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      const type = /servico|pacote/.test(headerText) && /valor/.test(headerText)
        ? "investment"
        : /fase/.test(headerText) && /prazo/.test(headerText)
          ? "timeline" : "scope";
      const classes = ["proposal-table", "proposal-table-" + headers.length, "proposal-table-" + type];
      const rows = [];
      index += 2;
      while (index < lines.length && lines[index].includes("|")
        && !isProposalTableSeparator(lines[index]) && !startsTable(index)) {
        const row = lines[index].trim();
        const cells = proposalTableCells(row);
        // Only pad short rows clearly marked as table rows. Don't consume prose
        // with a stray pipe or discard commercial content in unexpected extra cells.
        const isFramedShortRow = /^\|.*(?<!\\)\|$/.test(row)
          && cells.length > 1 && cells.length < headers.length;
        if (cells.length !== headers.length && !isFramedShortRow) break;
        rows.push("<tr>" + headers.map((_, cellIndex) => "<td>" + formatProposalTableCell(cells[cellIndex] || "") + "</td>").join("") + "</tr>");
        index += 1;
      }
      index -= 1;
      html.push('<table class="' + classes.join(" ") + '" data-pdf-block data-pdf-split>'
        + "<thead><tr>" + headers.map((header) => "<th>" + formatProposalInline(header) + "</th>").join("") + "</tr></thead>"
        + "<tbody>" + rows.join("") + "</tbody></table>");
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      closeList();
      const level = heading[1].length;
      if (index === 0 && level <= 2 && heading[2].trim() === coverTitle
        && /^proposta\s+comercial\b/i.test(heading[2])) continue;
      const tag = "h" + level;
      const guard = level === 2 ? 4 : 3;
      html.push("<" + tag + ' data-pdf-block data-pdf-keep-with-next data-pdf-keep-with-next-lines="' + guard + '">'
        + formatProposalInline(heading[2]) + "</" + tag + ">");
      continue;
    }

    // Não descartar frases do corpo que só começam com "Proposta Comercial".
    if (index === 0 && /^proposta\s+comercial(?:\s*[—-]\s*\S.*)?$/i.test(line)
      && line.replace(/\s*[—-]\s*/, " — ") === coverTitle) continue;
    if (/^---+$/.test(line)) {
      closeList();
      html.push("<hr data-pdf-block>");
      continue;
    }

    const bullet = line.match(/^[-*•]\s+(.+)$/) || line.match(/^(?:✅|🚀|📅|💳|📱|📧|🌟|💡|⏱)\uFE0F?\s*(.+)$/u);
    const numbered = line.match(/^\d+[.)]\s+(.+)$/);
    const wantedList = bullet ? "ul" : numbered ? "ol" : "";
    if (wantedList) {
      if (listType !== wantedList) {
        closeList();
        html.push("<" + wantedList + " data-pdf-block data-pdf-split>");
        listType = wantedList;
      }
      html.push("<li>" + formatProposalInline((bullet || numbered)[1]) + "</li>");
      continue;
    }

    closeList();
    // Titulos secundários em negrito puro devem ficar com o texto de apoio.
    const strongHeading = line.match(/^\*\*([^*]{3,100})\*\*$/);
    const strongLabel = strongHeading?.[1]?.trim() || "";
    const isShortSubtopic = Boolean(strongLabel)
      && !/[.!?;:]$/.test(strongLabel)
      && strongLabel.split(/\s+/).length <= 10;
    if (isShortSubtopic) {
      html.push('<h3 data-pdf-block data-pdf-keep-with-next data-pdf-keep-with-next-lines="3">'
        + formatProposalInline(strongHeading[1]) + "</h3>");
    } else {
      html.push("<p data-pdf-block>" + formatProposalInline(line) + "</p>");
    }
  }
  closeList();
  return html.join("\n");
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
  .content { padding: 18px 30px 19px; }
  h1 { font-size: 21px; line-height: 1.2; font-weight: 900; margin: 16px 0 10px; color: #141217; }
  h2 { font-size: 15.8px; line-height: 1.25; font-weight: 900; margin: 14px 0 7px; padding: 8px 11px; border-left: 4px solid #FF00C8; background: #FBF7FF; border-radius: 0 10px 10px 0; color: #141217; break-after: avoid; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  h3 { font-size: 13.6px; line-height: 1.3; font-weight: 850; margin: 10px 0 5px; color: #24202a; }
  p { font-size: 12.3px; line-height: 1.54; color: #383441; margin: 5px 0; widows: 3; orphans: 3; }
  .content > p { line-height: 1.49; margin: 4px 0; }
  strong { color: #141217; font-weight: 850; }
  em { color: #4E4858; }
  ul, ol { padding-left: 18px; margin: 5px 0 8px; }
  li { font-size: 12.3px; line-height: 1.47; color: #383441; margin: 2px 0; }
  table.proposal-table { width: calc(100% + 24px); margin: 8px -12px 12px; border-collapse: separate; border-spacing: 0; font-size: 11.2px; break-inside: auto; border: 1px solid #E7E2EE; border-radius: 12px; table-layout: fixed; }
  thead { background: #F2E8FF; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  th { background: #F2E8FF; color: #241B2F; padding: 7px 8px; text-align: left; font-size: 9.6px; text-transform: uppercase; letter-spacing: .4px; border-bottom: 1px solid #E1D7EA; vertical-align: middle; }
  td { padding: 6px 8px; border-bottom: 1px solid #EFEAF5; color: #383441; vertical-align: middle; overflow-wrap: anywhere; line-height: 1.35; }
  tr:last-child td { border-bottom: none; }
  tr:nth-child(even) td { background: #FCFAFF; -webkit-print-color-adjust: exact; print-color-adjust: exact; }

  /* Somente a area central se expande: logotipo, capa e rodape mantem o CSS original. */
  .content > table.proposal-table { max-width: none; }
  .proposal-table th, .proposal-table td { overflow-wrap: break-word; word-break: normal; hyphens: auto; }
  .proposal-table-4 th:nth-child(1) { width: 19%; }
  .proposal-table-4 th:nth-child(2) { width: 22%; }
  .proposal-table-4 th:nth-child(3) { width: 38%; }
  .proposal-table-4 th:nth-child(4) { width: 21%; }
  .proposal-table-timeline th:nth-child(1) { width: 23%; }
  .proposal-table-timeline th:nth-child(2) { width: 57%; }
  .proposal-table-timeline th:nth-child(3) { width: 20%; }
  .proposal-table-investment th:nth-child(1) { width: 25%; }
  .proposal-table-investment th:nth-child(2) { width: 58%; }
  .proposal-table-investment th:nth-child(3) { width: 17%; }
  .proposal-table-investment td:last-child { font-variant-numeric: tabular-nums; }
  .proposal-table-date-range { white-space: nowrap; font-variant-numeric: tabular-nums; letter-spacing: -.12px; }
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
