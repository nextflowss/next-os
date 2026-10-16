// Atualiza apenas videos alterados APOS a aprovacao pelo cliente.
// A versao aplicada em roteiros_ia permite distinguir edicoes manuais.
import { findApprovedRoteiroForDeliverable, loadApprovedCycleRoteiroPackage } from "./approved-roteiro-captions.ts";

const clean = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim();
const MAX_PIECES = 200;

function previousScript(piece: any) {
  try {
    const parsed = JSON.parse(String(piece.roteiros_ia || ""));
    return Array.isArray(parsed.ideias) && parsed.ideias.length === 1 ? parsed.ideias[0] : null;
  } catch { return null; }
}

function sourceField(video: any, key: string, label: string) {
  const stored = clean(video?.[key]);
  if (stored) return stored;
  const raw = String(video?.texto_original || "");
  if (!raw) return "";
  const line = raw.split("\n").find((part: string) =>
    clean(part).toLocaleLowerCase("pt-BR").startsWith(("**" + label + ":**").toLocaleLowerCase("pt-BR")));
  return clean(line?.slice(line.indexOf(":**") + 3));
}
function comparable(video: any) {
  return {
    titulo: clean(video?.titulo),
    legenda: clean(video?.legenda),
    formato: clean(video?.formato),
    gancho: sourceField(video, "gancho", "Gancho"),
    ideia: sourceField(video, "ideia", "Ideia central"),
    objetivo: sourceField(video, "objetivo", "Objetivo"),
    duracao: sourceField(video, "duracao_alvo", "Duração alvo"),
    edicao: sourceField(video, "edicao", "Orientação de edição"),
  };
}
function comparableTakes(video: any): Array<Record<string, string>> {
  if (Array.isArray(video?.takes) && video.takes.length) {
    return video.takes.map((take: any) => ({
      imagem: clean(take?.imagem),
      fala: clean(take?.fala),
      enquadramento: clean(take?.enquadramento),
      audio: clean(take?.audio),
      tempo: clean(take?.tempo),
    }));
  }
  const raw = String(video?.texto_original || "");
  if (!raw) return [];
  const headings = [...raw.matchAll(/(?:^|\n)\s*\*\*Take\s*\d+:\*\*/gi)];
  const takeFields = (part: string, label: string) => {
    const line = part.split("\n").find((row) =>
      clean(row).toLocaleLowerCase("pt-BR").startsWith(("- " + label + ":").toLocaleLowerCase("pt-BR")));
    return line ? clean(line.slice(line.indexOf(":") + 1)) : "";
  };
  return headings.map((heading, index) => {
    const block = raw.slice(heading.index || 0, headings[index + 1]?.index ?? raw.length).split("**CTA final:")[0].split("### Edição")[0];
    return {
      imagem: takeFields(block, "Imagem"),
      fala: takeFields(block, "Fala/narração"),
      enquadramento: takeFields(block, "Enquadramento"),
      audio: takeFields(block, "Áudio"),
      tempo: takeFields(block, "Tempo"),
    };
  });
}
function scriptChanged(previous: any, next: any) {
  const before: Record<string, string> = comparable(previous);
  const after: Record<string, string> = comparable(next);
  const fieldsChanged = ["titulo", "legenda"].some((key) => before[key] !== after[key])
    || ["formato", "gancho", "ideia", "objetivo", "duracao", "edicao"]
      .some((key) => before[key] && after[key] && before[key] !== after[key]);
  if (fieldsChanged) return true;
  const oldTakes = comparableTakes(previous);
  const newTakes = comparableTakes(next);
  // Nao deduzir mudanca pela ausencia de um formato de take em scripts legados.
  if (!oldTakes.length || !newTakes.length) return false;
  if (oldTakes.length !== newTakes.length) return true;
  return oldTakes.some((take, index) =>
    ["imagem", "fala", "enquadramento", "audio", "tempo"]
      .some((key) => take[key] && newTakes[index]?.[key] && take[key] !== newTakes[index][key]));
}
function hasFinishedWork(piece: any) {
  return piece.publicado === true
    || Boolean(clean(piece.link_do_arquivo) || clean(piece.link_brutos))
    || ["revisao_interna", "aguardando_aprovacao", "aprovado", "publicado"]
      .includes(clean(piece.status_da_peca));
}
function scriptNumber(piece: any) {
  const match = clean(piece.nome_peca).match(/^(?:reel|v[ií]deo|video|story(?:telling)?)\s*0*(\d+)$/i);
  return match ? Number(match[1]) : 0;
}

