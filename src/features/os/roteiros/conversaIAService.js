// @ts-nocheck
/**
 * conversaIAService.js
 * Camada de persistência para conversas e mensagens do Assistente de Roteiros IA.
 * Chats avulsos permanecem privados. Roteiros vinculados a cliente compõem o
 * histórico operacional compartilhado da empresa, respeitando as permissões do módulo.
 */
import { arquivarConversaIA, atualizarConversaIA, criarConversaIA, criarMensagemIA, excluirConversaIALogicamente } from "@/commands/ia/conversa-ia.commands";
import { unwrapCommandResult } from "@/services/core/command-result";
import { conversaIAService } from "@/services/ia/conversa-ia.service";
import { mensagemIAService } from "@/services/ia/mensagem-ia.service";
import { normalizeAIContent } from "@/services/ai/aiResponse";
import roteiroInflight from "@/services/ia/roteiro-inflight";
import { appendConfirmedAIMessage, cacheAIConversation, cacheAIMessages, fetchAICached, getAISessionScope, invalidateAIConversationList, removeCachedAIConversation } from "./aiHistoryCache";

function padProposalCodePart(value, size) {
  return String(value).padStart(size, "0");
}

export function createChronologicalProposalCode(now = new Date(), entropy) {
  const date = now instanceof Date ? now : new Date(now);
  const brazilParts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date).map(({ type, value }) => [type, value]));
  const day = [brazilParts.year, brazilParts.month, brazilParts.day].join("");
  const time = [
    brazilParts.hour,
    brazilParts.minute,
    brazilParts.second,
    padProposalCodePart(date.getUTCMilliseconds(), 3),
  ].join("");
  const source = entropy
    || globalThis.crypto?.randomUUID?.()
    || `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  const token = source.replace(/[^a-zA-Z0-9]/g, "").slice(0, 4).toUpperCase().padEnd(4, "0");
  return `PROP-${day}-${time}-${token}`;
}

export async function ensureProposalCode(conversa, auditOptions = {}) {
  if (!conversa || conversa.tipo !== "proposta" || conversa.codigo_proposta) return conversa;
  return unwrapCommandResult(await atualizarConversaIA(conversa.id, {
    codigo_proposta: createChronologicalProposalCode(),
  }, auditOptions));
}

function contentAsText(value) {
  const normalized = normalizeAIContent(value);
  if (typeof normalized === "string") return normalized;
  if (normalized === null || normalized === undefined) return "";
  return JSON.stringify(normalized, null, 2);
}

export function normalizeStoredAIMessage(message) {
  if (!message || message.role !== "assistant") return message;
  const key = Object.prototype.hasOwnProperty.call(message, "conteudo") ? "conteudo" : "content";
  return { ...message, [key]: contentAsText(message[key]) };
}

export function normalizeConversationContext(context = {}) {
  if (typeof context === "string") return { pecaId: context };
  return {
    clienteId: context?.clienteId || "",
    cicloId: context?.cicloId || "",
    pecaId: context?.pecaId || "",
  };
}

function contextPayload(context = {}) {
  const normalized = normalizeConversationContext(context);
  return {
    ...(normalized.clienteId ? { cliente_id: normalized.clienteId } : {}),
    ...(normalized.cicloId ? { ciclo_mensal_id: normalized.cicloId } : {}),
    ...(normalized.pecaId ? { peca_conteudo_id: normalized.pecaId } : {}),
  };
}

function creationContextPayload(context = {}, tipo = "roteiro") {
  const normalized = normalizeConversationContext(context);
  if (tipo !== "roteiro") return contextPayload(normalized);
  return {
    cliente_id: normalized.clienteId,
    ciclo_mensal_id: normalized.cicloId,
    peca_conteudo_id: normalized.pecaId,
  };
}

function conversationMatchesScope(conversa = {}, context = {}) {
  const normalized = normalizeConversationContext(context);
  if (normalized.pecaId) return conversa?.peca_conteudo_id === normalized.pecaId;
  if (normalized.cicloId) {
    return conversa?.ciclo_mensal_id === normalized.cicloId && !String(conversa?.peca_conteudo_id || "").trim();
  }
  if (normalized.clienteId) {
    return conversa?.cliente_id === normalized.clienteId
      && !String(conversa?.ciclo_mensal_id || "").trim()
      && !String(conversa?.peca_conteudo_id || "").trim();
  }
  return !String(conversa?.cliente_id || "").trim()
    && !String(conversa?.ciclo_mensal_id || "").trim()
    && !String(conversa?.peca_conteudo_id || "").trim();
}

export function getOrCreateConversa(context = {}, tipo = "roteiro", auditOptions = {}) {
  const operation = () => resolveConversa(context, tipo, auditOptions);
  return tipo === "roteiro"
    ? roteiroInflight(["open-conversation", normalizeConversationContext(context)], operation)
    : operation();
}

async function resolveConversa(context, tipo, auditOptions) {
  const labelMap = { roteiro: "Roteiro IA", central_ia: "Central IA", briefing: "Briefing", proposta: "Propostas IA" };
  const label = labelMap[tipo] || "Chat IA";
  const normalizedContext = normalizeConversationContext(context);

  // Reutiliza apenas uma conversa do MESMO escopo.
  // Chat do ciclo nunca pode ser reaproveitado como chat de uma peça e vice-versa.
  const filter = { tipo, status: "ativa" };
  if (normalizedContext.pecaId) filter.peca_conteudo_id = normalizedContext.pecaId;
  else if (normalizedContext.cicloId) filter.ciclo_mensal_id = normalizedContext.cicloId;
  else if (normalizedContext.clienteId) filter.cliente_id = normalizedContext.clienteId;

  const candidates = await conversaIAService.filter(
    filter,
    "-data_ultima_interacao",
    normalizedContext.pecaId ? 1 : 100
  );
  const current = candidates.find((conversa) => conversationMatchesScope(conversa, normalizedContext));
  if (current) return tipo === "proposta" ? ensureProposalCode(current, auditOptions) : current;

  // Não existe — cria nova
  const scope = getAISessionScope();
  const created = unwrapCommandResult(await criarConversaIA({
    titulo: `${label} — ${new Date().toLocaleDateString("pt-BR")}`,
    tipo,
    status: "ativa",
    ...(tipo === "proposta" ? { codigo_proposta: createChronologicalProposalCode() } : {}),
    ...contextPayload(normalizedContext),
    data_ultima_interacao: new Date().toISOString(),
  }, auditOptions));
  if (scope && scope === getAISessionScope()) {
    cacheAIConversation(created);
    void invalidateAIConversationList(tipo);
  }
  return created;
}

export function getConversaById(id) {
  return conversaIAService.getById(id);
}

// Cache usado apenas na abertura de uma conversa, nunca em validacoes de escrita.
export function getConversaByIdCached(id) {
  return fetchAICached("conversation", id, () => getConversaById(id));
}

export async function associateConversaContext(id, context = {}, auditOptions = {}) {
  if (!id) throw new Error("Conversa inválida.");
  const current = await getConversaById(id);
  const normalized = normalizeConversationContext(context);
  if (!normalized.clienteId) throw new Error("Selecione um cliente para continuar.");
  if (current.cliente_id && current.cliente_id !== normalized.clienteId) {
    throw new Error("Esta conversa já pertence a outro cliente e não pode ser alterada silenciosamente.");
  }
  if (current.ciclo_mensal_id && normalized.cicloId && current.ciclo_mensal_id !== normalized.cicloId) {
    throw new Error("Esta conversa já pertence a outro ciclo.");
  }
  if (current.ciclo_mensal_id && !current.peca_conteudo_id && normalized.pecaId) {
    throw new Error("Esta conversa pertence ao ciclo inteiro e não pode ser transformada em conversa de um entregável.");
  }
  if (current.peca_conteudo_id && normalized.pecaId && current.peca_conteudo_id !== normalized.pecaId) {
    throw new Error("Esta conversa já pertence a outro entregável.");
  }
  const payload = contextPayload(normalized);
  if (Object.keys(payload).every((key) => current[key] === payload[key])) return current;
  return unwrapCommandResult(await atualizarConversaIA(id, payload, auditOptions));
}

export async function loadMessages(conversaId) {
  const scope = getAISessionScope();
  const messages = await mensagemIAService.listByConversa(conversaId, 300);
  const normalized = messages.map(normalizeStoredAIMessage);
  if (scope && scope === getAISessionScope()) cacheAIMessages(conversaId, normalized);
  return normalized;
}

// Retorno de navegacao: nao usar para reconciliar retries nem aprovar roteiros.
export function loadMessagesCached(conversaId) {
  return fetchAICached("messages", conversaId, () => loadMessages(conversaId));
}

export async function saveMessage(conversaId, role, conteudo, ordem, auditOptions = {}) {
  const safeContent = role === "assistant" ? contentAsText(conteudo) : String(conteudo ?? "");
  const scope = getAISessionScope();
  const data = { conversa_id: conversaId, role, conteudo: safeContent, tipo_conteudo: "texto", ordem };
  const saved = unwrapCommandResult(await criarMensagemIA(data, auditOptions));
  if (scope && scope === getAISessionScope()) appendConfirmedAIMessage(conversaId, saved, data);
  return saved;
}

export function makeConversationTitle(text = "", fallback = "Nova conversa") {
  const clean = String(text || "")
    .replace(/\s+/g, " ")
    .replace(/[#*_`>\-]/g, "")
    .trim();
  if (!clean) return fallback;
  return clean.length > 42 ? `${clean.slice(0, 42)}...` : clean;
}

