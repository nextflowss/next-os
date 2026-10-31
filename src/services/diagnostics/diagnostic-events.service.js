import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

const QUEUE_KEY = "nextos:diagnostic-events:pending:v1";
const MAX_QUEUE = 35;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const deDupe = new Map();
let flushing = false;
let activeTenantId = "";

export function setDiagnosticTenantScope(tenantId = "") {
  const nextTenant = String(tenantId || "").trim();
  if (nextTenant === activeTenantId) return;
  activeTenantId = nextTenant;
  // Um evento offline nunca pode ser enviado usando a identidade de outro tenant.
  if (activeTenantId) {
    writePending(readPending().filter((row) => row.tenantId === activeTenantId));
    void flushDiagnosticEvents();
  }
}

function safeCode(value, fallback = "UNKNOWN_ERROR") {
  return String(value || fallback).slice(0, 90).replace(/[^a-zA-Z0-9_.:-]/g, "_") || fallback;
}

function safeMessage(value) {
  let result = String(value || "Falha sem descrição técnica.").slice(0, 350).replace(/[\r\n]/g, " ");
  if (/token|authorization|password|senha|secret|private.key|bearer|cookie|api.key/i.test(result)) {
    return "Detalhes técnicos sensíveis ocultados.";
  }
  result = result.replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[email]")
    .replace(/\b[A-Za-z0-9_-]{38,}\b/g, "[identificador]");
  return result.slice(0, 350);
}

const CONTEXT_KEYS = new Set([
  "attempt", "fileSizeBytes", "fileCount", "mimeCategory", "online",
  "visibility", "phase", "httpMethod", "uploadMode", "retryable",
  "browser", "isMobile", "networkCategory", "fileSizeBucket", "elapsedMs",
]);

function safeContext(context) {
  if (!context || typeof context !== "object") return {};
  return Object.fromEntries(Object.entries(context).filter(([key, value]) =>
    CONTEXT_KEYS.has(key) && (typeof value === "boolean" || typeof value === "number"
      || (typeof value === "string" && value.length < 70 && /^[a-zA-Z0-9_.:-]+$/.test(value)))));
}

function sanitize(event = {}) {
  return {
    modulo: safeCode(event.modulo, "sistema"),
    operacao: safeCode(event.operacao, "desconhecida"),
    codigo: safeCode(event.codigo),
    mensagem: safeMessage(event.mensagem),
    origem: safeCode(event.origem, "interface"),
    etapa: safeCode(event.etapa, "-"),
    severidade: ["erro", "critico", "aviso", "info"].includes(event.severidade) ? event.severidade : "erro",
    rota: typeof window === "undefined" ? "" : String(window.location?.pathname || "").slice(0, 130).replace(/[^a-zA-Z0-9/_-]/g, ""),
    http_status: Number(event.http_status || 0),
    google_status: Number(event.google_status || 0),
    google_motivo: safeCode(event.google_motivo, "-"),
    referencia_tipo: safeCode(event.referencia_tipo, "-"),
    referencia_id: safeCode(event.referencia_id, "-"),
    correlation_id: safeCode(event.correlation_id || globalThis.crypto?.randomUUID?.() || String(Date.now())),
    contexto: safeContext(event.contexto),
  };
}

function readPending() {
  try {
    const items = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
    return Array.isArray(items) ? items.filter((row) =>
      row && Date.now() - Number(row.createdAt || 0) < MAX_AGE_MS && row.attempts < MAX_ATTEMPTS).slice(-MAX_QUEUE) : [];
  } catch {
    return [];
  }
}

function writePending(rows) {
  try {
    if (!rows.length) localStorage.removeItem(QUEUE_KEY);
    else localStorage.setItem(QUEUE_KEY, JSON.stringify(rows.slice(-MAX_QUEUE)));
  } catch {
    // Navegador sem armazenamento: nao interferir na operacao original.
  }
}

function diagnosticDeliveryPaused() {
  return navigator.onLine === false || document.visibilityState === "hidden";
}