export async function syncSelectiveApprovedRoteiros(options: {
  entities: any;
  empresaId: string;
  cycleId: string;
  clientId: string;
  generation: any;
}) {
  const { entities, empresaId, cycleId, clientId, generation } = options;
  if (!empresaId || !clientId || !cycleId
    || clean(generation?.empresa_id) !== empresaId
    || clean(generation?.ciclo_mensal_id) !== cycleId
    || clean(generation?.cliente_id) !== clientId
    || clean(generation?.aprovacao_cliente_status) !== "aprovado") {
    return { updated: 0, pending: 0, unchanged: 0, warning: "Roteiro ainda não aprovado pelo cliente." };
  }
  const approved = await loadApprovedCycleRoteiroPackage({ entities, empresaId, cycleId, clientId });
  if (!approved || clean(generation.conversa_id) !== approved.conversationId) {
    return { updated: 0, pending: 0, unchanged: 0, warning: "Versão aprovada indisponível para a sincronização." };
  }
  const pieces = await entities.PecaConteudo.filter({ empresa_id: empresaId, ciclo_mensal_id: cycleId }, "ordem_da_peca", MAX_PIECES);
  if (!Array.isArray(pieces) || pieces.length >= MAX_PIECES) throw new Error("Limite seguro de entregáveis excedido.");
  const newPdf = clean(generation.drive_producao_pdf_url);
  let updated = 0;
  let pending = 0;
  let unchanged = 0;
  let failed = 0;
  for (const piece of pieces) {
    if (piece.arquivado === true || clean(piece.status_da_peca) === "cancelado"
      || clean(piece.empresa_id) !== empresaId || clean(piece.cliente_id) !== clientId
      || clean(piece.ciclo_mensal_id) !== cycleId
      || !["reels", "video_curto", "stories", "storytelling"].includes(clean(piece.tipo_de_peca))) continue;
    const num = scriptNumber(piece);
    if (!num || Number(piece.ordem_da_peca || 0) !== num) continue;
    const next = findApprovedRoteiroForDeliverable(approved, { name: piece.nome_peca, type: piece.tipo_de_peca });
    if (!next || !next.title || !next.caption) continue;
    const oldConversation = clean(piece.roteiro_conversa_id);
    if (oldConversation && oldConversation !== approved.conversationId) continue;
    const baseline = previousScript(piece);
    if (baseline && Number(baseline.num ?? baseline.numero ?? 0) !== num) continue;
    const currentTitle = clean(piece.tema_titulo);
    const currentCaption = clean(piece.legenda_pronta);
    const isChanged = baseline ? scriptChanged(baseline, next.script)
      : (currentTitle !== next.title || currentCaption !== next.caption);
    const patch: Record<string, unknown> = {};
    if (isChanged) {
      const manualConflict = (!baseline && Boolean(currentTitle || currentCaption))
        || (baseline && (currentTitle !== clean(baseline.titulo)
          || currentCaption !== clean(baseline.legenda)));
      const finished = hasFinishedWork(piece);
      const alreadyManuallyAligned = !finished
        && currentTitle === next.title && currentCaption === next.caption;
      if ((manualConflict && !alreadyManuallyAligned) || finished) {
        const reason = finished
          ? "O roteiro aprovado mudou, mas este vídeo já possui material gravado, enviado ou aprovado. Revise antes de substituir."
          : "O roteiro aprovado mudou, mas o título ou a legenda foi editado manualmente. Confira a nova versão antes de substituir.";
        if (piece.roteiro_revisao_pendente !== true || clean(piece.roteiro_revisao_motivo) !== clean(reason)) {
          patch.roteiro_revisao_pendente = true;
          patch.roteiro_revisao_motivo = reason;
        }
        pending += 1;
      } else {
        if (currentTitle !== next.title) patch.tema_titulo = next.title;
        if (currentCaption !== next.caption) patch.legenda_pronta = next.caption;
        patch.roteiros_ia = JSON.stringify({ status: "roteiros_gerados", ideias: [next.script] });
        patch.roteiro_conversa_id = approved.conversationId;
        patch.status_roteiro = "gerado";
        patch.roteiro_revisao_pendente = false;
        patch.roteiro_revisao_motivo = "";
      }
    } else {
      // Sem mudanca no roteiro: somente dados ausentes e vinculo do PDF.
      if (!baseline && !hasFinishedWork(piece)
        && (!currentTitle || currentTitle === next.title) && (!currentCaption || currentCaption === next.caption)) {
        if (!currentTitle) patch.tema_titulo = next.title;
        if (!currentCaption) patch.legenda_pronta = next.caption;
        patch.roteiros_ia = JSON.stringify({ status: "roteiros_gerados", ideias: [next.script] });
        patch.roteiro_conversa_id = approved.conversationId;
        patch.status_roteiro = "gerado";
      }
      if (piece.roteiro_revisao_pendente === true && !hasFinishedWork(piece)
        && currentTitle === next.title && currentCaption === next.caption) {
        patch.roteiro_revisao_pendente = false;
        patch.roteiro_revisao_motivo = "";
      }
      unchanged += 1;
    }
    // PDF do pacote inteiro, sempre apos a aprovacao do cliente.
    const conflict = patch.roteiro_revisao_pendente === true
      || (piece.roteiro_revisao_pendente === true && patch.roteiro_revisao_pendente !== false);
    if (!conflict && newPdf && clean(piece.roteiro_drive_url) !== newPdf) {
      patch.roteiro_drive_url = newPdf;
      patch.roteiro_drive_file_id = clean(generation.drive_producao_pdf_file_id);
      patch.roteiro_drive_saved_at = generation.drive_producao_pdf_saved_at || "";
    }
    if (!Object.keys(patch).length) continue;
    try {
      await entities.PecaConteudo.update(piece.id, patch);
      updated += 1;
    } catch { failed += 1; }
  }
  return { updated, pending, unchanged, warning: failed ? "Falha ao sincronizar " + failed + " entregável(is)." : "" };
}
