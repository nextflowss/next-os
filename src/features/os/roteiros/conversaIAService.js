// @ts-nocheck
/**
 * conversaIAService.js
 * Camada de persistência para conversas e mensagens do Assistente de Roteiros IA.
 * Todas as operações são filtradas automaticamente pelo usuário logado via RLS.
 */
import { base44 } from "@/api/base44Client";

export async function getOrCreateConversa(pecaId = null) {
  // Busca a conversa ativa mais recente do tipo roteiro
  const all = await base44.entities.ConversaIA.filter(
    { tipo: "roteiro", status: "ativa" },
    "-data_ultima_interacao",
    1
  );
  if (all.length > 0) return all[0];

  // Não existe — cria nova
  return base44.entities.ConversaIA.create({
    titulo: "Roteiro IA — " + new Date().toLocaleDateString("pt-BR"),
    tipo: "roteiro",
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

export async function archiveAndNew(conversaId, pecaId = null) {
  if (conversaId) {
    await base44.entities.ConversaIA.update(conversaId, { status: "arquivada" }).catch(() => {});
  }
  return base44.entities.ConversaIA.create({
    titulo: "Roteiro IA — " + new Date().toLocaleDateString("pt-BR"),
    tipo: "roteiro",
    status: "ativa",
    peca_conteudo_id: pecaId || undefined,
    data_ultima_interacao: new Date().toISOString(),
  });
}

export async function listConversas(limit = 15) {
  return base44.entities.ConversaIA.filter({ tipo: "roteiro" }, "-data_ultima_interacao", limit);
}