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

async function invokeFunction(functionName, payload) {
  try {
    const response = functionName === "nextosAI"
      ? await invokeNextOSBackendFunction(functionName, payload)
      : await base44.functions.invoke(functionName, payload);
    return unwrapBase44FunctionResponse(response);
  } catch (error) {
    throw normalizeBase44FunctionError(error);
  }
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
