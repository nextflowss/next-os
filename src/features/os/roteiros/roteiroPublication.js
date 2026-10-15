import { base44 } from "@/api/base44Client";

const prefix = "nextos:roteiro-publicacao:";
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const HTTP_TRANSIENT = new Set([408, 425, 429, 500, 502, 503, 504]);
const MAX_UPLOAD_ATTEMPTS = 3;
const MAX_QUEUE_ATTEMPTS = 3;

function data(response) {
  const value = response?.data ?? response;
  if (value?.error || value?.ok === false) {
    throw Object.assign(new Error(value.error || "A operação não foi confirmada."), { code: value.code });
  }
  return value;
}
function statusCode(error) {
  return Number(error?.response?.status || error?.status || error?.statusCode || 0);
}
function isTransient(error) {
  const status = statusCode(error);
  if (status) return HTTP_TRANSIENT.has(status);
  const code = String(error?.code || "").toUpperCase();
  return ["NETWORK_ERROR", "ERR_NETWORK", "ECONNRESET", "ETIMEDOUT", "ECONNABORTED"].includes(code);
}
function operationError(error, phase) {
  const status = statusCode(error);
  const detail = status ? `HTTP ${status}` : String(error?.code || "falha de comunicação");
  const failure = new Error(`Não foi possível ${phase} (${detail}). O processo ainda não foi confirmado.`);
  failure.cause = error;
  failure.code = status || error?.code || "OPERATION_FAILED";
  failure.phase = phase;
  return failure;
}
async function repeatOnTransient(action, phase, maxAttempts = 3, onStage = () => {}) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await action();
    } catch (error) {
      if (!isTransient(error) || attempt === maxAttempts) throw operationError(error, phase);
      const delay = Math.min(4000, 700 * 2 ** (attempt - 1));
      onStage(`Falha temporária em ${phase}. Tentando novamente (${attempt}/${maxAttempts - 1})...`);
      await pause(delay);
    }
  }
  throw new Error(`Não foi possível ${phase}.`);
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function readFileCache(jobKey) {
  try {
    const value = JSON.parse(sessionStorage.getItem(prefix + "cache:" + jobKey) || "null");
    return value && value.key === jobKey && Date.now() - Number(value.savedAt || 0) < 24 * 3600 * 1000
      ? value : { key: jobKey, savedAt: Date.now(), files: {} };
  } catch {
    return { key: jobKey, savedAt: Date.now(), files: {} };
  }
}
function saveFileCache(cache) {
  try { sessionStorage.setItem(prefix + "cache:" + cache.key, JSON.stringify(cache)); } catch { /* quota or private browsing */ }
}
export function lastRoteiroPublicationJob(conversaId) {
  try { return localStorage.getItem(prefix + conversaId) || ""; } catch { return ""; }
}
function rememberJob(conversaId, jobId) {
  try { localStorage.setItem(prefix + conversaId, jobId); } catch { /* storage unavailable */ }
}
export async function readRoteiroPublication(jobId) {
  if (!jobId) return null;
  return data(await base44.functions.invoke("queueRoteiroPublication", { action: "status", jobId }));
}

export async function queueRoteiroPublication({
  conversaId, clienteId, cicloId, geracaoId, videos, marker, clientName, buildPdf,
  onStage = () => {},
}) {
  const jobKey = await sha256(JSON.stringify({ conversaId, geracaoId, videos }));
  const cache = readFileCache(jobKey);
  const files = {};

  // Uploads são intencionalmente sequenciais: duas chamadas simultâneas para o
  // Base44 provocavam sobrecarga e deixavam a fila sem registro em caso de 503.
  for (const fileRole of ["cliente", "producao"]) {
    const label = fileRole === "cliente" ? "PDF Cliente" : "PDF Produção";
    if (cache.files[fileRole]) {
      files[fileRole] = cache.files[fileRole];
      continue;
    }
    onStage(`Preparando ${label}...`);
    const document = await buildPdf(fileRole);
    if (!(document?.blob instanceof Blob) || !document.blob.size) {
      throw new Error(`O ${label} não foi gerado corretamente.`);
    }
    onStage(`Armazenando ${label} com segurança...`);
    const file = new File([document.blob], document.fileName, { type: "application/pdf" });
    const result = await repeatOnTransient(
      () => base44.integrations.Core.UploadPrivateFile({ file }),
      `armazenar ${label}`,
      MAX_UPLOAD_ATTEMPTS,
      onStage,
    );
    const uri = String(result?.file_uri || result?.data?.file_uri || "").trim();
    if (!uri) throw new Error(`O Base44 não confirmou o armazenamento do ${label}.`);
    files[fileRole] = uri;
    cache.files[fileRole] = uri;
    saveFileCache(cache);
  }

  onStage("Registrando publicação no servidor...");
  const response = await repeatOnTransient(
    async () => data(await base44.functions.invoke("queueRoteiroPublication", {
      action: "enqueue", conversaId, clienteId, cicloId, geracaoId, videos, marker, clientName,
      jobKey, clientSource: files.cliente, productionSource: files.producao,
    })),
    "registrar a publicação no servidor",
    MAX_QUEUE_ATTEMPTS,
    onStage,
  );
  if (!response.queued || !response.jobId) {
    throw new Error("O servidor não confirmou o registro da publicação.");
  }
  rememberJob(conversaId, response.jobId);
  try { sessionStorage.removeItem(prefix + "cache:" + jobKey); } catch { /* ignored */ }
  return response;
}