export async function flushDiagnosticEvents() {
  if (flushing || !activeTenantId || typeof window === "undefined"
    || navigator.onLine === false || document.visibilityState === "hidden") return;
  flushing = true;
  try {
    for (const row of readPending()) {
      if (row.tenantId !== activeTenantId || diagnosticDeliveryPaused()) break;
      try {
        const result = await invokeNextOSBackendFunction("manageDiagnosticEvents", {
          operation: "report", event: row.event,
        });
        if (result?.data?.error || result?.error) throw new Error("DIAGNOSTIC_DELIVERY_FAILED");
        writePending(readPending().filter((item) => item.key !== row.key));
      } catch (error) {
        const status = Number(error?.response?.status || error?.status || 0);
        if ([400, 403, 413].includes(status)) {
          // Descartar registro invalido ou sem autorizacao, sem repetir infinitamente.
          writePending(readPending().filter((item) => item.key !== row.key));
        } else {
          writePending(readPending().map((item) => item.key === row.key
            ? { ...item, attempts: item.attempts + 1 } : item));
        }
        break;
      }
    }
  } finally {
    flushing = false;
  }
}

export function reportDiagnosticEvent(input = {}) {
  try {
    if (typeof window === "undefined" || !activeTenantId || !window.location.pathname.startsWith("/os")) return "";
    const event = sanitize(input);
    const key = [event.modulo, event.operacao, event.codigo, event.etapa, event.referencia_id].join("|");
    const last = deDupe.get(key);
    if (last && Date.now() - last.at < 1500) return last.correlationId;
    deDupe.set(key, { at: Date.now(), correlationId: event.correlation_id });
    // Limitar memoria de throttling, inclusive em sessoes longas.
    if (deDupe.size > 200) deDupe.clear();
    const pending = readPending();
    pending.push({ key: event.correlation_id, tenantId: activeTenantId, createdAt: Date.now(), attempts: 0, event });
    writePending(pending);
    void flushDiagnosticEvents();
    return event.correlation_id;
  } catch {
    return "";
  }
}

export function captureOperationalError(error, info = {}) {
  const raw = error?.response?.data || error?.data || {};
  const status = Number(error?.response?.status ?? error?.status ?? 0);
  return reportDiagnosticEvent({
    ...info,
    codigo: info.codigo || raw.code || error?.code || (status === 0 ? "NETWORK_ERROR" : "REQUEST_FAILED"),
    mensagem: info.mensagem || raw.error || error?.message || "Falha em operação do Next OS.",
    http_status: info.http_status ?? status,
    contexto: {
      online: typeof navigator === "undefined" ? true : navigator.onLine !== false,
      visibility: typeof document === "undefined" ? "unknown" : document.visibilityState,
      ...safeContext(info.contexto),
    },
  });
}

export function installDiagnosticCapture() {
  if (typeof window === "undefined") return () => {};
  const onError = (event) => {
    if (!window.location.pathname.startsWith("/os")) return;
    captureOperationalError(event.error || new Error(event.message || "Erro de interface"), {
      modulo: "interface", operacao: "runtime_error", origem: "navegador",
      codigo: "UNCAUGHT_RUNTIME_ERROR", etapa: "renderizacao",
    });
  };
  const onReject = (event) => {
    if (!window.location.pathname.startsWith("/os")) return;
    captureOperationalError(event.reason, {
      modulo: "interface", operacao: "unhandled_promise", origem: "navegador",
      codigo: "UNHANDLED_PROMISE_REJECTION", etapa: "promessa",
    });
  };
  const onResume = () => {
    if (document.visibilityState === "visible" && navigator.onLine !== false) {
      void flushDiagnosticEvents();
    }
  };
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onReject);
  window.addEventListener("online", onResume);
  document.addEventListener("visibilitychange", onResume);
  onResume();
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onReject);
    window.removeEventListener("online", onResume);
    document.removeEventListener("visibilitychange", onResume);
  };
}
