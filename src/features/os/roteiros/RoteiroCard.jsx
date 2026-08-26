// @ts-nocheck
import { useState } from "react";
import { ChevronDown, ChevronUp, Printer, Film, Clock, Mic, Monitor, RefreshCw } from "lucide-react";
import { previewPdfHtml } from "@/services/pdf/pdfDownload";

function pdfText(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function briefingText(briefing) {
  if (!briefing) return "Geração de Roteiros IA";
  if (typeof briefing === "string") return briefing;
  return briefing.titulo || briefing.tema || briefing.cliente || briefing.objetivo || "Geração de Roteiros IA";
}

function brandingHeader(previewOptions = {}) {
  const branding = previewOptions?.branding || {};
  const name = String(branding.nome_fantasia || branding.razao_social || "").trim();
  const document = String(branding.cpf_cnpj || "").trim();
  const logo = String(branding.logo_url || "").trim();
  const client = String(previewOptions?.clientName || "").trim();
  if (!name && !logo && !client) return "";
  return `<div data-pdf-block style="display:flex;justify-content:space-between;align-items:flex-start;gap:20px;margin-bottom:18px;padding-bottom:12px;border-bottom:1px solid #e5e7eb">
    <div>${logo ? `<img src="${pdfText(logo)}" alt="${pdfText(name || "Empresa")}" style="max-width:150px;max-height:48px;object-fit:contain;margin-bottom:5px"/>` : ""}${name ? `<div style="font-size:12px;font-weight:800">${pdfText(name)}</div>` : ""}${document ? `<div style="font-size:10px;color:#6b7280">CNPJ/CPF ${pdfText(document)}</div>` : ""}</div>
    ${client ? `<div style="font-size:11px;text-align:right;color:#6b7280">Cliente<br/><strong style="color:#111827">${pdfText(client)}</strong></div>` : ""}
  </div>`;
}

// ─── Print helpers ─────────────────────────────────────────────────────────────

export function printRoteiroCliente(ideias, briefing, previewOptions = {}) {

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8"/>
  <title>Roteiros de Vídeo – Versão Cliente</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      color: #1f2937;
      background: #ffffff;
      padding: 40px;
    }
    h1 {
      font-size: 22px;
      font-weight: 900;
      margin-bottom: 4px;
      color: #e91e63;
    }
    .subtitle {
      font-size: 12px;
      color: #6b7280;
      margin-bottom: 24px;
    }
    .card {
      break-inside: auto;
      margin-bottom: 32px;
      border: 1px solid #e5e7eb;
      border-radius: 16px;
      padding: 24px;
      background: #f9fafb;
    }
    .card-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-bottom: 16px;
    }
    .card-title {
      font-size: 16px;
      font-weight: 800;
      color: #111827;
    }
    .badge {
      background: #fce7f3;
      color: #be185d;
      font-size: 11px;
      font-weight: 700;
      padding: 4px 12px;
      border-radius: 9999px;
    }
    .video {
      background: #ffffff;
      border-radius: 10px;
      padding: 16px;
      margin-bottom: 16px;
      border: 1px solid #e5e7eb;
    }
    .video-title {
      font-size: 14px;
      font-weight: 700;
      margin-bottom: 6px;
      color: #111827;
    }
    .gancho {
      font-style: italic;
      color: #e91e63;
      font-size: 12px;
      margin-bottom: 6px;
    }
    .versao-cliente {
      font-size: 13px;
      color: #374151;
      line-height: 1.5;
      background: #f9fafb;
      border: 1px solid #e5e7eb;
      border-radius: 8px;
      padding: 12px;
      margin-top: 6px;
    }
    .legenda {
      font-size: 12px;
      color: #4b5563;
      margin-top: 8px;
      white-space: pre-wrap;
    }
    .hashtags {
      font-size: 11px;
      color: #e91e63;
      margin-top: 4px;
    }
    @media print {
      body { padding: 16px; }
      .card { break-inside: auto; }
    }
  </style>
