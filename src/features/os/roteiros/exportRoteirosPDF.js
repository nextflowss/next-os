// @ts-nocheck
/**
 * exportRoteirosPDF.js
 * Exporta roteiros do Assistente de Roteiros IA em duas versões:
 *  - Cliente: linguagem simples, para aprovação
 *  - Videomaker: completo, técnico, para produção
 */

// ─── Helpers ──────────────────────────────────────────────────────────────────

function esc(text) {
  if (!text) return "";
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Extrai campo "**Nome:** valor" de um bloco de texto */
function extractField(text, fieldName) {
  const escaped = fieldName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`\\*\\*${escaped}:\\*\\*\\s*(.+?)(?=\\n\\*\\*|\\n---|\n\n|$)`, "s");
  const m = text.match(regex);
  return m ? m[1].trim().replace(/\*\*/g, "").replace(/\*/g, "") : "";
}

/** Extrai campo "- Nome: valor" de bloco de take */
function extractBullet(text, fieldName) {
  const escaped = fieldName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`- ${escaped}:\\s*(.+?)(?=\\n-|$)`, "s");
  const m = text.match(regex);
  return m ? m[1].trim().replace(/\*\*/g, "").replace(/\*/g, "") : "";
}

/** Divide o texto em blocos por vídeo */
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

/** Parse de um bloco de take (retorna null se for N/A) */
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

/** Parse do CTA final */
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

/** Parse de um bloco de vídeo completo */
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
    edicao: extractField(c, "Sugestão de edição"),
    musica: extractField(c, "Sugestão de música/trilha"),
    legenda: extractField(c, "Legenda"),
    hashtags: extractField(c, "Hashtags"),
    checklist: extractField(c, "Checklist para o videomaker gravar"),
    versao_cliente: extractField(c, "Versão resumida para enviar ao cliente"),
  };
}

/** Parse de todos os vídeos de uma resposta de texto */
export function parseRoteirosFromText(text) {
  const blocks = splitVideoBlocks(text);
  return blocks.map(parseVideo).filter(v => v.titulo || v.gancho || v.ideia);
}

// ─── Shared HTML helpers ───────────────────────────────────────────────────────

function todayBR() {
  return new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
}

function coverPage(titulo, versaoLabel, clienteNome, canal, total) {
  return `
    <div class="cover page-break">
      <div class="cover-brand">NEXT AGÊNCIA</div>
      <div class="cover-title">${esc(titulo)}</div>
      <div class="cover-version">${esc(versaoLabel)}</div>
      <div class="cover-meta">
        ${clienteNome ? `<div><strong>Cliente:</strong> ${esc(clienteNome)}</div>` : ""}
        ${canal ? `<div><strong>Canal:</strong> ${esc(canal)}</div>` : ""}
        <div><strong>Quantidade de vídeos:</strong> ${total}</div>
        <div><strong>Data:</strong> ${todayBR()}</div>
      </div>
    </div>`;
}

