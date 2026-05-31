// @ts-nocheck
/**
 * conversaIAService.js
 * Camada de persistência para conversas e mensagens do Assistente de Roteiros IA.
 * Todas as operações são filtradas automaticamente pelo usuário logado via RLS.
 */
import { base44 } from "@/api/base44Client";

export async function getOrCreateConversa(pecaId = null, tipo = "roteiro") {
  const labelMap = { roteiro: "Roteiro IA", central_ia: "Central IA", briefing: "Briefing", proposta: "Propostas IA" };
  const label = labelMap[tipo] || "Chat IA";

  // Busca a conversa ativa mais recente do tipo.
  // Para roteiros vinculados a uma peça, mantém uma memória por peça.
  // Para Central IA e chats gerais, reutiliza a conversa ativa mais recente do tipo.
  const filter = { tipo, status: "ativa" };
  if (pecaId) filter.peca_conteudo_id = pecaId;

  const all = await base44.entities.ConversaIA.filter(
    filter,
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

export function makeConversationTitle(text = "", fallback = "Nova conversa") {
  const clean = String(text || "")
    .replace(/\s+/g, " ")
    .replace(/[#*_`>\-]/g, "")
    .trim();
  if (!clean) return fallback;
  return clean.length > 42 ? `${clean.slice(0, 42)}...` : clean;
}

export async function updateConversa(conversaId, ultimaMensagem, extra = {}) {
  return base44.entities.ConversaIA.update(conversaId, {
    ultima_mensagem: String(ultimaMensagem || "").slice(0, 300),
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
  const labelMap = { roteiro: "Roteiro IA", central_ia: "Central IA", briefing: "Briefing", proposta: "Propostas IA" };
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
  const labelMap = { roteiro: "Novo roteiro", central_ia: "Nova conversa", briefing: "Novo briefing", proposta: "Nova proposta" };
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

export function downloadConversationText(messages = [], titulo = "conversa-ia") {
  const safeTitle = (titulo || "conversa-ia")
    .toString()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9-_ ]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .toLowerCase() || "conversa-ia";

  const lines = messages.map((m, index) => {
    const role = m.role === "user" ? "USUÁRIO" : "ASSISTENTE";
    const date = m.created_date || m.ts?.toISOString?.() || "";
    const content = m.conteudo || m.content || "";
    return `#${index + 1} ${role}${date ? ` — ${date}` : ""}
${content}`;
  });

  const text = `Histórico da conversa: ${titulo}\nExportado em: ${new Date().toLocaleString("pt-BR")}\n\n${lines.join("\n\n---\n\n")}`;
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${safeTitle}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function exportConversaById(conversa) {
  if (!conversa?.id) return;
  const msgs = await loadMessages(conversa.id);
  downloadConversationText(msgs, conversa.titulo || "conversa-ia");
}
