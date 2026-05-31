// @ts-nocheck
import { base44 } from "@/api/base44Client";

/**
 * roteiroAgent.js
 * Agente OpenAI para geração de roteiros de vídeo no Next OS
 */

export const OPENAI_KEY_STORAGE = "nextos_openai_api_key";

// Static default OpenAI key for this installation. When no key is saved in
// localStorage, the agent will fall back to this value. The key is kept
// outside of localStorage so that users are not prompted to enter it on
// each login. To update the key globally, edit this constant and redeploy
// the application. NOTE: storing keys directly in source code is less
// secure than using a secrets manager. Use this approach only if you
// understand the risks.
// Default OpenAI key. This constant is injected at build time so that
// deployed apps use a single API key without requiring each user to
// configure it manually. Keep this secret and avoid checking it into
// public repositories.
// A chave padrão foi removida. Use AppConfig no backend para configurar a
// chave da API de maneira segura. Deixar a constante vazia impede que a
// aplicação utilize uma chave embutida no código.
const DEFAULT_OPENAI_API_KEY = "";
export const ROTEIROS_STORAGE_PREFIX = "nextos_roteiros_peca_";

export function getOpenAIKey() {
  // A partir desta versão a chave é obtida do backend (AppConfig). Para
  // compatibilidade, retornamos vazio sempre. Não mais consultamos
  // localStorage nem chave padrão aqui.
  return "";
}

export function saveOpenAIKey(key) {
  // Este método foi mantido por compatibilidade, mas não realiza mais
  // nenhuma operação porque a chave é salva no backend através do OSConfig.
  console.warn("saveOpenAIKey foi invocado, mas a chave agora é salva no backend.");
}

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

// O prompt do agente roteirista fica no backend (functions/generateRoteiroIA.js)
// e em lib/prompts/roteiroSystemPrompt.js (fonte de documentação).
// Não duplicar aqui — sendMessageToAgent apenas envia o histórico de mensagens.

// ─── Chamada à API OpenAI (via função backend segura) ───────────────────────

export async function sendMessageToAgent(messages) {
  // A chave OpenAI fica nos Secrets do Base44 e é lida apenas pelo backend.
  // O frontend nunca recebe nem envia a chave — apenas o histórico de mensagens.
  const res = await base44.functions.invoke('generateRoteiroIA', { messages });
  if (res.data?.error) throw new Error(res.data.error);
  const content = res.data?.content;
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