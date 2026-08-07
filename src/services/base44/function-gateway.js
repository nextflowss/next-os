import { base44 } from "@/api/base44Client";
import {
  Base44FunctionError,
  unwrapBase44FunctionResponse,
} from "@/services/ai/aiResponse";

const COMPATIBILITY_HOST_FUNCTION = "createClientDriveFolder";
const COMPATIBLE_FUNCTIONS = new Set(["manageNextOSAccess", "nextosAuthorizedData"]);
let compatibilityQueue = Promise.resolve();
let currentAccessInFlight = null;

async function readBridgePayload(response) {
  const raw = await response.text().catch(() => "");
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function bridgeError(response, payload) {
  const status = Number(response?.status);
  const serverFailure = status >= 500;
  const message = !serverFailure && typeof payload?.error === "string"
    ? payload.error
    : !serverFailure && typeof payload?.message === "string"
      ? payload.message
      : "Não foi possível concluir a solicitação.";
  const code = typeof payload?.code === "string" ? payload.code : "BASE44_FUNCTION_ERROR";
  return new Base44FunctionError(message, { status, code });
}

async function invokeCompatibilityRoute(functionName, payload) {
  let response;
  try {
    response = await base44.functions.fetch(
      `${COMPATIBILITY_HOST_FUNCTION}?__nextos_function=${encodeURIComponent(functionName)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...payload, __nextos_function: functionName }),
      },
    );
  } catch {
    throw new Base44FunctionError("Não foi possível concluir a solicitação.");
  }

  const data = await readBridgePayload(response);
  if (!response.ok) throw bridgeError(response, data);
  return unwrapBase44FunctionResponse(data);
}

function enqueueCompatibilityRoute(functionName, payload) {
  const request = compatibilityQueue.then(() => invokeCompatibilityRoute(functionName, payload));
  compatibilityQueue = request.then(() => undefined, () => undefined);
  return request;
}

async function invokeNextOSBackendFunctionNow(functionName, payload) {
  if (COMPATIBLE_FUNCTIONS.has(functionName)) {
    return enqueueCompatibilityRoute(functionName, payload);
  }
  return unwrapBase44FunctionResponse(await base44.functions.invoke(functionName, payload));
}

export function invokeNextOSBackendFunction(functionName, payload = {}) {
  const resolvesCurrentAccess = functionName === "manageNextOSAccess"
    && payload?.operation === "resolve_current_access";
  if (!resolvesCurrentAccess) return invokeNextOSBackendFunctionNow(functionName, payload);

  if (!currentAccessInFlight) {
    const request = invokeNextOSBackendFunctionNow(functionName, payload);
    currentAccessInFlight = request;
    const clear = () => {
      if (currentAccessInFlight === request) currentAccessInFlight = null;
    };
    request.then(clear, clear);
  }
  return currentAccessInFlight;
}