</head>
<body>
  ${brandingHeader(previewOptions)}
  <div data-pdf-block>
  <h1>🎬 Roteiros de Vídeo</h1>
  <p class="subtitle">${pdfText(briefingText(briefing))}</p>
  </div>
  ${ideias.map((ideia, i) => `
    <div class="card" data-pdf-block data-pdf-prefer-page>
      <div class="card-header" data-pdf-block data-pdf-keep-with-next>
        <div>
          <p style="font-size:11px;color:#9ca3af;margin-bottom:2px">Ideia ${i + 1}</p>
          <p class="card-title">${pdfText(ideia.abordagem)}</p>
          <p style="font-size:12px;color:#6b7280;margin-top:2px">${pdfText(ideia.objetivo)}</p>
        </div>
        <span class="badge">${pdfText(ideia.etapa_funil)}</span>
      </div>
      ${(ideia.videos || []).map((v) => `
        <div class="video" data-pdf-block data-pdf-prefer-page>
          <div data-pdf-block data-pdf-keep-with-next>
            <p class="video-title">📹 Vídeo ${pdfText(v.numero)} – ${pdfText(v.titulo)}</p>
            <p class="gancho">🎯 ${pdfText(v.gancho)}</p>
          </div>
          <div class="versao-cliente">${pdfText(v.versao_cliente || v.ideia_central)}</div>
          ${v.legenda ? `<p class="legenda"><strong>Legenda:</strong><br/>${pdfText(v.legenda)}</p>` : ""}
        </div>
      `).join("")}
    </div>
  `).join("")}
