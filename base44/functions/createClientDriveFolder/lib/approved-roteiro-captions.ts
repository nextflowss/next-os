// Associa legendas de pacotes de roteiros ja aprovados internamente a
// entregaveis criados depois da gravacao. Nunca gera texto nem altera status.
const APPROVAL_PREFIX = "__NEXTOS_ROTEIRO_PACKAGE_APPROVED__:";
const MAX_GENERATIONS = 50;
const MAX_MESSAGES = 150;

function clean(value: unknown) { return String(value ?? "").trim(); }

function positiveNumber(value: unknown) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 && number <= 120 ? number : 0;
}

function parseApprovalMarker(content: unknown) {
  const source = String(content || "");
  if (!source.startsWith(APPROVAL_PREFIX)) return null;
  try {
    const parsed = JSON.parse(source.slice(APPROVAL_PREFIX.length));
    return parsed && Array.isArray(parsed.videos) && parsed.videos.length > 0 && parsed.videos.length <= 120
      ? parsed : null;
  } catch {
    return null;
  }
}

export async function loadApprovedCycleRoteiroPackage(options: {
  entities: any;
  empresaId: string;
  cycleId: string;
  clientId: string;
}) {
  const { entities, empresaId, cycleId, clientId } = options;
  if (!empresaId || !cycleId || !clientId) return null;

  const generations = await entities.RoteiroGeracao.filter(
    { empresa_id: empresaId, ciclo_mensal_id: cycleId }, "-gerado_em", MAX_GENERATIONS,
  );
  if (!Array.isArray(generations) || !generations.length || generations.length >= MAX_GENERATIONS) return null;
  const latest = [...generations].sort((left, right) =>
    clean(right.gerado_em || right.created_date).localeCompare(clean(left.gerado_em || left.created_date)))[0];
  if (!latest || clean(latest.empresa_id) !== empresaId || clean(latest.cliente_id) !== clientId
    || clean(latest.aprovacao_cliente_status) === "ajuste_solicitado") return null;

  const conversationId = clean(latest.conversa_id);
  if (!conversationId) return null;
  const conversation = await entities.ConversaIA.get(conversationId);
  if (!conversation || clean(conversation.empresa_id) !== empresaId
    || clean(conversation.cliente_id) !== clientId || clean(conversation.ciclo_mensal_id) !== cycleId
    || clean(conversation.tipo) !== "roteiro") return null;

  const messages = await entities.MensagemIA.filter(
    { empresa_id: empresaId, conversa_id: conversationId }, "-ordem", MAX_MESSAGES,
  );
  if (!Array.isArray(messages) || messages.length >= MAX_MESSAGES) return null;
  const ordered = [...messages].sort((left, right) =>
    Number(left.ordem || 0) - Number(right.ordem || 0));
  const lastAssistant = [...ordered].reverse().find((item) => item.role === "assistant");
  const latestApproval = [...ordered].reverse()
    .filter((item) => item.role === "system")
    .map((item) => ({ item, approval: parseApprovalMarker(item.conteudo) }))
    .find(({ approval }) => approval);
  if (!latestApproval
    || Number(latestApproval.item.ordem || 0) < Number(lastAssistant?.ordem || 0)) return null;
  const sourceMessageId = clean(latestApproval.approval.sourceMessageId);
  if (sourceMessageId && clean(latest.mensagem_assistente_id)
    && sourceMessageId !== clean(latest.mensagem_assistente_id)) return null;

  const byNumber = new Map<number, any>();
  const duplicateNumbers = new Set<number>();
  for (const [index, video] of latestApproval.approval.videos.entries()) {
    const number = positiveNumber(video?.num ?? video?.numero ?? index + 1);
    if (!number || !clean(video?.legenda)) continue;
    if (byNumber.has(number)) { duplicateNumbers.add(number); continue; }
    byNumber.set(number, video);
  }
  for (const number of duplicateNumbers) byNumber.delete(number);
  if (!byNumber.size) return null;
  return { conversationId, videos: byNumber, total: latestApproval.approval.videos.length };
}

export function findApprovedRoteiroForDeliverable(
  approved: Awaited<ReturnType<typeof loadApprovedCycleRoteiroPackage>>,
  piece: { name?: string; type?: string },
) {
  if (!approved) return null;
  const name = clean(piece.name);
  const match = name.match(/^(?:reel|v[ií]deo|video|story(?:telling)?)\s*0*(\d+)$/i);
  const number = match ? positiveNumber(match[1])
    : approved.total === 1 && /^(?:reel|v[ií]deo|video|story(?:telling)?)$/i.test(name) ? 1 : 0;
  const video = number ? approved.videos.get(number) : null;
  if (!video) return null;

  const type = clean(piece.type).toLowerCase();
  const format = clean(video.formato).toLowerCase();
  if (/reel/i.test(format) && !["reels", "video_curto"].includes(type)) return null;
  if (/stor/i.test(format) && !["stories", "storytelling"].includes(type)) return null;
  if (/carrossel|card/i.test(format) && !["carrossel", "arte_estatica"].includes(type)) return null;
  const caption = clean(video.legenda);
  return caption
    ? { title: clean(video.titulo), caption, conversationId: approved.conversationId, script: video }
    : null;
}
