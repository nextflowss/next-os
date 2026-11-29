import { base44 } from "@/api/base44Client";
import { captureOperationalError } from "@/services/diagnostics/diagnostic-events.service";
import { recordPerformanceMetric } from "@/services/diagnostics/performance-metrics.service";
import { getSelectedNextOSEmpresaId } from "@/security/access-session";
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
  "initializeCycleTasks",
]);
let compatibilityQueue = Promise.resolve();
const currentAccessInFlight = new Map();
// Leituras de telas diferentes compartilham o mesmo limite. Uma Function pode
// disparar outras consultas no backend; writes não entram nesta fila.
// Uma unica leitura autorizada ativa por sessao evita que dois lotes
// independentes multipliquem a concorrencia de entidades no backend.
const MAX_CONCURRENT_BACKEND_READS = 1;
let activeBackendReads = 0;
const waitingBackendReads = [];

async function withBackendReadSlot(operation) {
  if (activeBackendReads >= MAX_CONCURRENT_BACKEND_READS) {
    // O slot liberado é transferido diretamente ao primeiro da fila.
    // Não decrementar antes da transferência: um novo leitor poderia
    // ultrapassar o limite enquanto a Promise do próximo é retomada.
    await new Promise((resolve) => waitingBackendReads.push(resolve));
  } else {
    activeBackendReads++;
  }
  try {
    return await operation();
  } finally {
    const next = waitingBackendReads.shift();
    if (next) next();
    else activeBackendReads--;
  }
}

