// Registro em memoria por aba: o envio pertence ao fluxo iniciado, nao ao modal.
// Persistimos somente metadados de progresso para identificar operacoes interrompidas
// apos recarregar. Arquivos, tokens e URLs de sessao do Google nunca sao persistidos.
const STORAGE_KEY = "nextos-upload-status-v1";
const ACTIVE_PHASES = new Set(["preparing", "uploading", "processing", "recovering"]);
const listeners = new Set();
const jobs = new Map();
let snapshot = [];

function restoreInterrupted() {
  try {
    if (typeof window === "undefined") return;
    const stored = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(stored)) return;
    for (const item of stored.slice(0, 20)) {
      if (!item || typeof item.key !== "string" || typeof item.scope !== "string") continue;
      jobs.set(item.key, {
        key: item.key, scope: item.scope, label: String(item.label || "Arquivo"),
        pecaId: String(item.pecaId || ""), tarefaId: String(item.tarefaId || ""),
        fileName: String(item.fileName || ""), percent: Number(item.percent || 0),
        phase: "interrupted", startedAt: Number(item.startedAt || Date.now()),
      });
    }
  } catch {
    // Storage bloqueado nao interfere na transferencia em memoria.
  }
}

function publish() {
  snapshot = [...jobs.values()].sort((a, b) => b.startedAt - a.startedAt);
  try {
    if (typeof window !== "undefined") {
      const pending = snapshot.filter((item) => ACTIVE_PHASES.has(item.phase)).map(
        ({ key, scope, label, pecaId, tarefaId, fileName, percent, startedAt }) =>
          ({ key, scope, label, pecaId, tarefaId, fileName, percent, startedAt }),
      );
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(pending.slice(0, 20)));
    }
  } catch {
    // Nao armazenar bytes do video; a recuperacao completa depende do navegador.
  }
  for (const listener of listeners) listener();
}

restoreInterrupted();
snapshot = [...jobs.values()];

export function makeUploadScope(userId, empresaId) {
  return userId && empresaId ? `${String(userId)}:${String(empresaId)}` : "";
}

export function makeUploadKey({ scope, clienteId, cicloId, projetoId, pecaId, tarefaId, target }) {
  const context = cicloId ? `ciclo:${cicloId}` : `projeto:${projetoId || ""}`;
  const record = pecaId ? `peca:${pecaId}` : `tarefa:${tarefaId || ""}`;
  return [scope, clienteId, context, record, target].map((part) => String(part || "")).join(":");
}

export function subscribeUploadRegistry(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getUploadSnapshot() {
  return snapshot;
}

export function isActiveUpload(job) {
  return ACTIVE_PHASES.has(job?.phase);
}

export function getTrackedUpload(key) {
  return jobs.get(key) || null;
}

export function beginTrackedUpload({ key, scope, label, fileName, pecaId, tarefaId }) {
  if (!key || !scope || isActiveUpload(jobs.get(key))) return false;
  jobs.set(key, {
    key, scope, label: label || fileName || "Arquivo", fileName: fileName || "",
    pecaId: pecaId || "", tarefaId: tarefaId || "",
    percent: 0, phase: "preparing", startedAt: Date.now(),
  });
  publish();
  return true;
}

export function progressTrackedUpload(key, next) {
  const current = jobs.get(key);
  if (!current || !isActiveUpload(current)) return;
  jobs.set(key, {
    ...current, phase: next?.phase || "uploading",
    percent: Math.max(0, Math.min(100, Number(next?.percent || 0))),
  });
  publish();
}

export function finishTrackedUpload(key, result, warning = "") {
  const current = jobs.get(key);
  if (!current) return;
  jobs.set(key, {
    ...current, phase: warning ? "warning" : "done", percent: 100,
    url: result?.webViewLink || "", warning,
  });
  publish();
}

export function failTrackedUpload(key, message) {
  const current = jobs.get(key);
  if (!current) return;
  jobs.set(key, { ...current, phase: "error", error: String(message || "Falha no envio") });
  publish();
}

export function dismissTrackedUpload(key) {
  if (isActiveUpload(jobs.get(key))) return;
  jobs.delete(key);
  publish();
}