</body>
</html>`;

  const clientName = String(previewOptions?.clientName || "Cliente").replace(/[\\/:*?"<>|]/g, "-").trim() || "Cliente";
  const cycleName = String(previewOptions?.cycleName || "Sem competencia").replace(/[\\/:*?"<>|]/g, "-").trim() || "Sem competencia";
  const fileName = `Roteiros - Cliente - ${clientName} - ${cycleName}.pdf`;
  return previewPdfHtml({
    ...previewOptions,
    fileName,
    driveSave: previewOptions?.driveSave ? { ...previewOptions.driveSave, fileName, fileRole: "cliente", existingUrl: "" } : undefined,
    html,
    title: "Roteiros — Versão Cliente",
  });
}

export function printRoteiroVideomaker(ideias, briefing, previewOptions = {}) {

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8"/>
  <title>Roteiros – Versão Videomaker</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      color: #1f2937;
      background: #ffffff;
      padding: 32px;
      font-size: 13px;
    }
    h1 {
      font-size: 22px;
      font-weight: 900;
      margin-bottom: 4px;
      color: #e91e63;
    }
    .subtitle {
      font-size: 12px;
      color: #6b7280;
      margin-bottom: 20px;
    }
    .ideia {
      break-inside: auto;
      margin-bottom: 40px;
      border: 1px solid #e5e7eb;
      border-radius: 16px;
      padding: 24px;
      background: #f9fafb;
    }
    .ideia-title {
      font-size: 16px;
      font-weight: 800;
      border-bottom: 2px solid #e91e63;
      padding-bottom: 6px;
      margin-bottom: 14px;
      color: #111827;
    }
    .meta {
      display: flex;
      gap: 16px;
      font-size: 11px;
      color: #6b7280;
      margin-bottom: 14px;
    }
    .video {
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      padding: 18px;
      margin-bottom: 20px;
      background: #ffffff;
    }
    .video-title {
      font-size: 14px;
      font-weight: 800;
      margin-bottom: 10px;
      color: #111827;
    }
    .gancho {
      font-style: italic;
      color: #e91e63;
      font-size: 12px;
      margin-bottom: 8px;
    }
    .take {
      background: #f9fafb;
      border-radius: 8px;
      padding: 12px;
      margin-bottom: 12px;
    }
    .take-label {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #9ca3af;
      margin-bottom: 6px;
    }
    .take-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      font-size: 12px;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .field-label {
      font-size: 10px;
      color: #9ca3af;
      font-weight: 600;
      text-transform: uppercase;
    }
    .field-value {
      color: #111827;
      line-height: 1.4;
    }
    .fala {
      background: #fff7ed;
      border: 1px solid #fed7aa;
      border-radius: 4px;
      padding: 6px 8px;
      font-style: italic;
      color: #9a3412;
      margin-top: 4px;
      grid-column: 1 / -1;
    }
    .cta-block {
      background: #fce7f3;
      border-radius: 8px;
      padding: 12px;
      margin-top: 12px;
    }
    .cta-label {
      font-size: 11px;
      font-weight: 800;
      color: #be185d;
      margin-bottom: 6px;
    }
    .checklist {
      margin-top: 10px;
      font-size: 11px;
    }
    .checklist li {
      margin-bottom: 3px;
      list-style: none;
      padding-left: 16px;
      position: relative;
    }
    .checklist li::before {
      content: "☐";
      position: absolute;
      left: 0;
    }
    .musica {
      font-size: 11px;
      color: #6b7280;
      margin-top: 6px;
      font-style: italic;
    }
  </style>
</head>
<body>
  ${brandingHeader(previewOptions)}
  <div data-pdf-block>
  <h1>🎬 Roteiros – Versão Videomaker</h1>
  <p class="subtitle">${pdfText(briefingText(briefing))}</p>
  </div>
  ${ideias.map((ideia, i) => `
    <div class="ideia" data-pdf-block data-pdf-prefer-page>
      <div data-pdf-block data-pdf-keep-with-next>
        <p class="ideia-title">Ideia ${i + 1}: ${pdfText(ideia.abordagem)}</p>
        <div class="meta">
          <span>📊 ${pdfText(ideia.etapa_funil)}</span>
          <span>🎯 ${pdfText(ideia.objetivo)}</span>
        </div>
      </div>
      ${(ideia.videos || []).map((v) => `
        <div class="video" data-pdf-block data-pdf-prefer-page>
          <div data-pdf-block data-pdf-keep-with-next>
            <p class="video-title">📹 Vídeo ${pdfText(v.numero)} – ${pdfText(v.titulo)}</p>
            <p class="gancho">🎯 Gancho: ${pdfText(v.gancho)}</p>
          </div>
          ${(v.takes || []).map((t) => `
            <div class="take" data-pdf-block>
              <p class="take-label">Take ${pdfText(t.numero)} – ${pdfText(t.funcao)}</p>
              <div class="take-grid">
                <div class="field"><span class="field-label">Imagem</span><span class="field-value">${pdfText(t.imagem)}</span></div>
                <div class="field"><span class="field-label">Enquadramento</span><span class="field-value">${pdfText(t.enquadramento)}</span></div>
                <div class="field"><span class="field-label">Texto na Tela</span><span class="field-value">${pdfText(t.texto_na_tela)}</span></div>
                <div class="field"><span class="field-label">Áudio / Tempo</span><span class="field-value">${pdfText(t.audio)} · ${pdfText(t.tempo)}</span></div>
                ${t.fala_narracao && t.fala_narracao !== "N/A" ? `<p class="fala">"${pdfText(t.fala_narracao)}"</p>` : ""}
              </div>
            </div>
          `).join("")}
          <div class="cta-block" data-pdf-block>
            <p class="cta-label">📢 CTA Final</p>
            <div class="take-grid">
              <div class="field"><span class="field-label">Imagem</span><span class="field-value">${pdfText(v.cta_final?.imagem || "–")}</span></div>
              <div class="field"><span class="field-label">Texto na Tela</span><span class="field-value">${pdfText(v.cta_final?.texto_na_tela || "–")}</span></div>
              ${v.cta_final?.fala_narracao && v.cta_final.fala_narracao !== "N/A" ? `<p class="fala">"${pdfText(v.cta_final.fala_narracao)}"</p>` : ""}
            </div>
            <p style="font-size:12px;font-weight:700;margin-top:6px;color:#be185d">→ ${pdfText(v.cta_final?.cta || "–")}</p>
          </div>
          ${v.checklist_videomaker?.length ? `
            <ul class="checklist" data-pdf-block data-pdf-split>${v.checklist_videomaker.map((item) => `<li>${pdfText(item)}</li>`).join("")}</ul>
          ` : ""}
          ${v.sugestao_musica ? `<p class="musica" data-pdf-block>🎵 ${pdfText(v.sugestao_musica)}</p>` : ""}
        </div>
      `).join("")}
    </div>
  `).join("")}
</body>
</html>`;

  const clientName = String(previewOptions?.clientName || "Cliente").replace(/[\\/:*?"<>|]/g, "-").trim() || "Cliente";
  const cycleName = String(previewOptions?.cycleName || "Sem competencia").replace(/[\\/:*?"<>|]/g, "-").trim() || "Sem competencia";
  const fileName = `Roteiros - Producao - ${clientName} - ${cycleName}.pdf`;
  return previewPdfHtml({
    ...previewOptions,
    fileName,
    driveSave: previewOptions?.driveSave ? { ...previewOptions.driveSave, fileName, fileRole: "producao", existingUrl: "" } : undefined,
    html,
    title: "Roteiros — Produção",
  });
}

// ─── RoteiroVideoCard ──────────────────────────────────────────────────────────

function TakeCard({ take, index }) {
  return (
    <div className="rounded-xl border border-border bg-secondary/30 p-4 space-y-3">
      <div className="flex items-center gap-2">
        <span className="rounded-lg bg-next-pink/15 px-2 py-0.5 text-xs font-bold text-next-pink">
          Take {take.numero}
        </span>
        <span className="text-xs font-semibold text-foreground">{take.funcao}</span>
        <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
          <Clock className="h-3 w-3" /> {take.tempo}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3 text-xs">
        <div>
          <p className="mb-0.5 font-semibold text-muted-foreground uppercase tracking-wide" style={{ fontSize: "10px" }}>Imagem</p>
          <p className="text-foreground">{take.imagem}</p>
        </div>
        <div>
          <p className="mb-0.5 font-semibold text-muted-foreground uppercase tracking-wide" style={{ fontSize: "10px" }}>Enquadramento</p>
          <p className="text-foreground">{take.enquadramento}</p>
        </div>
        <div>
          <p className="mb-0.5 font-semibold text-muted-foreground uppercase tracking-wide" style={{ fontSize: "10px" }}>
            <Monitor className="inline h-3 w-3 mr-0.5" />Texto na Tela
          </p>
          <p className={take.texto_na_tela === "N/A" ? "text-muted-foreground italic" : "text-foreground"}>{take.texto_na_tela}</p>
        </div>
        <div>
          <p className="mb-0.5 font-semibold text-muted-foreground uppercase tracking-wide" style={{ fontSize: "10px" }}>
            <Mic className="inline h-3 w-3 mr-0.5" />Áudio
          </p>
          <p className="text-foreground">{take.audio}</p>
        </div>
      </div>
      {take.fala_narracao && take.fala_narracao !== "N/A" && (
        <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs italic text-amber-300">
          "{take.fala_narracao}"
        </div>
      )}
    </div>
  );
}

function VideoCard({ video }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="rounded-xl border border-border bg-card">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center gap-3 p-4 text-left"
      >
        <Film className="h-4 w-4 flex-shrink-0 text-next-pink" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-foreground">Vídeo {video.numero} – {video.titulo}</p>
          <p className="text-xs text-next-pink italic mt-0.5 truncate">🎯 {video.gancho}</p>
        </div>
        {expanded ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
      </button>

      {expanded && (
        <div className="border-t border-border px-4 pb-4 pt-3 space-y-3">
          <p className="text-xs text-muted-foreground">{video.ideia_central}</p>

          {(video.takes || []).map((take) => (
            <TakeCard key={take.numero} take={take} />
          ))}

          {/* CTA */}
          {video.cta_final && (
            <div className="rounded-xl border border-next-pink/20 bg-next-pink/5 p-4 space-y-2">
              <p className="text-xs font-bold text-next-pink uppercase tracking-wide">📢 CTA Final</p>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div><p className="text-muted-foreground" style={{ fontSize: "10px" }}>Imagem</p><p className="text-foreground">{video.cta_final.imagem}</p></div>
                <div><p className="text-muted-foreground" style={{ fontSize: "10px" }}>Texto na Tela</p><p className="text-foreground">{video.cta_final.texto_na_tela}</p></div>
              </div>
              {video.cta_final.fala_narracao && video.cta_final.fala_narracao !== "N/A" && (
                <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs italic text-amber-300">
                  "{video.cta_final.fala_narracao}"
                </div>
              )}
              <p className="text-xs font-bold text-next-pink">→ {video.cta_final.cta}</p>
            </div>
          )}

          {/* Detalhes extras */}
          {video.sugestao_musica && (
            <p className="text-xs text-muted-foreground italic">🎵 {video.sugestao_musica}</p>
          )}
          {video.legenda && (
            <div className="rounded-lg bg-secondary p-3">
              <p className="text-xs font-semibold text-foreground mb-1">Legenda</p>
              <p className="text-xs text-muted-foreground whitespace-pre-wrap">{video.legenda}</p>
            </div>
          )}
          {video.checklist_videomaker?.length > 0 && (
            <div className="rounded-lg bg-secondary p-3">
              <p className="text-xs font-semibold text-foreground mb-1">✅ Checklist Videomaker</p>
              <ul className="space-y-1">
                {video.checklist_videomaker.map((item, i) => (
                  <li key={i} className="text-xs text-muted-foreground flex gap-2">
                    <span className="text-foreground/30">☐</span>{item}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {video.versao_cliente && (
            <div className="rounded-lg border border-green-500/20 bg-green-500/5 p-3">
              <p className="text-xs font-semibold text-green-400 mb-1">📤 Versão Cliente</p>
              <p className="text-xs text-muted-foreground">{video.versao_cliente}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function IdeiaCard({ ideia, index, onRegenerate }) {
  const [expanded, setExpanded] = useState(true);

  const funil_colors = {
    "Topo": "bg-blue-500/10 text-blue-400 border-blue-500/20",
    "Meio": "bg-amber-500/10 text-amber-400 border-amber-500/20",
    "Fundo": "bg-green-500/10 text-green-400 border-green-500/20",
  };
  const funil_key = Object.keys(funil_colors).find((k) => ideia.etapa_funil?.includes(k)) || "Fundo";
  const funil_class = funil_colors[funil_key];

  return (
    <div className="rounded-2xl border border-border bg-card overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-start gap-4 p-5 text-left hover:bg-secondary/30 transition-colors"
      >
        <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-next-pink text-sm font-black text-white">
          {index + 1}
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-bold text-foreground">{ideia.abordagem}</p>
          <p className="text-xs text-muted-foreground mt-0.5 truncate">{ideia.objetivo}</p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${funil_class}`}>
            {ideia.etapa_funil}
          </span>
          {expanded ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
          {onRegenerate && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRegenerate();
              }}
              title="Regenerar esta ideia"
              className="ml-2 flex items-center text-next-pink hover:text-next-pink/80"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          )}
        </div>
      </button>

      {expanded && (
        <div className="border-t border-border px-5 pb-5 pt-4 space-y-3">
          {(ideia.videos || []).map((video) => (
            <VideoCard key={video.numero} video={video} />
          ))}
        </div>
      )}
    </div>
  );
}
