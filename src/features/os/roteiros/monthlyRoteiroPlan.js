const SCRIPTABLE_TYPES = new Set([
  "reels", "video_curto", "storytelling", "criativo_campanha",
  "video_institucional", "stories",
]);

const positiveInteger = value => {
  const number = Math.floor(Number(value) || 0);
  return Number.isFinite(number) && number > 0 ? number : 0;
};

export function hasPieceRoteiro(piece = {}, generations = []) {
  if (piece.publicado === true || ["aprovado", "publicado"].includes(piece.status_da_peca)) return true;
  if (String(piece.status_roteiro || "").toLowerCase() === "gerado") return true;
  if (String(piece.roteiro_conversa_id || "").trim()) return true;
  if (String(piece.roteiros_ia || "").trim()) return true;
  if (String(piece.roteiro_drive_url || "").trim()) return true;
  return generations.some(row =>
    String(row.peca_conteudo_id || "") === String(piece.id || "") &&
    positiveInteger(row.quantidade_roteiros) > 0
  );
}

function taskRoteiroQuantity(task = {}) {
  if (task.tipo !== "roteiro" && !/roteiros?/i.test(String(task.titulo || ""))) return 0;
  const text = String(task.titulo || "");
  const match = text.match(/\b(\d{1,2})\s*(?:v[ií]deos?|reels|roteiros?|stories)\b/i);
  return Math.min(50, positiveInteger(match?.[1]));
}

export function countMonthlyPautas(text = "") {
  return String(text || "").split("\n").filter(line => /^\s*\d{1,2}[.)]\s*\S/.test(line)).length;
}

/**
 * A pauta editorial (6 ideias) NUNCA define por si só o volume de vídeos.
 * Fontes prioritárias:
 *  1) entregáveis individuais do ciclo, descontando os que já têm roteiro;
 *  2) tarefa de roteiros do ciclo - gerações já registradas no próprio ciclo.
 * Não assume volume se nenhuma das duas fontes existir.
 */
/** @param {{cicloId?:string, pecas?:any[], tarefas?:any[], geracoes?:any[]}} [options] */
export function getMonthlyRoteiroPlan({ cicloId, pecas = [], tarefas = [], geracoes = [] } = {}) {
  if (!cicloId) return { mode: "none", total: 0, generated: 0, pendingCount: 0, pendingPieces: [], canGenerate: false, unlinkedCount: 0 };

  const eligiblePieces = (Array.isArray(pecas) ? pecas : [])
    .filter(item =>
      item?.arquivado !== true && item.ciclo_mensal_id === cicloId &&
      item.status_da_peca !== "cancelado" &&
      SCRIPTABLE_TYPES.has(String(item.tipo_de_peca || ""))
    )
    .sort((a, b) => Number(a.ordem_da_peca || 0) - Number(b.ordem_da_peca || 0));
  const generationRows = (Array.isArray(geracoes) ? geracoes : [])
    .filter(row => row?.ciclo_mensal_id === cicloId);
  const unlinkedCount = generationRows
    .filter(row => !String(row.peca_conteudo_id || "").trim())
    .reduce((count, row) => count + positiveInteger(row.quantidade_roteiros), 0);

  if (eligiblePieces.length) {
    const pendingPieces = eligiblePieces.filter(piece => !hasPieceRoteiro(piece, generationRows));
    // When old package generations are not associated with individual pieces,
    // their correspondence is unknown. Never produce duplicates automatically.
    const hasUnlinked = unlinkedCount > 0 && pendingPieces.length > 0;
    return {
      mode: "pieces",
      total: eligiblePieces.length,
      generated: eligiblePieces.length - pendingPieces.length,
      pendingCount: pendingPieces.length,
      pendingPieces,
      unlinkedCount,
      canGenerate: pendingPieces.length > 0 && !hasUnlinked,
      needsReconciliation: hasUnlinked,
    };
  }

  const quantities = (Array.isArray(tarefas) ? tarefas : [])
    .filter(task => task?.ciclo_mensal_id === cicloId)
    .map(taskRoteiroQuantity);
  const total = Math.max(0, ...quantities);
  const previouslyGenerated = generationRows.reduce((count, row) => count + positiveInteger(row.quantidade_roteiros), 0);
  const pendingCount = Math.max(0, total - previouslyGenerated);
  return {
    mode: total > 0 ? "task" : "unknown",
    total,
    generated: Math.min(total, previouslyGenerated),
    pendingCount,
    pendingPieces: [],
    unlinkedCount,
    canGenerate: total > 0 && pendingCount > 0,
    needsReconciliation: false,
  };
}

export function buildMonthlyRoteiroRequest(plan, { clientName = "", monthName = "" } = {}) {
  const count = positiveInteger(plan?.pendingCount);
  if (!plan?.canGenerate || !count) return "";
  const noun = count === 1 ? "roteiro" : "roteiros";
  const adjective = count === 1 ? "NOVO" : "NOVOS";
  const context = [
    clientName ? "Cliente: " + clientName + "." : "",
    monthName ? "Ciclo: " + monthName + "." : "",
  ].filter(Boolean).join(" ");
  const targetPieces = plan.mode === "pieces"
    ? "\nEntregáveis ainda SEM roteiro (seguir esta ordem, um roteiro por entregável):\n" +
      plan.pendingPieces.map((piece, index) =>
        (index + 1) + ". " + String(piece.nome_peca || piece.tema_titulo || "Vídeo " + (index + 1)).trim() +
        (piece.tipo_de_peca ? " [" + piece.tipo_de_peca + "]" : "")
      ).join("\n")
    : "\nA etapa de Roteiros deste ciclo prevê " + plan.total +
      " vídeo(s), sendo " + plan.generated + " roteiro(s) já gerados e " + count + " ainda faltando.";

  return "Gere exatamente " + count + " " + noun + " de vídeo " + adjective + " para os entregáveis ainda pendentes do mês. " +
    context + targetPieces + "\n\nSe houver BRIEFING MENSAL e/ou PLANO DE PAUTAS neste ciclo, use-os como referência inicial de planejamento, não como obrigação imutável. " +
    "Instruções mais recentes e explícitas do usuário têm prioridade quando houver mudança de campanha, tema, objetivo ou abordagem. " +
    "Preserve apenas fatos e restrições que não tenham sido explicitamente alterados e não invente informações ausentes. " +
    "Não reescreva, duplique ou substitua roteiros já gerados. " +
    "Use linguagem natural, gancho forte, conteúdo que entregue valor e CTA curto/coerente com o objetivo. " +
    "Não invente promoções, depoimentos, local de eventos ou fatos que o cliente não informou. " +
    (count === 1 ? "Entregue somente o roteiro que falta" : "Entregue somente os " + count + " roteiros que faltam") +
    ", numerados a partir de Vídeo 1 nesta nova leva.";
}
