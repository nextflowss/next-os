const UNIT_COPY = {
  video_curto: { singular: "vídeo", plural: "vídeos", doneSingular: "concluído", donePlural: "concluídos" },
  reels: { singular: "Reel", plural: "Reels", doneSingular: "concluído", donePlural: "concluídos" },
  storytelling: { singular: "Storytelling", plural: "Storytellings", doneSingular: "concluído", donePlural: "concluídos" },
  criativo_campanha: { singular: "criativo", plural: "criativos", doneSingular: "concluído", donePlural: "concluídos" },
  video_institucional: { singular: "vídeo", plural: "vídeos", doneSingular: "concluído", donePlural: "concluídos" },
  carrossel: { singular: "carrossel", plural: "carrosséis", doneSingular: "concluído", donePlural: "concluídos" },
  arte_estatica: { singular: "arte", plural: "artes", doneSingular: "concluída", donePlural: "concluídas" },
  stories: { singular: "Story", plural: "Stories", doneSingular: "concluído", donePlural: "concluídos" },
  capa: { singular: "capa", plural: "capas", doneSingular: "concluída", donePlural: "concluídas" },
  thumbnail: { singular: "thumbnail", plural: "thumbnails", doneSingular: "concluída", donePlural: "concluídas" },
  foto: { singular: "foto", plural: "fotos", doneSingular: "concluída", donePlural: "concluídas" },
  outro: { singular: "item", plural: "itens", doneSingular: "concluído", donePlural: "concluídos" },
};

export function getDeliverableProgress(piece) {
  const total = Math.max(1, Math.trunc(Number(piece?.quantidade_total || 1)));
  const rawDone = Math.max(0, Math.trunc(Number(piece?.quantidade_concluida || 0)));
  const done = Math.min(total, rawDone);
  const isBatch = piece?.controle_entregavel === "lote" || total > 1;
  const copy = UNIT_COPY[piece?.tipo_de_peca] || UNIT_COPY.outro;
  const unitLabel = total === 1 ? copy.singular : copy.plural;
  const doneLabel = done === 1 ? copy.doneSingular : copy.donePlural;
  const percent = Math.round((done / total) * 100);

  return {
    total,
    done,
    remaining: total - done,
    percent,
    isBatch,
    unitLabel,
    doneLabel,
    summary: `${total} ${unitLabel} · ${done} ${doneLabel}`,
  };
}

export function getDeliverableGroupProgress(pieces = []) {
  const activePieces = Array.isArray(pieces)
    ? pieces.filter((piece) => piece?.status_da_peca !== "cancelado")
    : [];
  const aggregate = activePieces.reduce((result, piece) => {
    const progress = getDeliverableProgress(piece);
    const statusCompleted = ["aprovado", "publicado", "concluida"].includes(piece?.status_da_peca);
    const done = progress.isBatch ? progress.done : Math.max(progress.done, statusCompleted ? 1 : 0);
    return {
      total: result.total + progress.total,
      done: result.done + Math.min(progress.total, done),
    };
  }, { total: 0, done: 0 });
  const percent = aggregate.total > 0 ? Math.round((aggregate.done / aggregate.total) * 100) : 0;

  return {
    ...aggregate,
    remaining: Math.max(0, aggregate.total - aggregate.done),
    percent,
  };
}

export function safeExternalHref(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "";
  } catch {
    return "";
  }
}
