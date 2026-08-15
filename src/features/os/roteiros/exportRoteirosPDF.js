// @ts-nocheck
import { previewPdfHtml } from "@/services/pdf/pdfDownload";
import { normalizeAIContent } from "@/services/ai/aiResponse";
/**
 * exportRoteirosPDF.js
 * Exporta roteiros do Assistente de Roteiros IA em duas versões:
 *  - Cliente: linguagem simples, para aprovação
 *  - Videomaker: completo, técnico, para produção
 *
 * Layout compacto: conteúdo começa na página 1, sem folha de rosto.
 * Paleta: preto #111111, magenta #FF00C8, ciano #00E5E5, fundo branco.
 */

// ─── Helpers ──────────────────────────────────────────────────────────────────

function esc(text) {
  if (!text) return "";
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function stripMd(text) {
  return String(text || "")
    .trim()
    .replace(/^\s*[-•]\s*/, "")
    .replace(/^\s*#{1,6}\s*/, "")
    .replace(/\*\*/g, "")
    .replace(/`/g, "")
    .trim();
}

function extractField(text, fieldName) {
  const escaped = fieldName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`\\*\\*${escaped}:\\*\\*\\s*(.+?)(?=\\n\\s*\\*\\*[^\\n]{1,80}:\\*\\*|\\n\\s*#{1,6}\\s|\\n\\s*---|$)`, "is"),
    new RegExp(`(?:^|\\n)\\s*${escaped}:\\s*(.+?)(?=\\n\\s*(?:[A-ZÁÉÍÓÚÂÊÔÃÕÇ][^\\n:]{1,80}:|#{1,6}\\s|(?:\\*\\*)?(?:Take\\s*\\d+|CTA\\s*final|Cronograma|Sugestão|Legenda|Hashtags|Checklist|Versão|Vídeo\\s*\\d+))|\\n\\s*---|$)`, "is"),
  ];
  for (const regex of patterns) {
    const m = text.match(regex);
    if (m?.[1]) return stripMd(m[1]);
  }
  return "";
}

function extractBullet(text, fieldName) {
  const escaped = fieldName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`(?:^|\\n)\\s*[-•]\\s*\\*\\*${escaped}:\\*\\*\\s*(.+?)(?=\\n\\s*[-•]\\s*(?:\\*\\*)?[^\\n]{1,80}:|\\n\\s*(?:#{1,6}\\s*)?(?:\\*\\*)?(?:Take\\s*\\d+|CTA\\s*final|Cronograma|Sugestão|Legenda|Hashtags|Checklist|Versão)|$)`, "is"),
    new RegExp(`(?:^|\\n)\\s*[-•]?\\s*${escaped}:\\s*(.+?)(?=\\n\\s*[-•]?\\s*[A-ZÁÉÍÓÚÂÊÔÃÕÇ][^\\n:]{1,80}:|\\n\\s*(?:#{1,6}\\s*)?(?:\\*\\*)?(?:Take\\s*\\d+|CTA\\s*final|Cronograma|Sugestão|Legenda|Hashtags|Checklist|Versão)|$)`, "is"),
  ];
  for (const regex of patterns) {
    const m = text.match(regex);
    if (m?.[1]) return stripMd(m[1]);
  }
  return "";
}

function splitVideoBlocks(text) {
  const positions = [];
  const regex = /(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*)?\s*(?:V\s*[ÍI]\s*D\s*E\s*O|V[ÍI]DEO|Vídeo|Video)\s*(\d+)\b[^\n]*/gi;
  let m;
  while ((m = regex.exec(text)) !== null) {
    positions.push({ index: m.index + (m[0].startsWith("\n") ? 1 : 0), num: parseInt(m[1], 10) });
  }
  return positions.map((pos, i) => ({
    num: pos.num,
    content: text.slice(pos.index, i + 1 < positions.length ? positions[i + 1].index : text.length),
  }));
}

function parseTake(videoContent, takeNum) {
  const next = takeNum + 1;
  const regex = new RegExp(
    `(?:^|\\n)\\s*(?:#{1,6}\\s*)?(?:\\*\\*)?Take\\s*${takeNum}:?(?:\\*\\*)?([\\s\\S]*?)(?=\\n\\s*(?:#{1,6}\\s*)?(?:\\*\\*)?Take\\s*${next}:?|\\n\\s*(?:#{1,6}\\s*)?(?:\\*\\*)?CTA\\s*final|\\n\\s*(?:#{1,6}\\s*)?(?:\\*\\*)?Cronograma|\\n\\s*(?:#{1,6}\\s*)?(?:\\*\\*)?Sugest|$)`,
    "i"
  );
  const m = videoContent.match(regex);
  if (!m) return null;
  const raw = m[1].trim();
  if (/^N\/A/i.test(raw)) return null;
  return {
    funcao: extractBullet(raw, "Função do take") || extractBullet(raw, "Função") || extractField(raw, "Função do take") || extractField(raw, "Função"),
    imagem: extractBullet(raw, "Imagem") || extractField(raw, "Imagem"),
    enquadramento: extractBullet(raw, "Enquadramento") || extractField(raw, "Enquadramento"),
    texto_tela: extractBullet(raw, "Texto na tela") || extractField(raw, "Texto na tela"),
    audio: extractBullet(raw, "Áudio") || extractField(raw, "Áudio"),
    fala: extractBullet(raw, "Fala/narração") || extractBullet(raw, "Fala") || extractBullet(raw, "Narração") || extractField(raw, "Fala/narração") || extractField(raw, "Fala") || extractField(raw, "Narração"),
    tempo: extractBullet(raw, "Tempo") || extractField(raw, "Tempo"),
  };
}

function parseCTA(videoContent) {
  const regex = /(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*)?CTA\s*final:?\s*(?:\*\*)?([\s\S]*?)(?=\n\s*(?:#{1,6}\s*)?(?:\*\*)?(?:Cronograma|Sugest|Legenda|Hashtags|Checklist|Versão)|$)/i;
  const m = videoContent.match(regex);
  if (!m) return null;
  const raw = m[1];
  return {
    imagem: extractBullet(raw, "Imagem") || extractField(raw, "Imagem"),
    enquadramento: extractBullet(raw, "Enquadramento") || extractField(raw, "Enquadramento"),
    texto_tela: extractBullet(raw, "Texto na tela") || extractField(raw, "Texto na tela"),
    audio: extractBullet(raw, "Áudio") || extractField(raw, "Áudio"),
    fala: extractBullet(raw, "Fala/narração") || extractBullet(raw, "Fala") || extractField(raw, "Fala/narração") || extractField(raw, "Fala"),
    cta: extractBullet(raw, "CTA") || extractBullet(raw, "Ação") || extractField(raw, "CTA") || extractField(raw, "Ação"),
  };
}

function parseCronograma(videoContent) {
  const regex = /(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*)?(?:CRONOGRAMA DE POSTAGEM|Cronograma de postagem|SUGESTÃO DE POSTAGEM|Sugestão de postagem):?\s*(?:\*\*)?([\s\S]*?)(?=\n\s*(?:#{1,6}\s*)?(?:\*\*)?(?:Sugestão de edição|Legenda|Hashtags|Checklist|Versão resumida|Vídeo\s*\d+)|$)/i;
  const m = videoContent.match(regex);
  if (!m) return null;
  const raw = m[1];
  const data = extractBullet(raw, "Data sugerida") || extractBullet(raw, "Postar em") || extractField(raw, "Data sugerida") || extractField(raw, "Postar em");
  const horario = extractBullet(raw, "Horário sugerido") || extractField(raw, "Horário sugerido");
  const canal = extractBullet(raw, "Canal") || extractField(raw, "Canal");
  const objetivo = extractBullet(raw, "Objetivo da postagem") || extractBullet(raw, "Objetivo") || extractField(raw, "Objetivo da postagem") || extractField(raw, "Objetivo");
  const observacao = extractBullet(raw, "Observação estratégica") || extractField(raw, "Observação estratégica");
  if (!data && !horario && !canal && !objetivo && !observacao) return null;
  return { data, horario, canal, objetivo, observacao };
}

function parseVideo(block) {
  const c = block.content;
  return {
    num: block.num,
    titulo: extractField(c, "Título do vídeo"),
    abordagem: extractField(c, "Abordagem utilizada"),
    funil: extractField(c, "Etapa do funil"),
    objetivo: extractField(c, "Objetivo"),
    publico: extractField(c, "Público"),
    produto: extractField(c, "Produto principal"),
    papel_planejamento: extractField(c, "Papel no planejamento") || extractField(c, "Papel na sequência"),
    duracao_alvo: extractField(c, "Duração alvo") || extractField(c, "Duração estimada"),
    conexao_planejamento: extractField(c, "Conexão com o planejamento") || extractField(c, "Conexão com a sequência"),
    gancho: extractField(c, "Gancho"),
    ideia: extractField(c, "Ideia central"),
    take1: parseTake(c, 1),
    take2: parseTake(c, 2),
    take3: parseTake(c, 3),
    cta: parseCTA(c),
    cronograma: parseCronograma(c),
    edicao: extractField(c, "Sugestão de edição"),
    musica: extractField(c, "Sugestão de música/trilha"),
    legenda: extractField(c, "Legenda"),
    hashtags: extractField(c, "Hashtags"),
    checklist: extractField(c, "Checklist para o videomaker gravar"),
    versao_cliente: extractField(c, "Versão resumida para enviar ao cliente"),
    sugestao_postagem_cliente: extractField(c, "Sugestão de postagem para cliente"),
  };
}

export function parseRoteirosFromText(text) {
  const blocks = splitVideoBlocks(String(normalizeAIContent(text) || ""));
  return blocks.map(parseVideo).filter(v => v.titulo || v.gancho || v.ideia);
}

// ─── CSS compartilhado ────────────────────────────────────────────────────────

const BASE_CSS = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: Arial, sans-serif; color: #111111; background: #fff; font-size: 13px; }

  /* ── Cabeçalho compacto — NÃO ocupa página inteira ── */
  .doc-header {
    padding: 20px 48px 14px;
    display: flex; justify-content: space-between; align-items: flex-end;
    border-bottom: 3px solid #111111;
  }
  .brand-name { font-size: 20px; font-weight: 900; letter-spacing: -0.5px; color: #111111; }
  .brand-name span { color: #FF00C8; }
  .brand-sub { font-size: 10px; color: #555555; letter-spacing: 2px; text-transform: uppercase; margin-top: 2px; }
  .doc-meta { font-size: 11px; color: #555555; text-align: right; }
  .accent-bar { height: 3px; background: linear-gradient(90deg, #FF00C8 0%, #00E5E5 100%); margin: 0 48px; }

  /* ── Título da versão ── */
  .doc-title-section { padding: 14px 48px 0; }
  .doc-version-label {
    display: inline-flex; align-items: center;
    background: #111111; color: #FFFFFF;
    font-size: 10px; font-weight: 700; line-height: 1.25;
    letter-spacing: 1.8px; text-transform: uppercase; white-space: nowrap;
    padding: 5px 10px 4px; border-radius: 3px; margin-bottom: 8px;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .doc-main-title { font-size: 20px; font-weight: 900; color: #111111; margin-bottom: 4px; }
  .doc-sub-info { font-size: 12px; color: #555555; }

  /* ── Seção de vídeo ── */
  .video-section {
    margin: 12px 40px 0;
    border: 1px solid #E5E5E5;
    border-radius: 8px;
    overflow: hidden;
  }
  .video-section + .video-section { margin-top: 14px; }
  .video-header { page-break-after: avoid; }
  .video-header {
    background: #111111; color: #FFFFFF;
    padding: 12px 18px;
    display: flex; justify-content: space-between; align-items: center;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .video-num { font-size: 10px; font-weight: 700; letter-spacing: 3px; text-transform: uppercase; color: #FF00C8; }
  .video-title { font-size: 16px; font-weight: 800; color: #FFFFFF; margin-top: 2px; }
  .video-body { padding: 12px 16px 14px; }

  /* ── Campos ── */
  .field-row { display: flex; gap: 8px; margin-bottom: 6px; font-size: 12px; }
  .field-label { font-weight: 700; color: #555555; min-width: 110px; flex-shrink: 0; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; }
  .field-value { color: #111111; line-height: 1.5; }

  /* ── Gancho ── */
  .gancho-box {
    border-left: 3px solid #FF00C8;
    background: #FFF5FD;
    padding: 9px 13px; margin: 9px 0;
    font-size: 13px; font-weight: 700; line-height: 1.45; color: #111111;
  }
  .plan-summary { margin: 12px 40px 4px; border: 1px solid #E5E5E5; border-radius: 8px; overflow: hidden; }
  .plan-summary-title { background:#F5F5F7; padding:9px 12px; font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:1px; color:#555; }
  .plan-row { display:grid; grid-template-columns: 42px 1.4fr 1fr 76px; gap:8px; padding:8px 12px; border-top:1px solid #EEEEEE; align-items:center; font-size:11px; }
  .plan-row:first-of-type { border-top:none; }
  .plan-num { font-weight:900; color:#FF00C8; }
  .plan-title { font-weight:700; color:#111; }
  .plan-role { color:#555; }
  .plan-duration { text-align:right; font-weight:700; color:#008E8E; }
  .meta-pills { display:flex; gap:6px; flex-wrap:wrap; margin:0 0 8px; }
  .meta-pill { display:inline-block; background:#F5F5F7; border:1px solid #E5E5E5; border-radius:999px; padding:3px 8px; font-size:10px; font-weight:700; color:#555; }
  .client-direction { background:#F7F7F8; border-radius:5px; padding:9px 12px; margin:8px 0; font-size:12px; line-height:1.5; }
  .client-cta { background:#FFF5FD; border:1px solid #FFD0F3; border-radius:5px; padding:9px 12px; margin-top:8px; font-size:12px; line-height:1.5; }
  .take-time { display:inline-block; min-width:54px; color:#008E8E; font-weight:800; }
  .vm-note { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:8px; }
  .vm-note-card { background:#F5F5F7; border-radius:4px; padding:8px 10px; font-size:11px; line-height:1.45; }
  .vm-note-label { color:#008E8E; font-size:9px; font-weight:800; text-transform:uppercase; letter-spacing:1px; margin-bottom:3px; }

  /* ── Blocos de take ── */
  .take-block { background: #F5F5F7; border-radius: 4px; padding: 10px 14px; margin: 8px 0; break-inside: avoid; }
  .take-title { font-size: 11px; font-weight: 800; color: #FF00C8; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 6px; }
  .bullet-list { font-size: 12px; line-height: 1.6; }
  .bullet-list .lbl { font-weight: 700; color: #555555; }

  /* ── CTA ── */
  .cta-block {
    border: 1px solid #FF00C8; border-radius: 4px;
    padding: 10px 14px; margin: 8px 0;
    background: #FFF5FD; page-break-inside: avoid;
  }
  .cta-title { font-size: 11px; font-weight: 800; color: #FF00C8; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 6px; }

  /* ── Extras ── */
  .extras-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px; }
  .extra-card { background: #F5F5F7; border-radius: 4px; padding: 10px 14px; font-size: 12px; }
  .extra-card .extra-label { font-size: 10px; font-weight: 700; color: #00C5C5; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 4px; }
  .legenda-box { background: #F0FFF4; border: 1px solid #00E5E5; border-radius: 4px; padding: 10px 14px; margin: 10px 0; font-size: 12px; color: #111111; line-height: 1.6; }
  .hashtag { font-size: 12px; color: #555555; margin-top: 6px; }
  .checklist-ul { padding-left: 0; margin: 0; list-style: none; }
  .checklist-ul li::before { content: "✓  "; color: #FF00C8; font-weight: 700; }
  .checklist-ul li { font-size: 12px; line-height: 1.9; color: #333333; }

  /* ── Versão cliente card ── */
  .approve-box { background: #FFFBEB; border: 1px solid #FCD34D; border-radius: 4px; padding: 10px 14px; margin-top: 10px; }
  .approve-label { font-size: 10px; font-weight: 700; color: #92400E; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 6px; }

  /* ── Cronograma ── */
  .schedule-box {
    margin: 10px 0 0; padding: 10px 14px;
    border: 1px solid #B8EEEE; border-radius: 4px; background: #F4FFFF;
    font-size: 12px; line-height: 1.55;
    page-break-inside: avoid;
  }
  .schedule-title {
    color: #008E8E; font-size: 10px; font-weight: 800;
    letter-spacing: 1px; text-transform: uppercase; margin-bottom: 5px;
  }
  .schedule-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 5px 12px; }
  .schedule-grid .full { grid-column: 1 / -1; }
  .schedule-box .lbl { font-weight: 700; color: #555555; }

  /* ── Divisor ── */
  .hr { border: none; border-top: 1px solid #E5E5E5; margin: 11px 0; }

  /* ── Rodapé ── */
  .doc-footer {
    margin-top: 32px; padding: 12px 48px;
    border-top: 2px solid #111111;
    display: flex; justify-content: space-between; align-items: center;
    font-size: 10px; color: #555555;
  }
  .doc-footer .footer-brand { font-weight: 900; color: #111111; }
  .doc-footer .footer-accent { color: #FF00C8; }

  @media print {
    .video-header, .accent-bar { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
`;

// ─── Layout helpers ───────────────────────────────────────────────────────────

function todayBR() {
  return new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
}

function docHeader(versaoLabel, clienteNome, canal, total) {
  return `
  <div data-pdf-block>
  <div class="doc-header">
    <div>
      <img src="/next-logo-black.webp" alt="Next" style="height: 32px; object-fit: contain; margin-bottom: 8px;">
      <div style="font-size: 11px; color: #555555; letter-spacing: 2px; text-transform: uppercase; margin-top: 4px;">Assistente de Roteiros IA · Next</div>
    </div>
    <div class="doc-meta">
      Gerado em: ${todayBR()}
    </div>
  </div>
  <div class="accent-bar"></div>
  <div class="doc-title-section">
    <div class="doc-version-label">${esc(versaoLabel)}</div>
    <div class="doc-main-title">Roteiros de Conteúdo</div>
    <div class="doc-sub-info">
      ${clienteNome ? `Cliente: <strong>${esc(clienteNome)}</strong> &nbsp;·&nbsp; ` : ""}
      ${canal ? `Canal: <strong>${esc(canal)}</strong> &nbsp;·&nbsp; ` : ""}
      ${total} vídeo${total !== 1 ? "s" : ""}
    </div>
  </div>
  </div>`;
}

function docFooter() {
  return `
  <div class="doc-footer" data-pdf-footer>
    <div><span class="footer-brand">NEXT.</span> Documento gerado pelo <span class="footer-accent">Assistente de Roteiros IA</span></div>
    <div>${todayBR()}</div>
  </div>`;
}

function renderPlanSummary(videos) {
  if (!videos?.length || videos.length < 2) return "";
  const rows = videos.map((v) => `
    <div class="plan-row">
      <div class="plan-num">V${v.num}</div>
      <div class="plan-title">${esc(v.titulo || `Vídeo ${v.num}`)}</div>
      <div class="plan-role">${esc(v.papel_planejamento || v.abordagem || "Conteúdo do planejamento")}</div>
      <div class="plan-duration">${esc(v.duracao_alvo || "até 40s")}</div>
    </div>`).join("");
  return `
    <div class="plan-summary" data-pdf-block data-pdf-split>
      <div class="plan-summary-title">Visão do planejamento</div>
      ${rows}
    </div>`;
}

function renderCronograma(v, compact = false) {
  const c = v.cronograma;
  if (!c) return "";
  if (compact) {
    const when = [c.data, c.horario].filter(Boolean).join(" às ");
    return `
      <div class="schedule-box" data-pdf-block>
        <div class="schedule-title">Sugestão de postagem</div>
        ${when ? `<div><span class="lbl">Postar em:</span> <strong>${esc(when)}</strong></div>` : ""}
        ${c.objetivo ? `<div style="margin-top:4px"><span class="lbl">Objetivo:</span> ${esc(c.objetivo)}</div>` : ""}
      </div>`;
  }
  return `
    <div class="schedule-box" data-pdf-block>
      <div class="schedule-title">Cronograma de postagem</div>
      <div class="schedule-grid">
        ${c.data ? `<div><span class="lbl">Data sugerida:</span> ${esc(c.data)}</div>` : ""}
        ${c.horario ? `<div><span class="lbl">Horário sugerido:</span> ${esc(c.horario)}</div>` : ""}
        ${c.canal ? `<div><span class="lbl">Canal:</span> ${esc(c.canal)}</div>` : ""}
        ${c.objetivo ? `<div><span class="lbl">Objetivo:</span> ${esc(c.objetivo)}</div>` : ""}
        ${c.observacao ? `<div class="full"><span class="lbl">Observação estratégica:</span> ${esc(c.observacao)}</div>` : ""}
      </div>
    </div>`;
}

// ─── Versão Cliente ───────────────────────────────────────────────────────────

function renderVideoCliente(v) {
  const takes = [v.take1, v.take2, v.take3].filter(Boolean);
  const cenaLabels = ["Cena 1", "Cena 2", "Cena 3"];

  const cenas = takes.map((t, i) => `
    <div class="take-block" data-pdf-block${v.cta && i === takes.length - 1 ? ' data-pdf-keep-with-next data-pdf-keep-with-next-lines="5" data-pdf-break-gutter="8"' : ""}>
      <div class="take-title">${cenaLabels[i]}</div>
      <div class="bullet-list">
        ${t.imagem ? `<div><span class="lbl">Imagem:</span> ${esc(t.imagem)}</div>` : ""}
        ${t.fala && t.fala !== "N/A" ? `<div style="margin-top:6px"><span class="lbl">Fala/narração:</span><br><em>${esc(t.fala)}</em></div>` : ""}
      </div>
    </div>`).join("");

  const ctaHtml = v.cta ? `
    <div class="cta-block" data-pdf-block${v.versao_cliente ? ' data-pdf-keep-with-next data-pdf-keep-with-next-lines="4" data-pdf-break-gutter="6"' : ""}>
      <div class="cta-title">Chamada final</div>
      <div class="bullet-list">
        ${v.cta.imagem ? `<div><span class="lbl">Imagem:</span> ${esc(v.cta.imagem)}</div>` : ""}
        ${v.cta.fala && v.cta.fala !== "N/A" ? `<div style="margin-top:6px"><span class="lbl">Fala/narração:</span><br><em>${esc(v.cta.fala)}</em></div>` : ""}
        ${v.cta.cta ? `<div style="margin-top:6px"><span class="lbl">Ação:</span> <strong>${esc(v.cta.cta)}</strong></div>` : ""}
      </div>
    </div>` : "";

  const aprovarItems = v.versao_cliente
    ? `<li>${esc(v.versao_cliente)}</li>`
    : "";

  return `
    <div class="video-section" data-pdf-block data-pdf-prefer-page>
      <div class="video-header" data-pdf-block data-pdf-keep-with-next>
        <div>
          <div class="video-num">Vídeo ${v.num}</div>
          <div class="video-title">${esc(v.titulo || `Vídeo ${v.num}`)}</div>
        </div>
      </div>
      <div class="video-body">
        ${v.objetivo ? `<div class="field-row"><span class="field-label">Objetivo</span><span class="field-value">${esc(v.objetivo)}</span></div>` : ""}
        ${v.produto ? `<div class="field-row"><span class="field-label">Produto</span><span class="field-value">${esc(v.produto)}</span></div>` : ""}
        ${v.ideia ? `<div class="field-row"><span class="field-label">Ideia do vídeo</span><span class="field-value">${esc(v.ideia)}</span></div>` : ""}
        ${v.gancho ? `<div class="gancho-box">"${esc(v.gancho)}"</div>` : ""}
        ${cenas}
        ${ctaHtml}
        ${renderCronograma(v, true)}
        ${aprovarItems ? `<div class="approve-box" data-pdf-block><div class="approve-label">O que aprovar</div><ul class="checklist-ul">${aprovarItems}</ul></div>` : ""}
      </div>
    </div>`;
}

// ─── Versão Videomaker ────────────────────────────────────────────────────────

function renderTakeVM(t, num, { keepWithCTA = false } = {}) {
  if (!t) return "";
  return `
    <div class="take-block" data-pdf-block${keepWithCTA ? ' data-pdf-keep-with-next data-pdf-keep-with-next-lines="6" data-pdf-break-gutter="8"' : ""}>
      <div class="take-title">Take ${num}</div>
      <div class="bullet-list">
        ${t.funcao ? `<div><span class="lbl">Função:</span> ${esc(t.funcao)}</div>` : ""}
        ${t.imagem ? `<div><span class="lbl">Imagem:</span> ${esc(t.imagem)}</div>` : ""}
        ${t.enquadramento ? `<div><span class="lbl">Enquadramento:</span> ${esc(t.enquadramento)}</div>` : ""}
        ${t.texto_tela ? `<div><span class="lbl">Texto na tela:</span> ${esc(t.texto_tela)}</div>` : ""}
        ${t.audio ? `<div><span class="lbl">Áudio:</span> ${esc(t.audio)}</div>` : ""}
        ${t.fala && t.fala !== "N/A" ? `<div><span class="lbl">Fala/narração:</span> <em>${esc(t.fala)}</em></div>` : ""}
        ${t.tempo ? `<div><span class="lbl">Tempo:</span> ${esc(t.tempo)}</div>` : ""}
      </div>
    </div>`;
}

function renderVideoVM(v) {
  const takeEntries = [
    { take: v.take1, num: 1 },
    { take: v.take2, num: 2 },
    { take: v.take3, num: 3 },
  ].filter((entry) => Boolean(entry.take));
  const lastTakeNum = takeEntries.at(-1)?.num;
  const takesHtml = takeEntries
    .map(({ take, num }) => renderTakeVM(take, num, { keepWithCTA: Boolean(v.cta) && num === lastTakeNum }))
    .join("");

  const ctaHtml = v.cta ? `
    <div class="cta-block" data-pdf-block>
      <div class="cta-title">CTA Final</div>
      <div class="bullet-list">
        ${v.cta.imagem ? `<div><span class="lbl">Imagem:</span> ${esc(v.cta.imagem)}</div>` : ""}
        ${v.cta.enquadramento ? `<div><span class="lbl">Enquadramento:</span> ${esc(v.cta.enquadramento)}</div>` : ""}
        ${v.cta.texto_tela ? `<div><span class="lbl">Texto na tela:</span> ${esc(v.cta.texto_tela)}</div>` : ""}
        ${v.cta.audio ? `<div><span class="lbl">Áudio:</span> ${esc(v.cta.audio)}</div>` : ""}
        ${v.cta.fala && v.cta.fala !== "N/A" ? `<div><span class="lbl">Fala/narração:</span> <em>${esc(v.cta.fala)}</em></div>` : ""}
        ${v.cta.cta ? `<div><span class="lbl">CTA:</span> <strong>${esc(v.cta.cta)}</strong></div>` : ""}
      </div>
    </div>` : "";

  const checklistItems = v.checklist
    ? v.checklist.split(/[\n•\-]/).filter(s => s.trim()).map(s => `<li>${esc(s.trim())}</li>`).join("")
    : "";

  return `
    <div class="video-section" data-pdf-block data-pdf-prefer-page>
      <div class="video-header" data-pdf-block data-pdf-keep-with-next>
        <div>
          <div class="video-num">Vídeo ${v.num}</div>
          <div class="video-title">${esc(v.titulo || `Vídeo ${v.num}`)}</div>
        </div>
        ${v.funil ? `<div style="text-align:right;font-size:11px;color:#00E5E5;font-weight:700">${esc(v.funil)}</div>` : ""}
      </div>
      <div class="video-body">
        ${v.abordagem ? `<div class="field-row"><span class="field-label">Abordagem</span><span class="field-value">${esc(v.abordagem)}</span></div>` : ""}
        ${v.objetivo ? `<div class="field-row"><span class="field-label">Objetivo</span><span class="field-value">${esc(v.objetivo)}</span></div>` : ""}
        ${v.publico ? `<div class="field-row"><span class="field-label">Público</span><span class="field-value">${esc(v.publico)}</span></div>` : ""}
        ${v.produto ? `<div class="field-row"><span class="field-label">Produto</span><span class="field-value">${esc(v.produto)}</span></div>` : ""}
        ${v.ideia ? `<div class="field-row"><span class="field-label">Ideia central</span><span class="field-value">${esc(v.ideia)}</span></div>` : ""}
        ${v.gancho ? `<div class="gancho-box">"${esc(v.gancho)}"</div>` : ""}
        <div class="hr"></div>
        ${takesHtml}
        ${ctaHtml}
        ${renderCronograma(v, false)}
        <div class="hr"></div>
        <div class="extras-grid" data-pdf-block>
          ${v.edicao ? `<div class="extra-card"><div class="extra-label">Edição</div>${esc(v.edicao)}</div>` : ""}
          ${v.musica ? `<div class="extra-card"><div class="extra-label">Música/trilha</div>${esc(v.musica)}</div>` : ""}
        </div>
        ${v.legenda ? `<div class="legenda-box"><strong>Legenda:</strong> ${esc(v.legenda)}</div>` : ""}
        ${v.hashtags ? `<div class="hashtag">${esc(v.hashtags)}</div>` : ""}
        <div data-pdf-block data-pdf-split>
          ${checklistItems ? `<div style="margin-top:10px"><div class="extra-label" style="color:#00C5C5">Checklist videomaker</div><ul class="checklist-ul" data-pdf-block data-pdf-split style="margin-top:4px">${checklistItems}</ul></div>` : ""}
          ${v.versao_cliente ? `<div style="margin-top:8px;padding:10px 14px;background:#F0FFF4;border:1px solid #00E5E5;border-radius:4px;font-size:12px"><strong style="font-size:10px;text-transform:uppercase;letter-spacing:1px;color:#00897B">Versão cliente:</strong> ${esc(v.versao_cliente)}</div>` : ""}
        </div>
      </div>
    </div>`;
}

// Observação: não existe fallback de exportação em texto livre.
// O PDF deve sair somente no layout formatado de roteiros.

// ─── Open PDF window ──────────────────────────────────────────────────────────

function openPDF(htmlBody, title, previewOptions = {}) {
  return previewPdfHtml({ ...previewOptions, title, html: `
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <title>${esc(title)}</title>
  <style>${BASE_CSS}</style>
</head>
<body>
  ${htmlBody}
</body>
</html>` });
}

// ─── Public API ───────────────────────────────────────────────────────────────

function assertValidRoteirosForPDF(videos) {
  if (!videos || videos.length === 0) {
    alert(
      "Não foi possível montar o PDF formatado. A resposta atual não está no formato de roteiro completo. Gere os roteiros finais primeiro ou peça para a IA reformatar em: Vídeo 1, Take 1, Take 2, CTA final, Cronograma e Checklist."
    );
    return false;
  }

  const invalid = videos.find((v) => {
    const hasBasic = v.titulo || v.gancho || v.ideia || v.objetivo;
    const hasScene = v.take1 || v.take2 || v.cta;
    return !hasBasic || !hasScene;
  });

  if (invalid) {
    alert(
      "O conteúdo encontrado parece incompleto para exportar no layout de roteiro. Peça para a IA reformatar os roteiros completos antes de baixar o PDF."
    );
    return false;
  }

  return true;
}

export function exportPDFCliente(text, clienteNome = "", canal = "", previewOptions = {}) {
  const videos = parseRoteirosFromText(normalizeAIContent(text));
  if (!assertValidRoteirosForPDF(videos)) return;

  const header = docHeader("Versão Cliente — Para Aprovação", clienteNome, canal, videos.length);
  const cards = videos.map(v => renderVideoCliente(v)).join("");
  return openPDF(`${header}${cards}${docFooter()}`, "Roteiros — Versão Cliente", previewOptions);
}

export function exportPDFVideomaker(text, clienteNome = "", canal = "", previewOptions = {}) {
  const videos = parseRoteirosFromText(normalizeAIContent(text));
  if (!assertValidRoteirosForPDF(videos)) return;

  const header = docHeader("Versão Videomaker — Produção", clienteNome, canal, videos.length);
  const cards = videos.map(v => renderVideoVM(v)).join("");
  return openPDF(`${header}${cards}${docFooter()}`, "Roteiros — Versão Videomaker", previewOptions);
}
