// Cache de navegacao IA: exclusivamente memoria da aba e escopo do perfil autorizado.
// Nunca persistir mensagens, credenciais ou historico em localStorage/sessionStorage.
// Leituras de idempotencia, aprovacao e reconciliacao continuam usando loadMessages (rede).
import { queryClientInstance } from "@/lib/query-client";
import { getCurrentAccessProfile } from "@/security/access-session";

export const AI_HISTORY_FRESH_MS = 2 * 60_000;

export function clearAIHistorySession() {
  previousActiveConversation.clear();
  queryClientInstance.removeQueries({ queryKey: ["nextos-ai-history"] });
}
const previousActiveConversation = new Map();

export function getAISessionScope() {
  const profile = getCurrentAccessProfile();
  const empresaId = String(profile?.empresa_id || "");
  const identity = String(profile?.user_id || profile?.id || "");
  if (!empresaId || !identity || profile?.status !== "ativo") return "";
  return `${empresaId}:${identity}`;
}

export function aiHistoryKey(kind, identifier, scope = getAISessionScope()) {
  return scope ? ["nextos-ai-history", scope, kind, String(identifier || "")] : null;
}

export function getCachedAIMessages(id) {
  const key = aiHistoryKey("messages", id);
  return key ? queryClientInstance.getQueryData(key) : undefined;
}

export function getCachedAIConversation(id) {
  const key = aiHistoryKey("conversation", id);
  return key ? queryClientInstance.getQueryData(key) : undefined;
}

export function getCachedAIConversations(tipo) {
  const key = aiHistoryKey("list", tipo);
  return key ? queryClientInstance.getQueryData(key) : undefined;
}

export function getCachedAIValue(kind, id) {
  const key = aiHistoryKey(kind, id);
  return key ? queryClientInstance.getQueryData(key) : undefined;
}

export function cacheAIValue(kind, id, value) {
  const key = aiHistoryKey(kind, id);
  if (key) queryClientInstance.setQueryData(key, value);
}

export function invalidateAICache(kind, id) {
  const key = aiHistoryKey(kind, id);
  return key ? queryClientInstance.invalidateQueries({ queryKey: key, exact: true }) : Promise.resolve();
}

export function rememberAIConversation(tipo, id) {
  const scope = getAISessionScope();
  if (!scope) return;
  const key = `${scope}:${tipo}`;
  if (id) previousActiveConversation.set(key, String(id));
  else previousActiveConversation.delete(key);
}

export function getRememberedAIConversation(tipo) {
  const scope = getAISessionScope();
  return scope ? previousActiveConversation.get(`${scope}:${tipo}`) || null : null;
}

export function cacheAIConversation(record) {
  if (!record?.id) return;
  const key = aiHistoryKey("conversation", record.id);
  if (key) queryClientInstance.setQueryData(key, (current) => ({ ...(current && typeof current === "object" ? current : {}), ...record }));
  // Comandos podem devolver apenas os campos alterados, sem o tipo da conversa.
  // Atualizar somente listas onde ela ja aparece, nunca inserir em outro tipo.
  for (const tipo of ["roteiro", "central_ia", "proposta"]) {
    const listKey = aiHistoryKey("list", tipo);
    if (!listKey) continue;
    queryClientInstance.setQueryData(listKey, (current) => {
      if (!Array.isArray(current)) return current;
      const existing = current.find((row) => row.id === record.id);
      if (!existing && record.tipo !== tipo) return current;
      const next = current.filter((row) => row.id !== record.id);
      if (record.status !== "excluida") next.unshift({ ...existing, ...record });
      return next.sort((a, b) => String(b.data_ultima_interacao || "").localeCompare(String(a.data_ultima_interacao || ""))).slice(0, 30);
    });
  }
}

export function cacheAIMessages(id, messages) {
  const key = aiHistoryKey("messages", id);
  if (key && Array.isArray(messages)) queryClientInstance.setQueryData(key, messages);
}

export function appendConfirmedAIMessage(id, result, fallback) {
  const key = aiHistoryKey("messages", id);
  if (!key || !result?.id) return;
  queryClientInstance.setQueryData(key, (existing) => {
    if (!Array.isArray(existing)) return existing;
    if (existing.some((msg) => msg.id === result.id)) return existing;
    const message = { ...fallback, ...result, id: result.id };
    return [...existing, message].sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0));
  });
}

export function removeCachedAIConversation(id, tipo) {
  const listKey = aiHistoryKey("list", tipo);
  if (listKey) queryClientInstance.setQueryData(listKey, (rows) => Array.isArray(rows) ? rows.filter((row) => row.id !== id) : rows);
  const latestKey = aiHistoryKey("latest", tipo);
  if (latestKey) queryClientInstance.removeQueries({ queryKey: latestKey, exact: true });
  const conversationKey = aiHistoryKey("conversation", id);
  const messagesKey = aiHistoryKey("messages", id);
  if (conversationKey) queryClientInstance.removeQueries({ queryKey: conversationKey, exact: true });
  if (messagesKey) queryClientInstance.removeQueries({ queryKey: messagesKey, exact: true });
  const scope = getAISessionScope();
  if (scope && previousActiveConversation.get(`${scope}:${tipo}`) === id) rememberAIConversation(tipo, null);
}

export function invalidateAIConversationList(tipo) {
  const key = aiHistoryKey("list", tipo);
  if (key) return queryClientInstance.invalidateQueries({ queryKey: key, exact: true });
}

export async function fetchAICached(kind, id, fetcher, { freshMs = AI_HISTORY_FRESH_MS } = {}) {
  const key = aiHistoryKey(kind, id);
  if (!key) return fetcher();
  return queryClientInstance.fetchQuery({
    queryKey: key,
    queryFn: fetcher,
    staleTime: freshMs,
    gcTime: 2 * 60 * 60_000,
    retry: false,
  });
}