const RETRYABLE_READ_OPERATIONS = new Map([
  ["manageNextOSAccess", new Set(["resolve_current_access", "list_access_profiles", "list_responsible_directory", "list_my_saas_requests"])],
  ["nextosAuthorizedData", new Set(["list_resources", "list_related_records", "get_record", "get_proposal_company_identity", "get_company_branding", "list_financial_settlements"])],
  ["manageContractDocument", new Set(["preview"])],
  // Configuracoes monta varios paineis independentes. Colocar apenas as leituras
  // idempotentes no mesmo semaforo evita rajadas 429 sem serializar writes.
  ["nextosAI", new Set(["health", "usage_summary"])],
  ["manageGoogleWorkspace", new Set(["status", "list_options"])],
  ["manageSocialPublishing", new Set(["status", "list_channels"])],
  ["manageWhatsAppConnection", new Set(["status"])],
  ["manageRecordingMaterials", new Set(["list"])],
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

function statusBasedRetryDelay(status, attempt) {
  // 429 pede alívio da pressão no servidor: não repetir dezenas de requisições
  // quase instantaneamente após uma mudança de tela no Safari.
  if (status === 429) return Math.min(1_500 * (2 ** attempt) + Math.random() * 500, 4_000);
  return Math.min(500 * (2 ** attempt) + Math.random() * 450, 2_000);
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

async function invokeNextOSBackendFunctionNow(functionName, payload, perfStats = null) {
  const retryableRead = isRetryableRead(functionName, payload);
  const maxAttempts = retryableRead ? 3 : 1;
  const partialRead = functionName === "nextosAuthorizedData" && payload?.operation === "list_resources" && payload?.allow_partial === true;
  let compatibility = false;
  let requestPayload = payload;
  const confirmed = {};
  const resourceErrors = {};
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (perfStats) perfStats.attempts++;
    try {
      let result;
      try {
        result = compatibility
          ? await invokeCompatibilityRoute(functionName, requestPayload)
          : unwrapBase44FunctionResponse(await base44.functions.invoke(functionName, requestPayload));
      } catch (error) {
        if (compatibility || !COMPATIBLE_FUNCTIONS.has(functionName) || !isMissingRegisteredFunction(error, functionName)) throw error;
        compatibility = true;
        result = retryableRead
          ? await invokeCompatibilityRoute(functionName, requestPayload)
          : await enqueueCompatibilityRoute(functionName, requestPayload);
      }
      if (!partialRead) return result;
      Object.assign(confirmed, result?.resources || {});
      for (const resource of requestPayload.resources || []) delete resourceErrors[resource];
      Object.assign(resourceErrors, result?.errors || {});
      // Uma resposta parcialmente limitada conta como uma ocorrência 429,
      // mesmo quando inclui vários recursos com o mesmo erro.
      if (perfStats && Object.values(result?.errors || {}).some((item) => retryableStatus(item) === 429)) {
        perfStats.rateLimits++;
      }
      const retryResources = Object.keys(resourceErrors).filter((resource) => {
        const status = retryableStatus(resourceErrors[resource]);
        return status === 0 || status === 408 || status === 429 || status >= 500;
      });
      if (retryResources.length && attempt < maxAttempts - 1) {
        requestPayload = { ...payload, resources: retryResources };
        await waitForForegroundAndNetwork();
        await wait(statusBasedRetryDelay(retryResources.some((resource) => retryableStatus(resourceErrors[resource]) === 429) ? 429 : 503, attempt));
        continue;
      }
      return { resources: confirmed, errors: Object.fromEntries(Object.entries(resourceErrors).map(([resource, error]) => [resource, { ...error, retryHandled: true }])) };
    } catch (error) {
      const status = retryableStatus(error);
      if (perfStats && status === 429) perfStats.rateLimits++;
      const authLike = status === 401 || (status === 403 && payload?.operation === "resolve_current_access");
      const transient = status === 0 || status === 408 || status === 429 || status >= 500;
      const canRetry = retryableRead && attempt < maxAttempts - 1 && (authLike || transient);
      if (!canRetry) {
        const failure = normalizeBase44FunctionError(error);
        // Um erro de transporte na retentativa não invalida os recursos já
        // confirmados pelo mesmo lote. Nunca reutilizar resultados após 401/403.
        if (partialRead && transient && !authLike && Object.keys(confirmed).length > 0) {
          for (const resource of requestPayload.resources || []) {
            if (Object.prototype.hasOwnProperty.call(confirmed, resource)) continue;
            resourceErrors[resource] = {
              status: failure.status ?? status,
              code: failure.code,
              message: failure.message,
            };
          }
          return {
            resources: confirmed,
            errors: Object.fromEntries(Object.entries(resourceErrors).map(([resource, item]) => [
              resource, { ...item, retryHandled: true },
            ])),
          };
        }
        throw failure;
      }
      await waitForForegroundAndNetwork();
      if (authLike) await refreshBase44Session();
      await wait(statusBasedRetryDelay(status, attempt));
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
  const selectedEmpresaId = getSelectedNextOSEmpresaId();
  payload = selectedEmpresaId && !payload?.empresaId ? { ...payload, empresaId: selectedEmpresaId } : payload;
  const started = typeof performance !== "undefined" ? performance.now() : Date.now();
  const perfStats = { attempts: 0, rateLimits: 0 };
  const record = (failed = false, status = 0) => {
    if (functionName === "manageDiagnosticEvents") return;
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    recordPerformanceMetric({ kind: "gateway", operation: `${functionName}.${String(payload?.operation || "invoke")}`,
      elapsedMs: Math.max(0, now - started), failed, status,
      retries: Math.max(0, perfStats.attempts - 1), rateLimits: perfStats.rateLimits });
  };
  const resolvesCurrentAccess = functionName === "manageNextOSAccess"
    && payload?.operation === "resolve_current_access";
  const invokeWithRetryBudget = () => (isRetryableRead(functionName, payload)
    ? withBackendReadSlot(() => invokeNextOSBackendFunctionNow(functionName, payload, perfStats))
    : invokeNextOSBackendFunctionNow(functionName, payload, perfStats)).then((result) => {
    record(Object.keys(result?.errors || {}).length > 0,
      Object.values(result?.errors || {}).some((e) => retryableStatus(e) === 429) ? 429 : 200);
    return result;
  }).catch((error) => {
    const failure = normalizeBase44FunctionError(error);
    record(true, retryableStatus(failure));
    // Uma única camada controla retentativas: não multiplicar 3 x 3 chamadas.
    if (isRetryableRead(functionName, payload)) failure.retryHandled = true;
    // Registrar erros efetivamente nao resolvidos pelas retentativas do gateway.
    // Nao registrar report diagnostico para evitar logs em recursao.
    if (functionName !== "manageDiagnosticEvents") {
      const status = retryableStatus(failure);
      const shouldCaptureDiagnostic = status === 0 || status === 429 || status >= 500;
      if (shouldCaptureDiagnostic) {
        captureOperationalError(failure, {
          modulo: "backend",
          operacao: functionName,
          etapa: String(payload?.operation || "invoke").slice(0, 75),
          origem: "gateway",
          contexto: {
            source: functionName,
            retryable: status === 0 || status === 429 || status >= 500,
          },
        });
      }
    }
    throw failure;
  });
  if (!resolvesCurrentAccess) return invokeWithRetryBudget();

  const accessKey = String(payload?.empresaId || "");
  if (!currentAccessInFlight.has(accessKey)) {
    const request = invokeWithRetryBudget();
    currentAccessInFlight.set(accessKey, request);
    const clear = () => {
      if (currentAccessInFlight.get(accessKey) === request) currentAccessInFlight.delete(accessKey);
    };
    request.then(clear, clear);
  }
  return currentAccessInFlight.get(accessKey);
}