export async function updateConversa(conversaId, ultimaMensagem, extra = {}, auditOptions = {}) {
  const scope = getAISessionScope();
  const updated = unwrapCommandResult(await atualizarConversaIA(conversaId, {
    ultima_mensagem: String(ultimaMensagem || "").slice(0, 300),
    data_ultima_interacao: new Date().toISOString(),
    ...extra,
  }, auditOptions));
  if (scope && scope === getAISessionScope()) cacheAIConversation(updated);
  return updated;
}

export async function deleteConversa(id, auditOptions = {}) {
  const scope = getAISessionScope();
  const deleted = unwrapCommandResult(await excluirConversaIALogicamente(id, auditOptions));
  if (scope && scope === getAISessionScope()) {
    for (const tipo of ["roteiro", "central_ia", "proposta"]) removeCachedAIConversation(id, tipo);
  }
  return deleted;
}

export async function renameConversa(id, titulo, auditOptions = {}) {
  const scope = getAISessionScope();
  const updated = unwrapCommandResult(await atualizarConversaIA(id, { titulo }, auditOptions));
  if (scope && scope === getAISessionScope()) cacheAIConversation(updated);
  return updated;
}

export async function archiveAndNew(conversaId, context = {}, tipo = "roteiro") {
  const scope = getAISessionScope();
  const labelMap = { roteiro: "Roteiro IA", central_ia: "Central IA", briefing: "Briefing", proposta: "Propostas IA" };
  const label = labelMap[tipo] || "Chat IA";
  if (conversaId) {
    await arquivarConversaIA(conversaId).then(unwrapCommandResult).catch(() => {});
  }
  const created = unwrapCommandResult(await criarConversaIA({
    titulo: `${label} — ${new Date().toLocaleDateString("pt-BR")}`,
    tipo,
    status: "ativa",
    ...(tipo === "proposta" ? { codigo_proposta: createChronologicalProposalCode() } : {}),
    ...creationContextPayload(context, tipo),
    data_ultima_interacao: new Date().toISOString(),
  }));
  if (scope && scope === getAISessionScope()) {
    cacheAIConversation(created);
    void invalidateAIConversationList(tipo);
  }
  return created;
}