const BASE_CSS = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: Arial, sans-serif; color: #1a1a2e; background: #fff; }
  .cover {
    background: linear-gradient(135deg, #d6167a 0%, #7c3aed 100%);
    color: white; padding: 80px 60px 60px;
    display: flex; flex-direction: column; justify-content: center;
    min-height: 100vh;
  }
  .cover-brand { font-size: 13px; font-weight: 700; letter-spacing: 4px; text-transform: uppercase; opacity: 0.8; margin-bottom: 32px; }
  .cover-title { font-size: 42px; font-weight: 900; line-height: 1.15; margin-bottom: 16px; }
  .cover-version { font-size: 20px; opacity: 0.85; margin-bottom: 40px; font-weight: 500; }
  .cover-meta { font-size: 14px; opacity: 0.8; border-top: 1px solid rgba(255,255,255,0.3); padding-top: 24px; line-height: 2; }
  .page-break { page-break-after: always; }
  .section { padding: 48px 60px; max-width: 860px; margin: 0 auto; }
  .video-card { margin: 40px 0; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden; }
  .video-header {
    background: linear-gradient(90deg, #d6167a15 0%, #7c3aed15 100%);
    border-left: 4px solid #d6167a; padding: 20px 24px;
  }
  .video-num { font-size: 11px; font-weight: 700; letter-spacing: 3px; text-transform: uppercase; color: #d6167a; margin-bottom: 4px; }
  .video-title { font-size: 20px; font-weight: 800; color: #1a1a2e; }
  .video-body { padding: 24px; }
  .field-row { display: flex; gap: 8px; margin-bottom: 10px; font-size: 13px; }
  .field-label { font-weight: 700; color: #4a4a6a; min-width: 120px; flex-shrink: 0; }
  .field-value { color: #1a1a2e; line-height: 1.5; }
  .gancho-box { background: #fdf2f8; border: 1px solid #f9a8d4; border-radius: 8px; padding: 14px 18px; margin: 16px 0; font-size: 15px; font-weight: 600; color: #831843; font-style: italic; }
  .take-block { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 16px 20px; margin: 12px 0; }
  .take-title { font-size: 13px; font-weight: 800; color: #7c3aed; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 10px; }
  .bullet-list { font-size: 13px; line-height: 1.8; }
  .bullet-list span.lbl { font-weight: 600; color: #4a4a6a; }
  .cta-block { background: linear-gradient(90deg, #d6167a10, #7c3aed10); border: 1px solid #d6167a30; border-radius: 8px; padding: 16px 20px; margin: 12px 0; }
  .cta-title { font-size: 13px; font-weight: 800; color: #d6167a; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 10px; }
  .divider { border: none; border-top: 2px solid #e5e7eb; margin: 32px 0; }
  .tag-row { font-size: 12px; color: #6b7280; margin-top: 8px; }
  .legenda-box { background: #f0fdf4; border: 1px solid #86efac; border-radius: 8px; padding: 12px 16px; margin: 12px 0; font-size: 13px; color: #166534; line-height: 1.6; }
  .checklist-box { font-size: 13px; line-height: 2; padding-left: 16px; }
  .checklist-box li { list-style: "✓  "; color: #374151; }
  footer { background: #1a1a2e; color: white; text-align: center; padding: 16px; font-size: 11px; margin-top: 48px; }
  @media print {
    .cover, .video-header { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    footer { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }`;

// ─── HTML — Versão Cliente ─────────────────────────────────────────────────────

function renderVideoCliente(v, idx) {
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

  const aprovarItems = [
    v.produto && `<li>${esc(v.produto)}</li>`,
    v.versao_cliente && `<li>${esc(v.versao_cliente)}</li>`,
  ].filter(Boolean).join("");

  return `
    <div class="video-card ${idx > 0 ? "page-break" : ""}">
      <div class="video-header">
        <div class="video-num">Vídeo ${v.num}</div>
        <div class="video-title">${esc(v.titulo || `Vídeo ${v.num}`)}</div>
      </div>
      <div class="video-body">
        ${v.objetivo ? `<div class="field-row"><span class="field-label">Objetivo:</span><span class="field-value">${esc(v.objetivo)}</span></div>` : ""}
        ${v.produto ? `<div class="field-row"><span class="field-label">Produto:</span><span class="field-value">${esc(v.produto)}</span></div>` : ""}
        ${v.ideia ? `<div class="field-row"><span class="field-label">Ideia do vídeo:</span><span class="field-value">${esc(v.ideia)}</span></div>` : ""}
        ${v.gancho ? `<div class="gancho-box">"${esc(v.gancho)}"</div>` : ""}
        ${cenas}
        ${ctaHtml}
        ${aprovarItems ? `<div style="margin-top:16px;padding:12px 16px;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;"><div style="font-weight:700;font-size:12px;color:#92400e;margin-bottom:8px;text-transform:uppercase;letter-spacing:1px;">O que aprovar</div><ul class="checklist-box">${aprovarItems}</ul></div>` : ""}
      </div>
    </div>`;
}

// ─── HTML — Versão Videomaker ─────────────────────────────────────────────────

function renderTakeVM(t, num) {
  if (!t) return `<div class="take-block"><div class="take-title">Take ${num}</div><div style="font-size:12px;color:#9ca3af">Não necessário</div></div>`;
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

function renderVideoVM(v, idx) {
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
    <div class="video-card ${idx > 0 ? "page-break" : ""}">
      <div class="video-header">
        <div class="video-num">Vídeo ${v.num}</div>
        <div class="video-title">${esc(v.titulo || `Vídeo ${v.num}`)}</div>
      </div>
      <div class="video-body">
        ${v.abordagem ? `<div class="field-row"><span class="field-label">Abordagem:</span><span class="field-value">${esc(v.abordagem)}</span></div>` : ""}
        ${v.funil ? `<div class="field-row"><span class="field-label">Etapa do funil:</span><span class="field-value">${esc(v.funil)}</span></div>` : ""}
        ${v.objetivo ? `<div class="field-row"><span class="field-label">Objetivo:</span><span class="field-value">${esc(v.objetivo)}</span></div>` : ""}
        ${v.publico ? `<div class="field-row"><span class="field-label">Público:</span><span class="field-value">${esc(v.publico)}</span></div>` : ""}
        ${v.produto ? `<div class="field-row"><span class="field-label">Produto:</span><span class="field-value">${esc(v.produto)}</span></div>` : ""}
        ${v.ideia ? `<div class="field-row"><span class="field-label">Ideia central:</span><span class="field-value">${esc(v.ideia)}</span></div>` : ""}
        ${v.gancho ? `<div class="gancho-box">"${esc(v.gancho)}"</div>` : ""}
        <div style="font-size:12px;font-weight:700;color:#4a4a6a;text-transform:uppercase;letter-spacing:1px;margin:16px 0 8px">Roteiro por takes</div>
        ${renderTakeVM(v.take1, 1)}
        ${renderTakeVM(v.take2, 2)}
        ${v.take3 ? renderTakeVM(v.take3, 3) : ""}
        ${ctaHtml}
        <hr class="divider">
        ${v.edicao ? `<div class="field-row"><span class="field-label">Edição:</span><span class="field-value">${esc(v.edicao)}</span></div>` : ""}
        ${v.musica ? `<div class="field-row"><span class="field-label">Música/trilha:</span><span class="field-value">${esc(v.musica)}</span></div>` : ""}
        ${v.legenda ? `<div class="legenda-box"><strong>Legenda:</strong> ${esc(v.legenda)}</div>` : ""}
        ${v.hashtags ? `<div class="tag-row">${esc(v.hashtags)}</div>` : ""}
        ${checklistItems ? `<div style="margin-top:12px"><div style="font-size:12px;font-weight:700;color:#4a4a6a;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px">Checklist</div><ul class="checklist-box">${checklistItems}</ul></div>` : ""}
        ${v.versao_cliente ? `<div style="margin-top:12px;padding:12px 16px;background:#f0fdf4;border:1px solid #86efac;border-radius:8px;font-size:12px"><strong>Versão para o cliente:</strong> ${esc(v.versao_cliente)}</div>` : ""}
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
  <footer>Next Agência Digital &nbsp;·&nbsp; ${todayBR()} &nbsp;·&nbsp; Documento gerado automaticamente</footer>
  <script>window.onload = function() { setTimeout(function(){ window.print(); }, 400); }<\/script>
</body>
</html>`);
  win.document.close();
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Exporta PDF versão Cliente a partir do texto de roteiros gerado pela IA.
 * @param {string} text - Texto markdown dos roteiros
 * @param {string} [clienteNome] - Nome do cliente (opcional)
 * @param {string} [canal] - Canal principal (opcional)
 */
export function exportPDFCliente(text, clienteNome = "", canal = "") {
  const videos = parseRoteirosFromText(text);
  if (videos.length === 0) {
    alert("Não foi possível encontrar roteiros para exportar. Gere ou salve os roteiros primeiro.");
    return;
  }
  const cover = coverPage("Roteiros de Conteúdo", "Versão Cliente — Para Aprovação", clienteNome, canal, videos.length);
  const cards = videos.map((v, i) => renderVideoCliente(v, i)).join("");
  openPDF(`${cover}<div class="section">${cards}</div>`, "Roteiros — Versão Cliente");
}

/**
 * Exporta PDF versão Videomaker a partir do texto de roteiros gerado pela IA.
 * @param {string} text - Texto markdown dos roteiros
 * @param {string} [clienteNome] - Nome do cliente (opcional)
 * @param {string} [canal] - Canal principal (opcional)
 */
export function exportPDFVideomaker(text, clienteNome = "", canal = "") {
  const videos = parseRoteirosFromText(text);
  if (videos.length === 0) {
    alert("Não foi possível encontrar roteiros para exportar. Gere ou salve os roteiros primeiro.");
    return;
  }
  const cover = coverPage("Roteiros de Conteúdo", "Versão Videomaker — Produção", clienteNome, canal, videos.length);
  const cards = videos.map((v, i) => renderVideoVM(v, i)).join("");
  openPDF(`${cover}<div class="section">${cards}</div>`, "Roteiros — Versão Videomaker");
}