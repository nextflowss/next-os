// @ts-nocheck
import { buildPdfBlobFromHtml, previewPdfHtml } from "@/services/pdf/pdfDownload";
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

function compactText(text, max = 160) {
  const value = String(text || "").replace(/\s+/g, " ").trim();
  if (value.length <= max) return value;
  return `${value.slice(0, Math.max(0, max - 1)).trim()}…`;
}

function cleanSpokenText(text) {
  return String(text || "")
    .replace(/^\s*["“”']?(?:Fala|Narração)\s*:\s*/i, "")
    .replace(/^["“”']+|["“”']+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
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
  // O CTA termina antes de qualquer seção seguinte. Isso evita vazar
  // "Editor · pós-produção", textos na tela ou legenda para o PDF do cliente.
  const regex = /(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*)?CTA\s*final:?\s*(?:\*\*)?([\s\S]*?)(?=\n\s*(?:#{1,6}\s+|(?:\*\*)?(?:Cronograma|Sugest|Orientação|Trilha|Textos na tela|Legenda|Hashtags|Checklist|Versão|Roteiro para o cliente estudar))|$)/i;
  const m = videoContent.match(regex);
  if (!m) return null;
  const raw = m[1].trim();
  if (/^N\/A\b/i.test(raw)) return null;
  return {
    imagem: extractBullet(raw, "Imagem") || extractField(raw, "Imagem"),
    enquadramento: extractBullet(raw, "Enquadramento") || extractField(raw, "Enquadramento"),
    texto_tela: extractBullet(raw, "Texto na tela") || extractField(raw, "Texto na tela"),
    audio: extractBullet(raw, "Áudio") || extractField(raw, "Áudio"),
    fala: extractBullet(raw, "Fala/narração") || extractBullet(raw, "Fala") || extractField(raw, "Fala/narração") || extractField(raw, "Fala"),
    cta: extractBullet(raw, "CTA") || extractBullet(raw, "Ação") || extractField(raw, "CTA") || extractField(raw, "Ação"),
  };
}

function parseEditorTexts(videoContent) {
  const match = videoContent.match(/(?:^|\n)\s*\*\*Textos na tela:\*\*\s*([\s\S]*?)(?=\n\s*\*\*(?:Orientação de edição|Trilha|Legenda para publicação|Versão resumida)|$)/i);
  if (!match) return {};
  const raw = match[1];
  const result = {};
  for (const item of raw.matchAll(/(?:^|\n)\s*-?\s*(Take\s*\d+|CTA)\s*:\s*(.+)/gi)) {
    const key = item[1].toLowerCase().replace(/\s+/g, "");
    const value = stripMd(item[2]);
    if (/^n\/a$/i.test(value)) continue;
    if (key === "cta") result.cta = value;
    else result[Number(key.replace("take", ""))] = value;
  }
  return result;
}

function parseCronograma(videoContent) {
  const regex = /(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*)?(?:CRONOGRAMA DE POSTAGEM|Cronograma de postagem|SUGESTÃO DE POSTAGEM|Sugestão de postagem):?\s*(?:\*\*)?([\s\S]*?)(?=\n\s*(?:#{1,6}\s*)?(?:\*\*)?(?:Sugestão de edição|Orientação de edição|Legenda|Legenda para publicação|Hashtags|Checklist|Versão resumida|Vídeo\s*\d+)|$)/i;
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
  const editorTexts = parseEditorTexts(c);
  const takes = Array.from({ length: 10 }, (_, index) => parseTake(c, index + 1)).filter(Boolean)
    .map((take, index) => ({ ...take, texto_tela: take.texto_tela || editorTexts[index + 1] || "" }));
  const cta = parseCTA(c);
  if (cta && !cta.texto_tela && editorTexts.cta) cta.texto_tela = editorTexts.cta;
  return {
    num: block.num,
    titulo: extractField(c, "Título do vídeo"),
    formato: extractField(c, "Formato"),
    abordagem: extractField(c, "Abordagem utilizada"),
    tipo_video: extractField(c, "Tipo de vídeo"),
    funil: extractField(c, "Etapa do funil"),
    necessidade_cta: extractField(c, "Necessidade de CTA"),
    objetivo: extractField(c, "Objetivo"),
    publico: extractField(c, "Público"),
    produto: extractField(c, "Produto principal"),
    papel_planejamento: extractField(c, "Papel no planejamento") || extractField(c, "Papel na sequência"),
    duracao_alvo: extractField(c, "Duração alvo") || extractField(c, "Duração estimada"),
    conexao_planejamento: extractField(c, "Conexão com o planejamento") || extractField(c, "Conexão com a sequência"),
    gancho: extractField(c, "Gancho"),
    ideia: extractField(c, "Ideia central"),
    takes,
    take1: takes[0] || null,
    take2: takes[1] || null,
    take3: takes[2] || null,
    cta,
    cronograma: parseCronograma(c),
    edicao: extractField(c, "Orientação de edição") || extractField(c, "Sugestão de edição"),
    musica: extractField(c, "Trilha") || extractField(c, "Sugestão de música/trilha"),
    legenda: extractField(c, "Legenda para publicação") || extractField(c, "Legenda"),
    hashtags: extractField(c, "Hashtags"),
    checklist: extractField(c, "Checklist para o videomaker gravar"),
    versao_cliente: extractField(c, "Versão resumida para enviar ao cliente") || extractField(c, "Versão resumida para o cliente"),
    roteiro_cliente_estudar: extractField(c, "Roteiro para o cliente estudar"),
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

  /* Folha lógica: o paginador mantém cada grupo de 2 vídeos unido. */
  .pdf-sheet { min-height:1100px; padding:18px 42px 12px; break-inside:avoid; }
  .sheet-head { display:flex; justify-content:space-between; align-items:flex-end; border-bottom:2px solid #111; padding-bottom:8px; margin-bottom:9px; }
  .sheet-brand img { height:25px; object-fit:contain; display:block; margin-bottom:4px; }
  .sheet-kicker { font-size:8px; color:#777; letter-spacing:1.5px; text-transform:uppercase; }
  .sheet-side { text-align:right; font-size:8.5px; line-height:1.35; color:#666; }
  .sheet-title { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:8px; }
  .sheet-title h1 { font-size:17px; line-height:1.1; margin:0; font-weight:900; }
  .sheet-label { display:inline-block; border-radius:999px; padding:4px 8px; background:#111; color:#fff; font-size:8px; font-weight:800; letter-spacing:.8px; text-transform:uppercase; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  .sheet-note { margin-bottom:9px; padding:7px 9px; border-radius:6px; background:#F7F7F8; border:1px solid #E7E7E7; font-size:9px; line-height:1.35; color:#555; }
  .sheet-videos { display:grid; grid-template-columns:1fr; gap:10px; }

  /* Cliente: 2 vídeos por página, um abaixo do outro, leitura simples. */
  .client-card { border:1px solid #DEDEDE; border-radius:9px; overflow:hidden; break-inside:avoid; background:#fff; }
  .client-card-head { background:#111; color:#fff; padding:9px 13px; display:flex; justify-content:space-between; gap:10px; align-items:center; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  .client-card-num { color:#FF00C8; font-size:8px; font-weight:900; letter-spacing:1.4px; text-transform:uppercase; }
  .client-card-title { margin-top:2px; font-size:14px; font-weight:900; line-height:1.2; }
  .client-card-duration { color:#00D7D7; font-size:9px; font-weight:900; white-space:nowrap; }
  .client-card-body { padding:11px 13px 12px; font-size:11px; line-height:1.45; }
  .client-card-hook { border-left:4px solid #FF00C8; background:#FFF5FD; padding:8px 10px; margin-bottom:8px; font-size:11.5px; line-height:1.42; font-weight:800; }
  .client-card-grid { display:grid; grid-template-columns:1.15fr .85fr; gap:9px; }
  .client-info { background:#F7F7F8; border-radius:6px; padding:9px 10px; min-height:66px; }
  .client-info.action { background:#F4FFFF; border:1px solid #C8EFEF; }
  .client-card-label { display:block; color:#777; font-size:8.2px; font-weight:900; text-transform:uppercase; letter-spacing:.7px; margin-bottom:3px; }
  .client-card-copy { color:#222; }
  .client-script { margin-top:8px; border:1px solid #E4E4E4; border-radius:6px; overflow:hidden; background:#fff; }
  .client-script-title { padding:6px 9px; background:#F5F5F7; color:#555; font-size:8.2px; font-weight:900; letter-spacing:.7px; text-transform:uppercase; }
  .client-script-body { padding:7px 9px; display:grid; gap:5px; font-size:10.3px; line-height:1.38; }
  .client-script-line { display:grid; grid-template-columns:38px 1fr; gap:6px; align-items:start; }
  .client-script-step { color:#AA0088; font-size:8px; font-weight:900; text-transform:uppercase; padding-top:1px; }
  .client-script-phrase { color:#222; font-style:italic; }
  .client-study-note { margin-top:5px; color:#777; font-size:8.5px; }
  .client-approval { margin-top:8px; padding-top:7px; border-top:1px solid #ECECEC; font-size:8.8px; color:#666; }
  .client-approval strong { color:#333; }

  /* Produção: 2 vídeos por página. Gravação à esquerda; edição/publicação à direita. */
  .prod-card { border:1px solid #DCDCDC; border-radius:9px; overflow:hidden; break-inside:avoid; background:#fff; }
  .prod-card-head { background:#111; color:#fff; padding:8px 11px; display:flex; justify-content:space-between; align-items:center; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  .prod-card-num { color:#FF00C8; font-size:8px; font-weight:900; letter-spacing:1.2px; text-transform:uppercase; }
  .prod-card-title { font-size:13px; line-height:1.2; font-weight:900; margin-top:1px; }
  .prod-card-duration { color:#00D7D7; font-size:9px; font-weight:900; white-space:nowrap; }
  .prod-hook { padding:7px 10px; border-bottom:1px solid #E8E8E8; background:#FFF5FD; font-size:10px; line-height:1.35; font-weight:700; }
  .prod-main-grid { display:grid; grid-template-columns:1.45fr .9fr; min-height:0; }
  .prod-main-grid > div + div { border-left:1px solid #E8E8E8; }
  .role-block { padding:7px 9px; }
  .role-block + .role-block { border-top:1px solid #ECECEC; }
  .role-title { color:#555; font-size:8px; font-weight:900; letter-spacing:.9px; text-transform:uppercase; margin-bottom:5px; }
  .take-row { display:grid; grid-template-columns:37px 1fr; gap:7px; padding:5px 0; border-top:1px solid #F0F0F0; break-inside:avoid; }
  .take-row:first-of-type { border-top:none; }
  .take-badge { color:#FF00C8; font-size:9px; font-weight:900; }
  .take-time-small { color:#008E8E; font-size:8px; font-weight:800; margin-top:1px; }
  .take-content { font-size:9.15px; line-height:1.34; }
  .take-scene { color:#333; font-weight:700; }
  .take-frame { color:#777; font-weight:400; }
  .take-speech { margin-top:2px; color:#111; font-style:italic; }
  .editor-box { background:#F7F7F8; border-radius:5px; padding:7px 8px; font-size:8.7px; line-height:1.34; margin-bottom:6px; }
  .editor-box strong { color:#008E8E; }
  .screen-lines { margin-top:3px; color:#444; }
  .publish-box { background:#F4FFFF; border:1px solid #C8EFEF; border-radius:5px; padding:7px 8px; font-size:8.7px; line-height:1.35; white-space:pre-wrap; }
  .cta-line { margin-top:5px; padding:6px 8px; border:1px solid #FFD0F3; background:#FFF5FD; border-radius:5px; font-size:8.9px; line-height:1.34; }

  @media print {
    .video-header, .accent-bar, .client-card-head, .prod-card-head { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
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

// ─── Páginas lógicas ──────────────────────────────────────────────────────────

function pairVideos(videos) {
  const pairs = [];
  for (let index = 0; index < videos.length; index += 2) pairs.push(videos.slice(index, index + 2));
  return pairs;
}

function normalizeBranding(branding = {}) {
  return {
    name: String(branding.nome_fantasia || branding.razao_social || "").trim(),
    legalName: String(branding.razao_social || "").trim(),
    document: String(branding.cpf_cnpj || "").trim(),
    logoUrl: String(branding.logo_url || "").trim(),
  };
}

function renderSheetHeader({ label, clienteNome, canal, pageIndex, totalPages, note, branding }) {
  const brand = normalizeBranding(branding);
  return `
    <div class="sheet-head">
      <div class="sheet-brand">
        ${brand.logoUrl ? `<img src="${esc(brand.logoUrl)}" alt="${esc(brand.name || "Empresa")}">` : ""}
        <div class="sheet-kicker">Roteiros de conteúdo${brand.name ? ` · ${esc(brand.name)}` : ""}</div>
        ${brand.document ? `<div style="font-size:8px;color:#777;margin-top:2px">CNPJ/CPF ${esc(brand.document)}</div>` : ""}
      </div>
      <div class="sheet-side">
        ${clienteNome ? `<strong>${esc(clienteNome)}</strong><br>` : ""}
        ${canal ? `${esc(canal)} · ` : ""}${todayBR()}
      </div>
    </div>
    <div class="sheet-title">
      <h1>Roteiros de Conteúdo</h1>
      <span class="sheet-label">${esc(label)} · Página ${pageIndex + 1} de ${totalPages}</span>
    </div>
    ${note ? `<div class="sheet-note">${esc(note)}</div>` : ""}`;
}

// ─── Versão Cliente ───────────────────────────────────────────────────────────

function renderClienteCard(v) {
  const message = compactText(v.versao_cliente || v.ideia || v.objetivo, 280);
  const closing = compactText(v.cta?.fala || v.cta?.cta || "", 170);
  const action = compactText(v.cta?.cta || "", 90);
  const hasCTA = Boolean(v.cta && (v.cta.fala || v.cta.cta || v.cta.imagem || v.cta.texto_tela));
  const closingClean = cleanSpokenText(v.cta?.fala || v.cta?.cta);
  // A versão de estudo usa exatamente as falas dos takes. Não cria uma segunda versão
  // do texto, evitando divergência entre o que foi aprovado e o que será gravado.
  const studyLines = (v.takes || [])
    .map((take, index) => take?.fala && take.fala !== "N/A" ? { label: `T${index + 1}`, text: cleanSpokenText(take.fala) } : null)
    .filter((item) => item?.text)
    .slice(0, 3);
  const closingStudy = closingClean ? { label: "CTA", text: closingClean } : null;
  return `
    <section class="client-card">
      <div class="client-card-head">
        <div>
          <div class="client-card-num">Vídeo ${v.num}</div>
          <div class="client-card-title">${esc(compactText(v.titulo || `Vídeo ${v.num}`, 95))}</div>
        </div>
        <div class="client-card-duration">${esc(v.duracao_alvo || "até 40s")}</div>
      </div>
      <div class="client-card-body">
        ${v.gancho && studyLines.length === 0 ? `<div class="client-card-hook"><span class="client-card-label">Como começa</span>${esc(compactText(v.gancho, 180))}</div>` : ""}
        <div class="client-card-grid">
          <div class="client-info">
            <span class="client-card-label">O que vamos comunicar</span>
            <div class="client-card-copy">${esc(message || "Apresentar a ideia principal do vídeo de forma simples e direta.")}</div>
          </div>
          <div class="client-info action">
            <span class="client-card-label">Fechamento</span>
            <div class="client-card-copy">${esc(hasCTA ? (closing || action) : "Sem chamada para ação. O vídeo encerra na própria mensagem.")}</div>
            ${hasCTA && action && closing !== action ? `<div style="margin-top:4px"><strong>Ação:</strong> ${esc(action)}</div>` : ""}
          </div>
        </div>
        ${(studyLines.length || closingStudy) ? `<div class="client-script">
          <div class="client-script-title">Roteiro para estudar</div>
          <div class="client-script-body">
            ${studyLines.map((item) => `<div class="client-script-line"><div class="client-script-step">${esc(item.label)}</div><div class="client-script-phrase">“${esc(item.text)}”</div></div>`).join("")}
            ${closingStudy ? `<div class="client-script-line"><div class="client-script-step">${esc(closingStudy.label)}</div><div class="client-script-phrase">“${esc(closingStudy.text)}”</div></div>` : ""}
            <div class="client-study-note">Use como referência para chegar preparado. Não precisa decorar palavra por palavra.</div>
          </div>
        </div>` : ""}
        <div class="client-approval"><strong>Aprovar:</strong> conceito · mensagem · fechamento.</div>
      </div>
    </section>`;
}

function renderClientePages(videos, clienteNome, canal, branding) {
  const pages = pairVideos(videos);
  return pages.map((pageVideos, pageIndex) => `
    <section class="pdf-sheet" data-pdf-page>
      ${renderSheetHeader({
        label: "Cliente · Aprovação",
        clienteNome,
        canal,
        pageIndex,
        totalPages: pages.length,
        note: "Use este material para entender o vídeo e estudar as falas antes da gravação. As frases são uma referência: não é necessário decorar palavra por palavra.",
        branding,
      })}
      <div class="sheet-videos">${pageVideos.map(renderClienteCard).join("")}</div>
    </section>`).join("");
}

// ─── Versão Produção ──────────────────────────────────────────────────────────

function renderTakeProduction(t, num) {
  if (!t) return "";
  const scene = compactText(t.imagem, 170);
  const frame = compactText(t.enquadramento, 70);
  return `
    <div class="take-row" data-pdf-block>
      <div>
        <div class="take-badge">T${num}</div>
        ${t.tempo ? `<div class="take-time-small">${esc(t.tempo)}</div>` : ""}
      </div>
      <div class="take-content">
        <div class="take-scene">${esc(scene || "Cena livre")}${frame ? ` <span class="take-frame">· ${esc(frame)}</span>` : ""}</div>
        ${t.fala && t.fala !== "N/A" ? `<div class="take-speech">${esc(t.fala)}</div>` : ""}
      </div>
    </div>`;
}

function renderVideoProduction(v) {
  const takes = v.takes?.length ? v.takes : [v.take1, v.take2, v.take3].filter(Boolean);
  const takeRows = takes.map((take, index) => renderTakeProduction(take, index + 1)).join("");
  const screenLines = takes
    .map((take, index) => take.texto_tela && take.texto_tela !== "N/A" ? `<div><strong>T${index + 1}:</strong> ${esc(compactText(take.texto_tela, 72))}</div>` : "")
    .filter(Boolean)
    .join("");
  const ctaText = [v.cta?.fala, v.cta?.cta].filter(Boolean).join(" · ");
  const ctaScene = compactText(v.cta?.imagem, 95);
  const ctaScreen = v.cta?.texto_tela && v.cta.texto_tela !== "N/A" ? compactText(v.cta.texto_tela, 68) : "";
  const edit = compactText(v.edicao, 175);
  const music = compactText(v.musica, 80);
  const caption = String(v.legenda || "").trim();

  return `
    <section class="prod-card">
      <div class="prod-card-head">
        <div>
          <div class="prod-card-num">Vídeo ${v.num}</div>
          <div class="prod-card-title">${esc(compactText(v.titulo || `Vídeo ${v.num}`, 95))}</div>
        </div>
        <div class="prod-card-duration">${esc(v.duracao_alvo || "até 40s")}</div>
      </div>
      ${v.gancho ? `<div class="prod-hook"><strong>GANCHO:</strong> ${esc(compactText(v.gancho, 170))}</div>` : ""}
      <div class="prod-main-grid">
        <div>
          <div class="role-block">
            <div class="role-title">Gravação</div>
            ${takeRows}
            ${v.cta ? `<div class="cta-line"><strong>Fechamento</strong><br>${esc(v.cta?.fala || v.cta?.cta || "—")}${v.cta?.cta && v.cta?.fala && v.cta.cta !== v.cta.fala ? `<br><span style="color:#555"><strong>Ação:</strong> ${esc(v.cta.cta)}</span>` : ""}${ctaScene ? `<br><span style="color:#666"><strong>Cena:</strong> ${esc(ctaScene)}</span>` : ""}</div>` : ""}
          </div>
        </div>
        <div>
          <div class="role-block">
            <div class="role-title">Edição</div>
            <div class="editor-box"><strong>Textos na tela</strong><div class="screen-lines">${screenLines || "Sem texto obrigatório."}${ctaScreen ? `<div><strong>CTA:</strong> ${esc(ctaScreen)}</div>` : ""}</div></div>
            <div class="editor-box"><strong>Edição</strong><div class="screen-lines">${esc(edit || "Cortes limpos, priorizando a fala e as melhores imagens.")}</div></div>
            ${music ? `<div class="editor-box"><strong>Trilha</strong><div class="screen-lines">${esc(music)}</div></div>` : ""}
          </div>
          ${caption ? `<div class="role-block"><div class="role-title">Legenda</div><div class="publish-box">${esc(caption)}</div></div>` : ""}
        </div>
      </div>
    </section>`;
}

function renderProductionPages(videos, clienteNome, canal, branding) {
  const pages = pairVideos(videos);
  return pages.map((pageVideos, pageIndex) => `
    <section class="pdf-sheet" data-pdf-page>
      ${renderSheetHeader({
        label: "Equipe · Produção",
        clienteNome,
        canal,
        pageIndex,
        totalPages: pages.length,
        note: "GRAVAÇÃO: cenas, enquadramentos e falas. EDIÇÃO: textos na tela, ritmo e trilha. LEGENDA: texto final para publicação.",
        branding,
      })}
      <div class="sheet-videos">${pageVideos.map(renderVideoProduction).join("")}</div>
    </section>`).join("");
}

// Observação: não existe fallback de exportação em texto livre.
// O PDF deve sair somente no layout formatado de roteiros.

// ─── Open PDF window ──────────────────────────────────────────────────────────

function normalizeFilePart(value, fallback = "") {
  const cleaned = String(value || "")
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || fallback;
}

function roteiroFileName({ clienteNome, cycleName, role }) {
  const cliente = normalizeFilePart(clienteNome, "Cliente");
  const competencia = normalizeFilePart(cycleName, "Sem competencia");
  const versao = role === "producao" ? "Producao" : "Cliente";
  return `Roteiros - ${versao} - ${cliente} - ${competencia}.pdf`;
}

function formatRoteiroPdfHtml(htmlBody, title) {
  return `
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <title>${esc(title)}</title>
  <style>${BASE_CSS}</style>
</head>
<body>
  ${htmlBody}
</body>
</html>`;
}

function openPDF(htmlBody, title, previewOptions = {}) {
  return previewPdfHtml({ ...previewOptions, title, html: formatRoteiroPdfHtml(htmlBody, title) });
}

// ─── Public API ───────────────────────────────────────────────────────────────

function assertValidRoteirosForPDF(videos) {
  if (!videos || videos.length === 0) {
    alert(
      "Não foi possível montar o PDF formatado. A resposta atual não está no formato de roteiro completo. Gere os roteiros finais primeiro ou peça para a IA reformatar em: Vídeo 1, Take 1 e demais takes necessários. CTA final pode ser N/A quando o vídeo não precisar de chamada para ação."
    );
    return false;
  }

  const invalid = videos.find((v) => {
    const hasBasic = v.titulo || v.gancho || v.ideia || v.objetivo;
    const hasScene = v.takes?.length || v.take1 || v.take2 || v.cta;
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

/** Gera o mesmo PDF da prévia, sem abrir modal nem baixar arquivo.
 * Usado exclusivamente após aprovação interna, para salvar ambas versões no Drive. */
export async function buildRoteiroPackagePdf(text, clienteNome = "", canal = "", options = {}, fileRole = "cliente") {
  const videos = parseRoteirosFromText(normalizeAIContent(text));
  if (!videos.length || videos.some((video) =>
    !(video.titulo || video.gancho || video.ideia || video.objetivo)
    || !(video.takes?.length || video.take1 || video.take2 || video.cta))) {
    throw new Error("O pacote está incompleto para gerar os PDFs. Revise os takes antes de aprovar.");
  }
  const role = fileRole === "producao" ? "producao" : "cliente";
  const fileName = roteiroFileName({ clienteNome, cycleName: options?.cycleName, role });
  const title = role === "producao" ? "Roteiros — Produção" : "Roteiros — Versão Cliente";
  const pages = role === "producao"
    ? renderProductionPages(videos, clienteNome, canal, options?.branding)
    : renderClientePages(videos, clienteNome, canal, options?.branding);
  const blob = await buildPdfBlobFromHtml({ title, html: formatRoteiroPdfHtml(pages, title) });
  if (!(blob instanceof Blob) || !blob.size) throw new Error(`Não foi possível gerar o PDF ${role}.`);
  return { blob, fileName, fileRole: role };
}

export function exportPDFCliente(text, clienteNome = "", canal = "", previewOptions = {}) {
  const videos = parseRoteirosFromText(normalizeAIContent(text));
  if (!assertValidRoteirosForPDF(videos)) return;
  const fileName = roteiroFileName({ clienteNome, cycleName: previewOptions?.cycleName, role: "cliente" });
  const options = {
    ...previewOptions,
    fileName,
    driveSave: previewOptions?.driveSave ? { ...previewOptions.driveSave, fileName, fileRole: "cliente", existingUrl: "" } : undefined,
  };
  return openPDF(renderClientePages(videos, clienteNome, canal, previewOptions?.branding), "Roteiros — Versão Cliente", options);
}

export function exportPDFVideomaker(text, clienteNome = "", canal = "", previewOptions = {}) {
  const videos = parseRoteirosFromText(normalizeAIContent(text));
  if (!assertValidRoteirosForPDF(videos)) return;
  const fileName = roteiroFileName({ clienteNome, cycleName: previewOptions?.cycleName, role: "producao" });
  const options = {
    ...previewOptions,
    fileName,
    driveSave: previewOptions?.driveSave ? { ...previewOptions.driveSave, fileName, fileRole: "producao", existingUrl: "" } : undefined,
  };
  return openPDF(renderProductionPages(videos, clienteNome, canal, previewOptions?.branding), "Roteiros — Produção", options);
}
