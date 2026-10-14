const VIDEO_PIECE_TYPES = new Set([
  "reels",
  "video_curto",
  "video_institucional",
  "criativo_campanha",
  "storytelling",
  "stories",
]);

function cleanText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function scriptVideoNumber(video, index) {
  const parsed = Number(video?.num ?? video?.numero ?? index + 1);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : index + 1;
}

function pieceVideoNumber(piece) {
  const match = cleanText(piece?.nome_peca).match(/\b(?:reel|v[íi]deo|video|story(?:telling)?)\s*0*(\d+)\b/i);
  return match ? Number(match[1]) : 0;
}

function isVideoDeliverable(piece) {
  if (!piece || piece.arquivado === true) return false;
  return VIDEO_PIECE_TYPES.has(cleanText(piece.tipo_de_peca).toLowerCase()) || pieceVideoNumber(piece) > 0;
}

export function isAvailableRoteiroTarget(piece, conversationId = "") {
  if (!isVideoDeliverable(piece)) return false;
  const status = cleanText(piece?.status_da_peca).toLowerCase();
  if (piece?.publicado === true || ["aguardando_aprovacao", "aprovado", "publicado", "cancelado"].includes(status)) return false;
  if (cleanText(piece?.link_do_arquivo)) return false;

  const currentConversationId = cleanText(piece?.roteiro_conversa_id);
  const normalizedConversationId = cleanText(conversationId);
  if (currentConversationId && normalizedConversationId && currentConversationId === normalizedConversationId) return true;

  const alreadyHasScript = cleanText(piece?.status_roteiro).toLowerCase() === "gerado"
    || Boolean(currentConversationId)
    || Boolean(cleanText(piece?.roteiros_ia))
    || Boolean(cleanText(piece?.roteiro_drive_url));
  return !alreadyHasScript;
}

// Etapas finais não são alvo de reescrita de roteiro, mas podem receber
// apenas a legenda que faltou quando o pacote foi aprovado antes dos vídeos.
export function isRoteiroCaptionBackfillTarget(piece, conversationId = "") {
  if (!isVideoDeliverable(piece) || piece?.publicado === true) return false;
  if (["publicado", "cancelado"].includes(cleanText(piece?.status_da_peca).toLowerCase())) return false;
  const linked = cleanText(piece?.roteiro_conversa_id);
  const incoming = cleanText(conversationId);
  if (!incoming || (linked && linked !== incoming)) return false;
  if (!linked && (cleanText(piece?.status_roteiro).toLowerCase() === "gerado"
    || cleanText(piece?.roteiros_ia) || cleanText(piece?.roteiro_drive_url))) return false;
  return true;
}

export function normalizeRoteiroVideosForTitleSync(videos = []) {
  return (Array.isArray(videos) ? videos : [])
    .map((video, index) => ({
      num: scriptVideoNumber(video, index),
      titulo: cleanText(video?.titulo ?? video?.tema_titulo ?? video?.tema),
      legenda: cleanText(video?.legenda ?? video?.legenda_pronta ?? video?.caption),
      source: video && typeof video === "object" ? video : { titulo: cleanText(video) },
    }))
    .filter((video) => video.titulo || video.legenda);
}

export function planRoteiroTitleSync(pieces = [], videos = []) {
  const normalizedVideos = normalizeRoteiroVideosForTitleSync(videos);
  const candidates = (Array.isArray(pieces) ? pieces : [])
    .filter(isVideoDeliverable)
    .sort((left, right) => (
      Number(left?.ordem_da_peca || 0) - Number(right?.ordem_da_peca || 0)
      || cleanText(left?.nome_peca).localeCompare(cleanText(right?.nome_peca), "pt-BR")
    ));

  const byNumber = new Map();
  for (const piece of candidates) {
    const number = pieceVideoNumber(piece);
    if (number > 0 && !byNumber.has(number)) byNumber.set(number, piece);
  }

  const usedPieceIds = new Set();
  const updates = [];
  const preserved = [];
  const unchanged = [];
  const missing = [];
  const captionUpdates = [];
  const captionPreserved = [];
  const captionUnchanged = [];
  const captionMissing = [];
  const associations = [];

  for (const video of normalizedVideos) {
    let piece = byNumber.get(video.num);
    if (piece?.id && usedPieceIds.has(piece.id)) piece = null;

    if (!piece) {
      const positional = candidates[video.num - 1];
      if (positional?.id && !usedPieceIds.has(positional.id)) piece = positional;
    }

    if (!piece) {
      piece = candidates.find((candidate) => candidate?.id && !usedPieceIds.has(candidate.id));
    }

    if (!piece?.id) {
      if (video.titulo) missing.push(video);
      if (video.legenda) captionMissing.push(video);
      continue;
    }

    usedPieceIds.add(piece.id);
    const baseEntry = {
      pieceId: piece.id,
      pieceName: cleanText(piece.nome_peca),
      videoNumber: video.num,
    };
    associations.push({
      ...baseEntry,
      script: video.source,
      currentConversationId: cleanText(piece.roteiro_conversa_id),
    });

    if (video.titulo) {
      const currentTitle = cleanText(piece.tema_titulo);
      const entry = { ...baseEntry, title: video.titulo };
      if (!currentTitle) {
        updates.push(entry);
      } else if (currentTitle === video.titulo) {
        unchanged.push({ ...entry, currentTitle });
      } else {
        preserved.push({ ...entry, currentTitle });
      }
    }

    if (video.legenda) {
      const currentCaption = cleanText(piece.legenda_pronta);
      const entry = { ...baseEntry, caption: video.legenda };
      if (!currentCaption) {
        captionUpdates.push(entry);
      } else if (currentCaption === video.legenda) {
        captionUnchanged.push({ ...entry, currentCaption });
      } else {
        captionPreserved.push({ ...entry, currentCaption });
      }
    }
  }

  return {
    totalTitles: normalizedVideos.filter((video) => video.titulo).length,
    totalCaptions: normalizedVideos.filter((video) => video.legenda).length,
    updates,
    preserved,
    unchanged,
    missing,
    captionUpdates,
    captionPreserved,
    captionUnchanged,
    captionMissing,
    associations,
  };
}
