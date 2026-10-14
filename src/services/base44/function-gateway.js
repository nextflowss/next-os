import { base44 } from "@/api/base44Client";
import { captureOperationalError } from "@/services/diagnostics/diagnostic-events.service";
import { captureOperationalError } from "@/services/diagnostics/diagnostic-events.service";
import {
  Base44FunctionError,
  normalizeBase44FunctionError,
  unwrapBase44FunctionResponse,
} from "@/services/ai/aiResponse";

const COMPATIBILITY_HOST_FUNCTION = "createClientDriveFolder";
const COMPATIBLE_FUNCTIONS = new Set([
  "manageNextOSAccess",
  "nextosAuthorizedData",
  "manageContractDocument",
  "nextosAI",
  "syncInstagramPortfolio",
]);
let compatibilityQueue = Promise.resolve();
let currentAccessInFlight = null;

const RETRYABLE_READ_OPERATIONS = new Map([
  ["manageNextOSAccess", new Set(["resolve_current_access", "list_access_profiles", "list_responsible_directory"])],
  ["nextosAuthorizedData", new Set(["list_resources", "list_related_records", "get_record", "get_proposal_company_identity"])],
  ["manageContractDocument", new Set(["preview"])],
]);

function isRetryableRead(functionName, payload) {
  return RETRYABLE_READ_OPERATIONS.get(functionName)?.has(String(payload?.operation || "")) === true;
}

function retryableStatus(error) {
  return Number(error?.response?.status ?? error?.status ?? error?.data?.status ?? 0);
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForForegroundAndNetwork(timeoutMs = 15_000) {
  if (typeof window === "undefined" || typeof document === "undefined") return Promise.resolve();
  if (document.visibilityState === "visible" && navigator.onLine !== false) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      if (document.visibilityState !== "visible" || navigator.onLine === false) return;
      settled = true;
      window.removeEventListener("online", done);
      document.removeEventListener("visibilitychange", done);
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener("online", done);
      document.removeEventListener("visibilitychange", done);
      resolve();
    }, timeoutMs);
    window.addEventListener("online", done);
    document.addEventListener("visibilitychange", done);
  });
}

async function refreshBase44Session() {
  try {
    await base44.auth.me();
  } catch {
    // A tentativa seguinte preserva o erro real caso a sessão tenha expirado.
  }
}

