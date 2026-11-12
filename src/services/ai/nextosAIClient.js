import { base44 } from "@/api/base44Client";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";
import {
  Base44FunctionError,
  normalizeAIContent,
  normalizeBase44FunctionError,
  unwrapBase44FunctionResponse,
} from "@/services/ai/aiResponse";

const OPERATION_MAP = { "central-ia": "central_operacional", "nex-memory": "manage_nex_instruction", "propostas-ia": "gerar_proposta", "organizar-briefing": "organizar_briefing", "organizar-briefing-mensal": "organizar_briefing_mensal", "revisar-tarefa": "revisar_tarefa", "gerar-conteudo-peca": "gerar_conteudo", "resumo-dia": "resumo_dia", roteiros: "gerar_roteiro", "reescrever-roteiro": "reescrever_roteiro" };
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
  // Leituras de configuracao/uso ja possuem retry e serializacao no gateway.
  // Nao multiplicar o mesmo orçamento aqui; geracoes continuam com retry duravel.
  const readOnlyAI = functionName === "nextosAI"
    && ["health", "usage_summary"].includes(durablePayload?.operation);
  const maxAttempts = functionName === "nextosAI"
    ? (readOnlyAI ? 1 : 4) : 1;
  let lastError = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const response = await invokeNextOSBackendFunction(functionName, durablePayload);
      return unwrapBase44FunctionResponse(response);
    } catch (rawError) {
      const error = normalizeBase44FunctionError(rawError);
      lastError = error;
      const status = functionErrorStatus(error);
      const authLike = status === 401 || status === 403;
      const transient = status === 0 || status === 408 || status === 429 || status === 502 || status === 503 || status === 504;
      const nonRetryableQuota = ["OPENAI_INSUFFICIENT_QUOTA", "AI_CREDIT_QUOTA_EXCEEDED", "AI_CREDIT_USAGE_UNCONFIRMED", "AI_CREDIT_USAGE_UNAVAILABLE"].includes(error.code);
      const nonRetryableMemory = String(error.code || "").startsWith("NEX_INSTRUCTION_") && status < 500;
      const canRetry = functionName === "nextosAI" && !nonRetryableQuota && !nonRetryableMemory && attempt < maxAttempts - 1 && (authLike || transient);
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
  const clientLocalDate = mapped === "central_operacional"
    ? new Intl.DateTimeFormat("en-CA").format(new Date())
    : "";
  const result = await invokeFunction("nextosAI", {
    operation: mapped,
    ...payload,
    ...(clientLocalDate ? { clientLocalDate, channel: payload?.channel || "web" } : {}),
  });

  if (mapped === "central_operacional") {
    if (!result || typeof result !== "object" || Array.isArray(result)
      || typeof result.content !== "string" || !Array.isArray(result.actions)) {
      throw new Base44FunctionError("O Nex retornou uma resposta estruturada inválida.", {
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

let healthInFlight = null;
let cachedPositiveHealth = null;
let lastPositiveHealthAt = 0;

export async function getNextosAIHealth({ force = false } = {}) {
  // Não perder o estado válido por consultas repetidas de focus/pageshow.
  if (!force && cachedPositiveHealth && Date.now() - lastPositiveHealthAt < 60_000) {
    return cachedPositiveHealth;
  }
  if (healthInFlight) return healthInFlight;
  const request = (async () => {
    const health = await invokeFunction("nextosAI", { operation: "health" });
    if (!health || typeof health !== "object" || Array.isArray(health)) {
      throw new Base44FunctionError("Não foi possível consultar a configuração.", {
        code: "INVALID_HEALTH_RESPONSE",
      });
    }
    const result = { openai_configured: health.openai_configured === true };
    if (result.openai_configured) {
      cachedPositiveHealth = result;
      lastPositiveHealthAt = Date.now();
    } else {
      cachedPositiveHealth = null;
    }
    return result;
  })();
  healthInFlight = request;
  try { return await request; } finally { if (healthInFlight === request) healthInFlight = null; }
}

const usageInFlight = new Map();
const usageCache = new Map();
const AI_USAGE_CACHE_TTL_MS = 60_000;

export async function getNextosAIUsageSummary(month = "", { force = false } = {}) {
  const key = month || "current";
  const cached = usageCache.get(key);
  if (!force && cached && Date.now() - cached.at < AI_USAGE_CACHE_TTL_MS) return cached.value;
  if (usageInFlight.has(key)) return usageInFlight.get(key);

  const request = (async () => {
    const result = await invokeFunction("nextosAI", { operation: "usage_summary", ...(month ? { month } : {}) });
    if (!result || typeof result !== "object" || Array.isArray(result)) {
      throw new Base44FunctionError("Não foi possível consultar o uso de IA.", { code: "INVALID_AI_USAGE_RESPONSE" });
    }
    usageCache.set(key, { at: Date.now(), value: result });
    return result;
  })();

  usageInFlight.set(key, request);
  try {
    return await request;
  } finally {
    if (usageInFlight.get(key) === request) usageInFlight.delete(key);
  }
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
