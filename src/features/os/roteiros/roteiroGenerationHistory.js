import { criarRoteiroGeracao, atualizarRoteiroGeracao } from "@/commands/ia/roteiro-geracao.commands";
import { unwrapCommandResult } from "@/services/core/command-result";
import { roteiroGeracaoService } from "@/services/ia/roteiro-geracao.service";

function normalizedQuantity(value) {
  const quantity = Math.floor(Number(value) || 0);
  return quantity > 0 ? quantity : 0;
}

export function roteiroGenerationTitles(videos = []) {
  return (Array.isArray(videos) ? videos : [])
    .map((video) => String(video?.titulo ?? video?.tema_titulo ?? video?.tema ?? "").trim())
    .filter(Boolean)
    .slice(0, 100);
}

export function totalRoteirosFromGenerations(generations = []) {
  return (Array.isArray(generations) ? generations : []).reduce(
    (total, generation) => total + normalizedQuantity(generation?.quantidade_roteiros),
    0,
  );
}

export async function listRoteiroGenerationsByConversation(conversaId) {
  if (!conversaId) return [];
  const rows = await roteiroGeracaoService.listByConversation(conversaId);
  return [...rows].sort((a, b) => Number(a.numero_geracao || 0) - Number(b.numero_geracao || 0));
}

// Resolve a conversa do PDF que o cliente devolveu, não apenas o chat ativo
// mais recente. A leitura já é filtrada no backend pelo tenant e pelo módulo.
export async function findPendingPortalScriptInCycle(cicloId, pecaId = "") {
  if (!cicloId) return null;
  const rows = await roteiroGeracaoService.listByCycle(cicloId);
  const pending = (Array.isArray(rows) ? rows : [])
    .filter((item) => item.aprovacao_cliente_status === "ajuste_solicitado"
      && String(item.ciclo_mensal_id || "") === String(cicloId)
      && String(item.peca_conteudo_id || "") === String(pecaId || "")
      && Boolean(String(item.conversa_id || "").trim()))
    .sort((a, b) => String(b.ajuste_cliente_solicitado_em || b.updated_date || "")
      .localeCompare(String(a.ajuste_cliente_solicitado_em || a.updated_date || "")));
  return pending[0] || null;
}

export async function registerRoteiroGeneration({
  conversa,
  quantidade,
  videos = [],
  userMessageId = "",
  assistantMessageId = "",
  auditOptions = {},
}) {
  const conversaId = String(conversa?.id || "").trim();
  const quantity = normalizedQuantity(quantidade);
  if (!conversaId || !quantity) return { generation: null, generations: [], total: 0, created: false };

  const existing = await listRoteiroGenerationsByConversation(conversaId);
  if (assistantMessageId) {
    const duplicate = existing.find((item) => item.mensagem_assistente_id === assistantMessageId);
    if (duplicate) {
      return { generation: duplicate, generations: existing, total: totalRoteirosFromGenerations(existing), created: false };
    }
  }

  const nextNumber = existing.reduce((max, item) => Math.max(max, Number(item.numero_geracao || 0)), 0) + 1;
  const generation = unwrapCommandResult(await criarRoteiroGeracao({
    conversa_id: conversaId,
    cliente_id: conversa?.cliente_id || "",
    ciclo_mensal_id: conversa?.ciclo_mensal_id || "",
    peca_conteudo_id: conversa?.peca_conteudo_id || "",
    numero_geracao: nextNumber,
    quantidade_roteiros: quantity,
    titulos: roteiroGenerationTitles(videos),
    mensagem_usuario_id: userMessageId || "",
    mensagem_assistente_id: assistantMessageId || "",
    gerado_em: new Date().toISOString(),
    revisoes: 0,
  }, auditOptions));

  const generations = [...existing, generation].sort((a, b) => Number(a.numero_geracao || 0) - Number(b.numero_geracao || 0));
  return { generation, generations, total: totalRoteirosFromGenerations(generations), created: true };
}

export async function registerLatestRoteiroRevision(conversaId, auditOptions = {}) {
  const generations = await listRoteiroGenerationsByConversation(conversaId);
  const latest = generations.at(-1);
  if (!latest) return { generation: null, generations };
  const generation = unwrapCommandResult(await atualizarRoteiroGeracao(latest.id, {
    revisoes: Number(latest.revisoes || 0) + 1,
    ultima_revisao_em: new Date().toISOString(),
  }, auditOptions));
  return {
    generation,
    generations: generations.map((item) => item.id === latest.id ? { ...item, ...generation } : item),
  };
}

export async function associateRoteiroGenerationContext(conversaId, context = {}, auditOptions = {}) {
  const generations = await listRoteiroGenerationsByConversation(conversaId);
  const next = [];
  for (const generation of generations) {
    const patch = {};
    if (!generation.cliente_id && context.clienteId) patch.cliente_id = context.clienteId;
    if (!generation.ciclo_mensal_id && context.cicloId) patch.ciclo_mensal_id = context.cicloId;
    if (!generation.peca_conteudo_id && context.pecaId) patch.peca_conteudo_id = context.pecaId;
    if (Object.keys(patch).length === 0) {
      next.push(generation);
      continue;
    }
    const updated = unwrapCommandResult(await atualizarRoteiroGeracao(generation.id, patch, auditOptions));
    next.push({ ...generation, ...updated });
  }
  return next.sort((a, b) => Number(a.numero_geracao || 0) - Number(b.numero_geracao || 0));
}

export async function linkLatestRoteiroGenerationPdf(conversaId, result, fileRole = "cliente", auditOptions = {}) {
  const generations = await listRoteiroGenerationsByConversation(conversaId);
  const latest = generations.at(-1);
  if (!latest || !result?.webViewLink) return { generation: null, generations };
  const role = fileRole === "producao" ? "producao" : "cliente";
  const savedAt = result.savedAt || new Date().toISOString();
  const generation = unwrapCommandResult(await atualizarRoteiroGeracao(latest.id, {
    drive_pdf_file_id: result.fileId || "",
    drive_pdf_url: result.webViewLink || "",
    drive_pdf_saved_at: savedAt,
    [`drive_${role}_pdf_file_id`]: result.fileId || "",
    [`drive_${role}_pdf_url`]: result.webViewLink || "",
    [`drive_${role}_pdf_saved_at`]: savedAt,
  }, auditOptions));
  return {
    generation,
    generations: generations.map((item) => item.id === latest.id ? { ...item, ...generation } : item),
  };
}