/** Sempre cria uma conversa nova — nunca reutiliza existente. */
export async function createNewConversa(tipo = "roteiro", context = {}, auditOptions = {}) {
  const scope = getAISessionScope();
  const labelMap = { roteiro: "Novo roteiro", central_ia: "Nova conversa", briefing: "Novo briefing", proposta: "Nova proposta" };
  const label = labelMap[tipo] || "Novo chat";
  const normalizedContext = normalizeConversationContext(context);
  const created = unwrapCommandResult(await criarConversaIA({
    titulo: `${label} — ${new Date().toLocaleDateString("pt-BR")}`,
    tipo,
    status: "ativa",
    ...(tipo === "proposta" ? { codigo_proposta: createChronologicalProposalCode() } : {}),
    ...creationContextPayload(normalizedContext, tipo),
    data_ultima_interacao: new Date().toISOString(),
  }, auditOptions));
  if (scope && scope === getAISessionScope()) {
    cacheAIConversation(created);
    void invalidateAIConversationList(tipo);
  }
  return created;
}

export async function listConversas(limit = 15, tipo = "roteiro") {
  const conversas = await conversaIAService.filter({ tipo }, "-data_ultima_interacao", limit);
  return conversas.filter((conversa) => conversa.status !== "excluida");
}

export function listConversasCached(limit = 30, tipo = "roteiro") {
  return fetchAICached("list", tipo, () => listConversas(limit, tipo));
}

export function refreshConversas(tipo) {
  return invalidateAIConversationList(tipo);
}

export async function listRoteiroConversasOrganizadas(limit = 100) {
  const conversas = await conversaIAService.filter({ tipo: "roteiro" }, "-data_ultima_interacao", limit);
  const visible = conversas.filter((conversa) => conversa.status !== "excluida");
  return {
    clientes: visible.filter((conversa) => Boolean(conversa.cliente_id)),
    avulsas: visible.filter((conversa) => !conversa.cliente_id),
  };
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
    const rawContent = m.conteudo ?? m.content ?? "";
    const content = m.role === "assistant" ? contentAsText(rawContent) : String(rawContent);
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
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export async function exportConversaById(conversa) {
  if (!conversa?.id) return;
  const msgs = await loadMessages(conversa.id);
  downloadConversationText(msgs, conversa.titulo || "conversa-ia");
}