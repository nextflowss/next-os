import { base44 } from "@/api/base44Client";
import {
  Base44FunctionError,
  normalizeBase44FunctionError,
  unwrapBase44FunctionResponse,
} from "@/services/ai/aiResponse";

const COMPATIBILITY_HOST_FUNCTION = "createClientDriveFolder";
const COMPATIBLE_FUNCTIONS = new Set(["manageNextOSAccess", "nextosAuthorizedData"]);
const REGISTRY_ERROR_CODES = new Set([
  "FUNCTION_NOT_FOUND",
  "FUNCTION_NOT_REGISTERED",
  "FUNCTION_NOT_DEPLOYED",
]);

function registryErrorText(error) {
  const payloads = [error?.response?.data, error?.data, error];
  return payloads.flatMap((payload) => {
    if (typeof payload === "string") return [payload];
    if (!payload || typeof payload !== "object") return [];
    return [payload.error, payload.message, payload.detail, payload.code]
      .filter((value) => typeof value === "string");
  }).join(" ");
}

function isMissingFunctionRegistration(error) {
  const normalized = normalizeBase44FunctionError(error);
  if (normalized.status !== 404) return false;

  const code = String(normalized.code || "").toUpperCase();
  if (REGISTRY_ERROR_CODES.has(code)) return true;

  const evidence = registryErrorText(error);
  return /(?:function|função).{0,100}(?:not found|não encontrada|not registered|não registrada|not deployed|não implantada)|not found in (?:the )?sdk/i.test(evidence);
}

async function invokeCompatibilityRoute(functionName, payload) {
  try {
    return unwrapBase44FunctionResponse(await base44.functions.invoke(
      `${COMPATIBILITY_HOST_FUNCTION}?__nextos_function=${encodeURIComponent(functionName)}`,
      payload,
    ));
  } catch (error) {
    const normalized = normalizeBase44FunctionError(error);
    if (Number(normalized.status) >= 500) {
      throw new Base44FunctionError("Não foi possível concluir a solicitação.", {
        status: normalized.status,
        code: normalized.code,
      });
    }
    throw normalized;
  }
}

export async function invokeNextOSBackendFunction(functionName, payload = {}) {
  try {
    return unwrapBase44FunctionResponse(await base44.functions.invoke(functionName, payload));
  } catch (error) {
    if (!COMPATIBLE_FUNCTIONS.has(functionName) || !isMissingFunctionRegistration(error)) {
      throw error;
    }
  }

  return invokeCompatibilityRoute(functionName, payload);
}
