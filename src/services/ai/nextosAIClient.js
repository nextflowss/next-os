import { base44 } from "@/api/base44Client";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";
import {
  Base44FunctionError,
  normalizeAIContent,
  normalizeBase44FunctionError,
  unwrapBase44FunctionResponse,
} from "@/services/ai/aiResponse";

const OPERATION_MAP = { "central-ia": "central_operacional", "propostas-ia": "gerar_proposta", "organizar-briefing": "organizar_briefing", "organizar-briefing-mensal": "organizar_briefing_mensal", "revisar-tarefa": "revisar_tarefa", "gerar-conteudo-peca": "gerar_conteudo", "resumo-dia": "resumo_dia", roteiros: "gerar_roteiro", "reescrever-roteiro": "reescrever_roteiro" };
const TEXT_OPERATIONS = new Set(["gerar_proposta", "resumo_dia", "gerar_roteiro", "reescrever_roteiro"]);

function functionErrorStatus(error) {
  return Number(error?.status ?? error?.response?.status ?? error?.data?.status ?? 0);
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createAIJobId(operation) {
  const uuid = globalThis.crypto?.randomUUID?.();
  return `${operation}:${uuid || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
}

function waitUntilForeground(timeoutMs = 20_000) {
  if (typeof document === "undefined" || document.visibilityState === "visible") return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled || document.visibilityState !== "visible") return;
      settled = true;
      document.removeEventListener("visibilitychange", done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => { if (!settled) { settled = true; document.removeEventListener("visibilitychange", done); resolve(); } }, timeoutMs);
    document.addEventListener("visibilitychange", done);
  });
}

async function refreshBase44Session() {
  try {
    await base44.auth.me();
    return true;
  } catch {
    return false;
  }
}

async function invokeFunction(functionName, payload) {
  const durablePayload = functionName === "nextosAI" && payload?.operation !== "health" && payload?.operation !== "usage_summary"
    ? { ...payload, jobId: payload?.jobId || createAIJobId(payload?.operation || "ai") }
    : payload;
  const maxAttempts = functionName === "nextosAI" ? 4 : 1;
  let lastError = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const response = functionName === "nextosAI"
        ? await invokeNextOSBackendFunction(functionName, durablePayload)
        : await base44.functions.invoke(functionName, durablePayload);
      return unwrapBase44FunctionResponse(response);
    } catch (rawError) {
      const error = normalizeBase44FunctionError(rawError);
      lastError = error;
      const status = functionErrorStatus(error);
      const authLike = status === 401 || status === 403;
      const transient = status === 0 || status === 408 || status === 429 || status === 502 || status === 503 || status === 504;
      const canRetry = functionName === "nextosAI" && attempt < maxAttempts - 1 && (authLike || transient);
      if (!canRetry) throw error;

      await waitUntilForeground();
      // iOS pode suspender a WebView no meio da chamada. Ao retornar, revalidamos
      // a sessão do SDK antes de repetir. Um 403 real continua 403 após a nova tentativa.
      if (authLike) await refreshBase44Session();
      await wait(450 + attempt * 650);
    }
  }

  throw lastError || new Base44FunctionError("Não foi possível concluir a solicitação.");
}

export async function invokeNextosAI(operation, payload = {}) {
  const mapped = OPERATION_MAP[operation] || operation;
  const result = await invokeFunction("nextosAI", { operation: mapped, ...payload });

  if (mapped === "central_operacional") {
    if (!result || typeof result !== "object" || Array.isArray(result)
      || typeof result.content !== "string" || !Array.isArray(result.actions)) {
      throw new Base44FunctionError("A Central IA retornou uma resposta estruturada inválida.", {
        code: "INVALID_AI_RESPONSE",
      });
    }
    return result;
  }

  if (!TEXT_OPERATIONS.has(mapped)) return result;

  const content = normalizeAIContent(result);
  if (typeof content !== "string") {
    throw new Base44FunctionError("A Function Base44 retornou uma resposta de IA inválida.", {
      code: "INVALID_AI_RESPONSE",
    });
  }
  return content;
}

export async function getNextosAIHealth() {
  const health = await invokeFunction("nextosAI", { operation: "health" });
  if (!health || typeof health !== "object" || Array.isArray(health)) {
    throw new Base44FunctionError("Não foi possível consultar a configuração.", {
      code: "INVALID_HEALTH_RESPONSE",
    });
  }

  return {
    openai_configured: health.openai_configured === true,
  };
}

export async function getNextosAIUsageSummary(month = "") {
  const result = await invokeFunction("nextosAI", { operation: "usage_summary", ...(month ? { month } : {}) });
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    throw new Base44FunctionError("Não foi possível consultar o uso de IA.", { code: "INVALID_AI_USAGE_RESPONSE" });
  }
  return result;
}

export async function transcribeAudioFile(file) {
  const result = await invokeFunction("transcribeAudio", { audio: file });
  const text = typeof result === "string" ? result : result?.text;
  if (typeof text !== "string" || !text.trim()) {
    throw new Base44FunctionError("Não foi possível transcrever este áudio.", {
      code: "INVALID_TRANSCRIPTION_RESPONSE",
    });
  }
  return text;
}

export { unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
