// @ts-nocheck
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

function extractField(text, fieldName) {
  const escaped = fieldName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`\\*\\*${escaped}:\\*\\*\\s*(.+?)(?=\\n\\*\\*|\\n---|\\n\\n|$)`, "s");
  const m = text.match(regex);
  return m ? m[1].trim().replace(/\*\*/g, "").replace(/\*/g, "") : "";
}

function extractBullet(text, fieldName) {
  const escaped = fieldName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`- ${escaped}:\\s*(.+?)(?=\\n-|$)`, "s");
  const m = text.match(regex);
  return m ? m[1].trim().replace(/\*\*/g, "").replace(/\*/g, "") : "";
}

function splitVideoBlocks(text) {
  const positions = [];
  const regex = /\*\*Vídeo (\d+)\*\*/g;
  let m;
  while ((m = regex.exec(text)) !== null) {
    positions.push({ index: m.index, num: parseInt(m[1], 10) });
  }
  return positions.map((pos, i) => ({
    num: pos.num,
    content: text.slice(pos.index, i + 1 < positions.length ? positions[i + 1].index : text.length),
  }));
}

function parseTake(videoContent, takeNum) {
  const next = takeNum + 1;
  const regex = new RegExp(
    `\\*\\*Take ${takeNum}:\\*\\*([\\s\\S]*?)(?=\\*\\*Take ${next}:|\\*\\*CTA final|\\*\\*Sugest|$)`,
    "i"
  );
  const m = videoContent.match(regex);
  if (!m) return null;
  const raw = m[1].trim();
  if (/^N\/A/i.test(raw)) return null;
  return {
    funcao: extractBullet(raw, "Função do take"),
    imagem: extractBullet(raw, "Imagem"),
    enquadramento: extractBullet(raw, "Enquadramento"),
    texto_tela: extractBullet(raw, "Texto na tela"),
    audio: extractBullet(raw, "Áudio"),
    fala: extractBullet(raw, "Fala/narração"),
    tempo: extractBullet(raw, "Tempo"),
  };
}

function parseCTA(videoContent) {
  const regex = /\*\*CTA final:\*\*([\s\S]*?)(?=\*\*Sugest|\*\*Legenda|$)/i;
  const m = videoContent.match(regex);
  if (!m) return null;
  const raw = m[1];
  return {
    imagem: extractBullet(raw, "Imagem"),
    enquadramento: extractBullet(raw, "Enquadramento"),
    texto_tela: extractBullet(raw, "Texto na tela"),
    audio: extractBullet(raw, "Áudio"),
    fala: extractBullet(raw, "Fala/narração"),
    cta: extractBullet(raw, "CTA"),
  };
}


