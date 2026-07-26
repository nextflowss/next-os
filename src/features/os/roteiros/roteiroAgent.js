// @ts-nocheck
import { invokeNextosAI } from "@/services/ai/nextosAIGateway";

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

// O prompt do agente roteirista fica somente no gateway Vercel.
// Não duplicar aqui — sendMessageToAgent apenas envia o histórico de mensagens.

// ─── Chamada à API OpenAI (via função backend segura) ───────────────────────

export async function sendMessageToAgent(messages) {
  const content = await invokeNextosAI("roteiros", { messages });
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