async function readBridgePayload(response) {
  const raw = await response.text().catch(() => "");
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const SAFE_SERVER_ERROR_CODES = new Set([
  "OPENAI_NOT_CONFIGURED",
  "OPENAI_INSUFFICIENT_QUOTA",
  "OPENAI_RATE_LIMIT_EXCEEDED",
  "OPENAI_ROTEIRO_MODEL_UNAVAILABLE",
  "OPENAI_TIMEOUT",
  "OPENAI_REQUEST_REJECTED",
  "OPENAI_REQUEST_FAILED",
  "OPENAI_INVALID_RESPONSE",
]);

function bridgeError(response, payload) {
  const status = Number(response?.status);
  const serverFailure = status >= 500;
  const code = typeof payload?.code === "string" ? payload.code : "BASE44_FUNCTION_ERROR";
  const safeServerMessage = serverFailure && SAFE_SERVER_ERROR_CODES.has(code) && typeof payload?.error === "string";
  const message = (!serverFailure || safeServerMessage) && typeof payload?.error === "string"
    ? payload.error
    : (!serverFailure || safeServerMessage) && typeof payload?.message === "string"
      ? payload.message
      : "Não foi possível concluir a solicitação.";
  return new Base44FunctionError(message, {
    status,
    code,
    details: serverFailure ? undefined : payload?.details,
  });
}

const MISSING_FUNCTION_CODES = new Set([
  "FUNCTION_NOT_FOUND",
  "FUNCTION_NOT_DEPLOYED",
  "FUNCTION_NOT_REGISTERED",
  "BASE44_FUNCTION_NOT_FOUND",
]);

function missingFunctionEvidence(error) {
  const payload = error?.response?.data ?? error?.data;
  const code = String(payload?.code ?? error?.code ?? "").toUpperCase();
  const evidence = [
    error?.message,
    payload?.error,
    payload?.message,
  ].filter(Boolean).join(" ");
  return { code, evidence };
}

function isMissingRegisteredFunction(error, functionName) {
  const status = Number(error?.response?.status ?? error?.status ?? error?.data?.status);
  if (status !== 404) return false;

  const { code, evidence } = missingFunctionEvidence(error);
  if (MISSING_FUNCTION_CODES.has(code)) return true;

  const namesFunction = evidence.toLowerCase().includes(functionName.toLowerCase());
  const describesRegistryFailure = /\b(?:backend\s+)?function\b[\s\S]{0,180}\b(?:not\s+found|not\s+deployed|not\s+registered)\b/i
    .test(evidence);
  return namesFunction && describesRegistryFailure;
}

async function invokeCompatibilityRoute(functionName, payload) {
  let response;
  try {
    response = await base44.functions.fetch(
      COMPATIBILITY_HOST_FUNCTION,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...payload, __nextos_function: functionName }),
      },
    );
  } catch {
    throw new Base44FunctionError(
      "A Function solicitada está temporariamente indisponível.",
      { code: "FUNCTION_UNAVAILABLE" },
    );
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
  const retryableRead = isRetryableRead(functionName, payload);
  const maxAttempts = retryableRead ? 3 : 1;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return unwrapBase44FunctionResponse(await base44.functions.invoke(functionName, payload));
    } catch (error) {
      if (COMPATIBLE_FUNCTIONS.has(functionName) && isMissingRegisteredFunction(error, functionName)) {
        return retryableRead
          ? invokeCompatibilityRoute(functionName, payload)
          : enqueueCompatibilityRoute(functionName, payload);
      }
      const status = retryableStatus(error);
      const authLike = status === 401 || (status === 403 && payload?.operation === "resolve_current_access");
      const transient = status === 0 || status === 408 || status === 429 || status >= 500;
      const canRetry = retryableRead && attempt < maxAttempts - 1 && (authLike || transient);
      if (!canRetry) {
        const failure = normalizeBase44FunctionError(error);
        if (functionName !== "manageDiagnosticEvents") {
          captureOperationalError(failure, {
            modulo: functionName === "nextosAuthorizedData" ? String(payload?.resource || "dados") : "backend",
            operacao: `${functionName}_${String(payload?.operation || "invoke")}`,
            etapa: "backend_function", origem: "interface",
            referencia_tipo: String(payload?.resource || "-"),
            referencia_id: String(payload?.id || payload?.taskId || payload?.pieceId || "-"),
            contexto: { retryable: retryableRead },
          });
        }
        throw failure;
      }
      await waitForForegroundAndNetwork();
      if (authLike) await refreshBase44Session();
      await wait(Math.min(350 * (2 ** attempt) + Math.random() * 450, 1_800));
    }
  }
  throw new Base44FunctionError("Não foi possível concluir a solicitação.");
}

export function invokeNextOSCompatibilityFunction(functionName, payload = {}) {
  if (!COMPATIBLE_FUNCTIONS.has(functionName)) {
    return Promise.reject(new Base44FunctionError(
      "Rota de compatibilidade não permitida.",
      { status: 400, code: "INVALID_COMPATIBILITY_ROUTE" },
    ));
  }
  return enqueueCompatibilityRoute(functionName, payload);
}

export function invokeNextOSBackendFunction(functionName, payload = {}) {
  const resolvesCurrentAccess = functionName === "manageNextOSAccess"
    && payload?.operation === "resolve_current_access";
  const invokeWithRetryBudget = () => invokeNextOSBackendFunctionNow(functionName, payload).catch((error) => {
    const failure = normalizeBase44FunctionError(error);
    // Uma única camada controla retentativas: não multiplicar 3 x 3 chamadas.
    if (isRetryableRead(functionName, payload)) failure.retryHandled = true;
    // Registrar erros efetivamente nao resolvidos pelas retentativas do gateway.
    // Nao registrar report diagnostico para evitar logs em recursao.
    if (functionName !== "manageDiagnosticEvents") {
      captureOperationalError(failure, {
        modulo: "backend",
        operacao: functionName,
        etapa: String(payload?.operation || "invoke").slice(0, 75),
        origem: "gateway",
        contexto: {
          source: functionName,
          retryable: Number(failure?.status || 0) === 0 || Number(failure?.status || 0) >= 500,
        },
      });
    }
    throw failure;
  });
  if (!resolvesCurrentAccess) return invokeWithRetryBudget();

  if (!currentAccessInFlight) {
    const request = invokeWithRetryBudget();
    currentAccessInFlight = request;
    const clear = () => {
      if (currentAccessInFlight === request) currentAccessInFlight = null;
    };
    request.then(clear, clear);
  }
  return currentAccessInFlight;
}