function parseCronograma(videoContent) {
  const regex = /\*\*Cronograma de postagem:\*\*([\s\S]*?)(?=\*\*Sugest|\*\*Legenda|\*\*Hashtags|\*\*Checklist|\*\*Versão|$)/i;
  const m = videoContent.match(regex);
  if (!m) return null;
  const raw = m[1];
  const data = extractBullet(raw, "Data sugerida");
  const horario = extractBullet(raw, "Horário sugerido");
  const canal = extractBullet(raw, "Canal");
  const objetivo = extractBullet(raw, "Objetivo da postagem");
  const observacao = extractBullet(raw, "Observação estratégica");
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
  const blocks = splitVideoBlocks(text);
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
  .doc-title-section { padding: 20px 48px 0; }
  .doc-version-label {
    display: inline-block;
    background: #111111; color: #FFFFFF;
    font-size: 10px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase;
    padding: 3px 10px; border-radius: 2px; margin-bottom: 8px;
  }
  .doc-main-title { font-size: 20px; font-weight: 900; color: #111111; margin-bottom: 4px; }
  .doc-sub-info { font-size: 12px; color: #555555; }

  /* ── Seção de vídeo ── */
  .video-section {
    margin: 20px 40px 0;
    border: 1px solid #E5E5E5;
    border-radius: 6px;
    overflow: hidden;
  }
  .video-section + .video-section { margin-top: 24px; }
  .video-header { page-break-after: avoid; }
  .video-header {
    background: #111111; color: #FFFFFF;
    padding: 14px 20px;
    display: flex; justify-content: space-between; align-items: center;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .video-num { font-size: 10px; font-weight: 700; letter-spacing: 3px; text-transform: uppercase; color: #FF00C8; }
  .video-title { font-size: 16px; font-weight: 800; color: #FFFFFF; margin-top: 2px; }
  .video-body { padding: 18px 20px; }

  /* ── Campos ── */
  .field-row { display: flex; gap: 8px; margin-bottom: 8px; font-size: 12px; }
  .field-label { font-weight: 700; color: #555555; min-width: 110px; flex-shrink: 0; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; }
  .field-value { color: #111111; line-height: 1.5; }

  /* ── Gancho ── */
  .gancho-box {
    border-left: 3px solid #FF00C8;
    background: #FFF5FD;
    padding: 10px 14px; margin: 12px 0;
    font-size: 14px; font-weight: 600; color: #111111; font-style: italic;
  }

  /* ── Blocos de take ── */
  .take-block { background: #F5F5F7; border-radius: 4px; padding: 12px 16px; margin: 10px 0; page-break-inside: avoid; }
  .take-title { font-size: 11px; font-weight: 800; color: #FF00C8; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 8px; }
  .take-na { font-size: 11px; color: #999999; font-style: italic; }
  .bullet-list { font-size: 12px; line-height: 1.8; }
  .bullet-list .lbl { font-weight: 700; color: #555555; }

  /* ── CTA ── */
  .cta-block {
    border: 1px solid #FF00C8; border-radius: 4px;
    padding: 12px 16px; margin: 10px 0;
    background: #FFF5FD; page-break-inside: avoid;
  }
  .cta-title { font-size: 11px; font-weight: 800; color: #FF00C8; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 8px; }

  /* ── Extras ── */
  .extras-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 14px; }
  .extra-card { background: #F5F5F7; border-radius: 4px; padding: 10px 14px; font-size: 12px; }
  .extra-card .extra-label { font-size: 10px; font-weight: 700; color: #00C5C5; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 4px; }
  .legenda-box { background: #F0FFF4; border: 1px solid #00E5E5; border-radius: 4px; padding: 10px 14px; margin: 10px 0; font-size: 12px; color: #111111; line-height: 1.6; }
  .hashtag { font-size: 12px; color: #555555; margin-top: 6px; }
  .checklist-ul { padding-left: 0; margin: 0; list-style: none; }
  .checklist-ul li::before { content: "✓  "; color: #FF00C8; font-weight: 700; }
  .checklist-ul li { font-size: 12px; line-height: 1.9; color: #333333; }

  /* ── Versão cliente card ── */
  .approve-box { background: #FFFBEB; border: 1px solid #FCD34D; border-radius: 4px; padding: 10px 14px; margin-top: 12px; }
  .approve-label { font-size: 10px; font-weight: 700; color: #92400E; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 6px; }

  /* ── Divisor ── */
  .hr { border: none; border-top: 1px solid #E5E5E5; margin: 14px 0; }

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
  <div class="doc-header">
    <div>
      <img src="https://media.base44.com/images/public/69caf8088ce80d700995055d/bafa0e69f_15.png" alt="Next Agência" style="height: 32px; object-fit: contain; margin-bottom: 8px;">
      <div style="font-size: 11px; color: #555555; letter-spacing: 2px; text-transform: uppercase; margin-top: 4px;">Assistente de Roteiros IA · Next Agência</div>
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
  </div>`;
}

function docFooter() {
  return `
  <div class="doc-footer">
    <div><span class="footer-brand">NEXT.</span> Documento gerado pelo <span class="footer-accent">Assistente de Roteiros IA</span></div>
    <div>${todayBR()}</div>
  </div>`;
}


function renderCronograma(v, compact = false) {
  const c = v.cronograma;
  if (!c) return "";
  if (compact) {
    const when = [c.data, c.horario].filter(Boolean).join(" às ");
    return `
      <div class="schedule-box">
        <div class="schedule-title">Sugestão de postagem</div>
        ${when ? `<div><span class="lbl">Postar em:</span> <strong>${esc(when)}</strong></div>` : ""}
        ${c.objetivo ? `<div style="margin-top:4px"><span class="lbl">Objetivo:</span> ${esc(c.objetivo)}</div>` : ""}
      </div>`;
  }
  return `
    <div class="schedule-box">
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
    <div class="take-block">
      <div class="take-title">${cenaLabels[i]}</div>
      <div class="bullet-list">
        ${t.imagem ? `<div><span class="lbl">Imagem:</span> ${esc(t.imagem)}</div>` : ""}
        ${t.fala && t.fala !== "N/A" ? `<div style="margin-top:6px"><span class="lbl">Fala/narração:</span><br><em>${esc(t.fala)}</em></div>` : ""}
      </div>
    </div>`).join("");

  const ctaHtml = v.cta ? `
    <div class="cta-block">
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
    <div class="video-section">
      <div class="video-header">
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
        ${aprovarItems ? `<div class="approve-box"><div class="approve-label">O que aprovar</div><ul class="checklist-ul">${aprovarItems}</ul></div>` : ""}
      </div>
    </div>`;
}

// ─── Versão Videomaker ────────────────────────────────────────────────────────

function renderTakeVM(t, num) {
  if (!t) return `
    <div class="take-block">
      <div class="take-title">Take ${num}</div>
      <div class="take-na">Não necessário</div>
    </div>`;
  return `
    <div class="take-block">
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
  const ctaHtml = v.cta ? `
    <div class="cta-block">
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
    <div class="video-section">
      <div class="video-header">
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
        ${renderTakeVM(v.take1, 1)}
        ${renderTakeVM(v.take2, 2)}
        ${renderTakeVM(v.take3, 3)}
        ${ctaHtml}
        ${renderCronograma(v, false)}
        <div class="hr"></div>
        <div class="extras-grid">
          ${v.edicao ? `<div class="extra-card"><div class="extra-label">Edição</div>${esc(v.edicao)}</div>` : ""}
          ${v.musica ? `<div class="extra-card"><div class="extra-label">Música/trilha</div>${esc(v.musica)}</div>` : ""}
        </div>
        ${v.legenda ? `<div class="legenda-box"><strong>Legenda:</strong> ${esc(v.legenda)}</div>` : ""}
        ${v.hashtags ? `<div class="hashtag">${esc(v.hashtags)}</div>` : ""}
        <div style="page-break-inside: avoid;">
          ${checklistItems ? `<div style="margin-top:10px"><div class="extra-label" style="color:#00C5C5">Checklist videomaker</div><ul class="checklist-ul" style="margin-top:4px">${checklistItems}</ul></div>` : ""}
          ${v.versao_cliente ? `<div style="margin-top:8px;padding:10px 14px;background:#F0FFF4;border:1px solid #00E5E5;border-radius:4px;font-size:12px"><strong style="font-size:10px;text-transform:uppercase;letter-spacing:1px;color:#00897B">Versão cliente:</strong> ${esc(v.versao_cliente)}</div>` : ""}
        </div>
      </div>
    </div>`;
}

// ─── Open PDF window ──────────────────────────────────────────────────────────

function openPDF(htmlBody, title) {
  const win = window.open("", "_blank");
  if (!win) { alert("Permita pop-ups para baixar o PDF."); return; }
  win.document.write(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <title>${esc(title)}</title>
  <style>${BASE_CSS}</style>
</head>
<body>
  ${htmlBody}
  <script>window.onload = function() { setTimeout(function(){ window.print(); }, 400); }<\/script>
</body>
</html>`);
  win.document.close();
}

// ─── Public API ───────────────────────────────────────────────────────────────

export function exportPDFCliente(text, clienteNome = "", canal = "") {
  const videos = parseRoteirosFromText(text);
  if (videos.length === 0) {
    alert("Não foi possível encontrar roteiros para exportar. Gere ou salve os roteiros primeiro.");
    return;
  }
  const header = docHeader("Versão Cliente — Para Aprovação", clienteNome, canal, videos.length);
  const cards = videos.map(v => renderVideoCliente(v)).join("");
  openPDF(`${header}${cards}${docFooter()}`, "Roteiros — Versão Cliente");
}

export function exportPDFVideomaker(text, clienteNome = "", canal = "") {
  const videos = parseRoteirosFromText(text);
  if (videos.length === 0) {
    alert("Não foi possível encontrar roteiros para exportar. Gere ou salve os roteiros primeiro.");
    return;
  }
  const header = docHeader("Versão Videomaker — Produção", clienteNome, canal, videos.length);
  const cards = videos.map(v => renderVideoVM(v)).join("");
  openPDF(`${header}${cards}${docFooter()}`, "Roteiros — Versão Videomaker");
}
