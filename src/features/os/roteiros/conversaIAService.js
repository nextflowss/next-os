// @ts-nocheck
/**
 * conversaIAService.js
 * Camada de persistência para conversas e mensagens do Assistente de Roteiros IA.
 * Todas as operações são filtradas automaticamente pelo usuário logado via RLS.
 */
import { base44 } from "@/api/base44Client";

export async function getOrCreateConversa(pecaId = null, tipo = "roteiro") {
  const labelMap = { roteiro: "Roteiro IA", central_ia: "Central IA", briefing: "Briefing" };
  const label = labelMap[tipo] || "Chat IA";
  // Busca a conversa ativa mais recente do tipo
  const all = await base44.entities.ConversaIA.filter(
    { tipo, status: "ativa" },
    "-data_ultima_interacao",
    1
  );
  if (all.length > 0) return all[0];

  // Não existe — cria nova
  return base44.entities.ConversaIA.create({
    titulo: `${label} — ${new Date().toLocaleDateString("pt-BR")}`,
    tipo,
    status: "ativa",
    peca_conteudo_id: pecaId || undefined,
    data_ultima_interacao: new Date().toISOString(),
  });
}

export async function loadMessages(conversaId) {
  return base44.entities.MensagemIA.filter({ conversa_id: conversaId }, "ordem", 300);
}

export async function saveMessage(conversaId, role, conteudo, ordem) {
  return base44.entities.MensagemIA.create({
    conversa_id: conversaId,
    role,
    conteudo,
    tipo_conteudo: "texto",
    ordem,
  });
}

export async function updateConversa(conversaId, ultimaMensagem, extra = {}) {
  return base44.entities.ConversaIA.update(conversaId, {
    ultima_mensagem: ultimaMensagem.slice(0, 300),
    data_ultima_interacao: new Date().toISOString(),
    ...extra,
  });
}

export async function deleteConversa(id) {
  return base44.entities.ConversaIA.update(id, { status: "excluida" });
}

export async function renameConversa(id, titulo) {
  return base44.entities.ConversaIA.update(id, { titulo });
}

export async function archiveAndNew(conversaId, pecaId = null, tipo = "roteiro") {
  const labelMap = { roteiro: "Roteiro IA", central_ia: "Central IA", briefing: "Briefing" };
  const label = labelMap[tipo] || "Chat IA";
  if (conversaId) {
    await base44.entities.ConversaIA.update(conversaId, { status: "arquivada" }).catch(() => {});
  }
  return base44.entities.ConversaIA.create({
    titulo: `${label} — ${new Date().toLocaleDateString("pt-BR")}`,
    tipo,
    status: "ativa",
    peca_conteudo_id: pecaId || undefined,
    data_ultima_interacao: new Date().toISOString(),
  });
}

/** Sempre cria uma conversa nova — nunca reutiliza existente. */
export async function createNewConversa(tipo = "roteiro") {
  const labelMap = { roteiro: "Novo roteiro", central_ia: "Nova conversa", briefing: "Novo briefing" };
  const label = labelMap[tipo] || "Novo chat";
  return base44.entities.ConversaIA.create({
    titulo: `${label} — ${new Date().toLocaleDateString("pt-BR")}`,
    tipo,
    status: "ativa",
    data_ultima_interacao: new Date().toISOString(),
  });
}

export async function listConversas(limit = 15, tipo = "roteiro") {
  return base44.entities.ConversaIA.filter({ tipo }, "-data_ultima_interacao", limit);
}