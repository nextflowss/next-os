// @ts-nocheck
import { invokeNextosAI } from "@/services/ai/nextosAIClient";

/**
 * roteiroAgent.js
 * Agente OpenAI para geração de roteiros de vídeo no Next OS
 */

export const ROTEIROS_STORAGE_PREFIX = "nextos_roteiros_peca_";

export function getSavedRoteiros(pecaId) {
  if (!pecaId) return null;
  const raw = localStorage.getItem(ROTEIROS_STORAGE_PREFIX + pecaId);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

export function saveRoteiros(pecaId, roteiros) {
  if (!pecaId) return;
  localStorage.setItem(ROTEIROS_STORAGE_PREFIX + pecaId, JSON.stringify(roteiros));
}

export function clearRoteiros(pecaId) {
  if (!pecaId) return;
  localStorage.removeItem(ROTEIROS_STORAGE_PREFIX + pecaId);
}

// O prompt do agente roteirista fica somente na Function Base44.
// Não duplicar aqui — sendMessageToAgent apenas envia o histórico de mensagens.

// ─── Chamada à API OpenAI (via função backend segura) ───────────────────────

// A Function aceita no máximo 50 mensagens e 16 mil caracteres por mensagem.
// Como uma resposta completa com vários vídeos pode ultrapassar esse tamanho,
// quebramos mensagens longas em blocos antes de reenviar o histórico. Isso
// preserva a versão anterior para pedidos como "atualize os vídeos 2, 3 e 4"
// sem fazer a própria resposta da IA invalidar o próximo turno.
export const ROTEIRO_API_MESSAGE_CHARS = 14_000;
export const ROTEIRO_API_MAX_MESSAGES = 48;
export const ROTEIRO_API_MAX_HISTORY_CHARS = 120_000;

function splitRoteiroMessage(message) {
  if (!message || !["user", "assistant"].includes(message.role)) return [];
  const content = typeof message.content === "string" ? message.content : String(message.content ?? "");
  if (!content) return [];
  if (content.length <= ROTEIRO_API_MESSAGE_CHARS) return [{ role: message.role, content }];

  const chunks = [];
  let start = 0;
  while (start < content.length) {
    let end = Math.min(start + ROTEIRO_API_MESSAGE_CHARS, content.length);
    if (end < content.length) {
      const lineBreak = content.lastIndexOf("\n", end);
      if (lineBreak > start + Math.floor(ROTEIRO_API_MESSAGE_CHARS * 0.6)) end = lineBreak + 1;
    }
    chunks.push({ role: message.role, content: content.slice(start, end) });
    start = end;
  }
  return chunks;
}

export function prepareRoteiroMessages(messages = []) {
  const expanded = (Array.isArray(messages) ? messages : []).flatMap(splitRoteiroMessage);
  const selected = [];
  let totalChars = 0;

  // Mantém primeiro o contexto mais recente. O limite total evita conversas
  // antigas demais estourarem o contexto do modelo, sem perder o turno atual.
  for (let index = expanded.length - 1; index >= 0; index -= 1) {
    const message = expanded[index];
    if (selected.length >= ROTEIRO_API_MAX_MESSAGES) break;
    if (selected.length > 0 && totalChars + message.content.length > ROTEIRO_API_MAX_HISTORY_CHARS) break;
    selected.push(message);
    totalChars += message.content.length;
  }

  return selected.reverse();
}

export async function sendMessageToAgent(messages, { jobId = "" } = {}) {
  const preparedMessages = prepareRoteiroMessages(messages);
  if (!preparedMessages.length) throw new Error("Envie uma mensagem para continuar o roteiro.");
  // Reutiliza a mesma geração quando o usuário retoma uma tentativa interrompida.
  const content = await invokeNextosAI("roteiros", { messages: preparedMessages, ...(jobId ? { jobId } : {}) });
  if (!content) throw new Error('Resposta vazia da IA. Tente novamente.');
  return content;
}

// ─── Parser de resposta ───────────────────────────────────────────────────────

export function parseAgentResponse(content) {
  const trimmed = content.trim();

  // 1. Resposta é JSON puro
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed.status === "roteiros_gerados" || parsed.status === "roteiros.gerados") {
        return { type: "roteiros", data: parsed };
      }
    } catch {}
  }

  // 2. JSON dentro de markdown
  const jsonMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[1].trim());
      if (parsed.status === "roteiros_gerados") return { type: "roteiros", data: parsed };
    } catch {}
  }

  // 3. JSON embutido com texto antes (ex: "Perfeito! {\"status\"...").
  // Captura o bloco JSON mesmo que a IA insira texto preambülo.
  const startIdx = trimmed.indexOf('{"status"');
  if (startIdx !== -1) {
    try {
      const parsed = JSON.parse(trimmed.slice(startIdx));
      if (parsed.status === "roteiros_gerados" || parsed.status === "roteiros.gerados") {
        return { type: "roteiros", data: parsed };
      }
    } catch {}
  }

  return { type: "text", data: content };
}
