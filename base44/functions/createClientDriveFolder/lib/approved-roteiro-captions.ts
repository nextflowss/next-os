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

// Compatibilidade com os roteiros aprovados pelo Portal antes da criacao do
// marcador de aprovacao no chat. So usa a ultima versao quando os DOIS PDFs
// foram efetivamente salvos APOS ela e a aprovacao do cliente veio depois.
function parseRoteirosFromApprovedMessage(content: unknown) {
  const source = String(content || "");
  const headings = [...source.matchAll(/(?:^|\n)\s*(?:#{1,6}\s*)?\*{0,2}V[ií]deo\s*0*(\d+)\*{0,2}[^\n]*/gi)]
    .map((match) => ({ start: (match.index || 0) + (match[0].startsWith("\n") ? 1 : 0), number: positiveNumber(match[1]) }));
  const videos = new Map<number, any>();
  if (!headings.length || headings.length > 120) return null;
  for (const [index, heading] of headings.entries()) {
    if (!heading.number || videos.has(heading.number)) return null;
    const block = source.slice(heading.start, headings[index + 1]?.start ?? source.length);
    const title = clean((block.match(/(?:^|\n)\s*\*\*T[ií]tulo do v[ií]deo:\*\*\s*([^\n]+)/i) || [])[1]);
    const format = clean((block.match(/(?:^|\n)\s*\*\*Formato:\*\*\s*([^\n]+)/i) || [])[1]);
    const caption = clean((block.match(/(?:^|\n)\s*\*\*Legenda para publica[cç][aã]o:\*\*\s*([\s\S]*?)(?=\n\s*(?:\*\*[^:\n]{1,80}:\*\*|#{1,6}\s|---)|$)/i) || [])[1]);
    if (!title || !caption || !format) return null;
    videos.set(heading.number, {
      num: heading.number, titulo: title, legenda: caption, formato: format,
      texto_original: block.trim(),
    });
  }
  return videos;
}

function approvedPublishedAssistant(generation: any, conversationId: string, messages: any[]) {
  if (clean(generation?.aprovacao_cliente_status) !== "aprovado") return null;
  const lastNonSystem = [...messages].reverse().find((item) => item.role === "assistant" || item.role === "user");
  if (lastNonSystem?.role !== "assistant") return null;
  const assistant = lastNonSystem;
  // Sem marcadores de versao, os carimbos dos dois PDFs e da aprovacao
  // sao evidencias obrigatorias: nunca carregar um rascunho posterior.
  const assistantAt = Date.parse(clean(assistant.created_date));
  const clientPdfAt = Date.parse(clean(generation.drive_cliente_pdf_saved_at));
  const productionPdfAt = Date.parse(clean(generation.drive_producao_pdf_saved_at));
  const clientApprovalAt = Date.parse(clean(generation.aprovacao_cliente_em));
  if (![assistantAt, clientPdfAt, productionPdfAt, clientApprovalAt].every(Number.isFinite)) return null;
  if (!generation.drive_cliente_pdf_content_hash || !generation.drive_producao_pdf_content_hash) return null;
  if (assistantAt > Math.min(clientPdfAt, productionPdfAt) || Math.max(clientPdfAt, productionPdfAt) > clientApprovalAt) return null;
  const videos = parseRoteirosFromApprovedMessage(assistant.conteudo);
  if (!videos?.size || Number(generation.quantidade_roteiros || 0) !== videos.size) return null;
  return { conversationId, videos, total: videos.size };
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
  // Aprovacao interna e PDF no Drive nao autorizam alterar entregaveis:
  // usar somente a versao efetivamente aprovada no Portal do Cliente.
  if (!latest || clean(latest.empresa_id) !== empresaId || clean(latest.cliente_id) !== clientId
    || clean(latest.aprovacao_cliente_status) !== "aprovado"
    || (latest.ultima_revisao_em && latest.aprovacao_cliente_em
      && Date.parse(latest.ultima_revisao_em) > Date.parse(latest.aprovacao_cliente_em))) return null;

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
  // O marcador interno e a evidencia mais forte. Registros legados do
  // Portal, que nao possuem marcador, precisam provar que a ultima versao
  // precedeu os dois PDFs e a aprovacao do cliente.
  if (!latestApproval
    || Number(latestApproval.item.ordem || 0) < Number(lastAssistant?.ordem || 0)) {
    return approvedPublishedAssistant(latest, conversationId, ordered);
  }
  const sourceMessageId = clean(latestApproval.approval.sourceMessageId);
  if (sourceMessageId && clean(latest.mensagem_assistente_id)
    && sourceMessageId !== clean(latest.mensagem_assistente_id)) {
    return approvedPublishedAssistant(latest, conversationId, ordered);
  }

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
