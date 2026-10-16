import { queryClientInstance } from "@/lib/query-client";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";

// Snapshot curto e restrito a sessao do navegador: sobrevive ao reload do
// Safari sem persistir em localStorage. Nenhum dado e exibido antes da
// autorizacao do servidor confirmar o MESMO usuario, empresa e permissoes.
const SNAPSHOT_KEY = "nextos:operational-session:v1";
const SNAPSHOT_TTL = 15 * 60_000;
const SNAPSHOT_MAX_BYTES = 2_000_000;
const SNAPSHOT_ROOTS = new Set(["tarefas", "ciclos", "clientes", "projetos", "pecas", "agenda", "roteiro-geracoes"]);
let snapshotTimer = null;
let snapshotUnsubscribe = null;
let snapshotHydrating = false;
let activeSnapshotScope = "";
const dirtySnapshotNames = new Set();

function sessionStore() {
  try { return typeof window !== "undefined" ? window.sessionStorage : null; } catch { return null; }
}
function discardSnapshot() {
  try { sessionStore()?.removeItem(SNAPSHOT_KEY); } catch { /* sem armazenamento */ }
}
function persistableKey(key) {
  return Array.isArray(key) && key[0] === "next-os" && (
    (key.length === 2 && SNAPSHOT_ROOTS.has(key[1]))
    || (key.length === 3 && key[1] === "ciclos" && key[2] === "todos")
  );
}
function hydrateSnapshot(client, scope) {
  const storage = sessionStore();
  if (!storage || !scope) return;
  let parsed;
  try { parsed = JSON.parse(storage.getItem(SNAPSHOT_KEY) || "null"); } catch { discardSnapshot(); return; }
  if (!parsed) return;
  if (parsed.scope !== scope || Date.now() - Number(parsed.savedAt || 0) > SNAPSHOT_TTL) {
    discardSnapshot();
    return;
  }
  snapshotHydrating = true;
  try {
    for (const entry of Array.isArray(parsed.entries) ? parsed.entries : []) {
      if (!SNAPSHOT_ROOTS.has(entry?.name) || !Array.isArray(entry.rows)
        || entry.rows.some((row) => !row || typeof row !== "object" || !row.id)) continue;
      if (entry.variant && !(entry.name === "ciclos" && entry.variant === "todos")) continue;
      const key = entry.variant === "todos" ? nextOsKeys.ciclosAll() : [...nextOsKeys.all, entry.name];
      if (client.getQueryData(key) !== undefined) continue;
      const confirmedAt = Number(entry.updatedAt || 0);
      if (confirmedAt <= 0 || Date.now() - confirmedAt > SNAPSHOT_TTL || entry.invalidated) continue;
      client.setQueryData(key, entry.rows, { updatedAt: confirmedAt });
    }
  } finally {
    snapshotHydrating = false;
  }
}
function persistSnapshot(client) {
  if (!activeSnapshotScope || snapshotHydrating) return;
  const entries = [];
  for (const [key, rows] of client.getQueriesData({ queryKey: nextOsKeys.all })) {
    if (!persistableKey(key) || dirtySnapshotNames.has(key[1]) || !Array.isArray(rows)) continue;
    const state = client.getQueryState(key);
    if (!state || state.status !== "success" || !state.dataUpdatedAt) continue;
    entries.push({ name: key[1], ...(key.length === 3 ? { variant: key[2] } : {}),
      rows, updatedAt: state.dataUpdatedAt, invalidated: state.isInvalidated });
  }
  try {
    const savedAt = Date.now();
    const value = JSON.stringify({ scope: activeSnapshotScope, savedAt, entries });
    if (value.length <= SNAPSHOT_MAX_BYTES) {
      sessionStore()?.setItem(SNAPSHOT_KEY, value);
      return;
    }
    // Redundancia: se uma galeria ou historico ocupar o limite do Safari,
    // ainda guardar as colecoes operacionais INTEIRAS que couberem.
    // Nunca truncar registros individuais nem persistir outra empresa.
    const priority = ["tarefas", "ciclos", "clientes", "projetos", "agenda", "roteiro-geracoes", "pecas"];
    const ordered = [...entries].sort((a, b) => priority.indexOf(a.name) - priority.indexOf(b.name));
    const retained = [];
    for (const entry of ordered) {
      const candidate = JSON.stringify({ scope: activeSnapshotScope, savedAt, entries: [...retained, entry] });
      if (candidate.length <= SNAPSHOT_MAX_BYTES) retained.push(entry);
    }
    if (retained.length) sessionStore()?.setItem(SNAPSHOT_KEY, JSON.stringify({ scope: activeSnapshotScope, savedAt, entries: retained }));
    else discardSnapshot();
  } catch { /* quota do Safari: o cache em memoria permanece valido */ }
}
function observeSnapshot(client) {
  snapshotUnsubscribe?.();
  snapshotUnsubscribe = client.getQueryCache().subscribe((event) => {
    if (snapshotHydrating || !activeSnapshotScope || event?.type !== "updated") return;
    const query = event.query;
    if (!persistableKey(query?.queryKey)) return;
    // Uma alteracao manual pode ser otimista, mesmo se outra consulta
    // terminar antes da confirmacao. Nao deixar a escrita de outro recurso
    // copiar acidentalmente esse registro ainda nao confirmado.
    if (event.action?.type === "success" && event.action?.manual === true) {
      dirtySnapshotNames.add(query.queryKey[1]);
      return;
    }
    if (event.action?.type === "success") dirtySnapshotNames.delete(query.queryKey[1]);
    if (event.action?.type !== "invalidate" && event.action?.type !== "success") return;
    if (snapshotTimer) clearTimeout(snapshotTimer);
    snapshotTimer = setTimeout(() => { snapshotTimer = null; persistSnapshot(client); }, 350);
  });
}

const roots = {
  Cliente: "clientes", Contrato: "contratos", Catalogo: "catalogo",
  Trabalho: "trabalhos", Projeto: "projetos", CicloMensal: "ciclos",
  Tarefa: "tarefas", Agenda: "agenda", PecaConteudo: "pecas",
  Financeiro: "financeiro", ConversaIA: "conversas",
};
const related = {
  Tarefa: ["ciclos", "pecas", "agenda"],
  Agenda: ["tarefas", "ciclos"],
  PecaConteudo: ["tarefas", "ciclos"],
  CicloMensal: ["tarefas", "pecas", "conversas"],
  RoteiroGeracao: ["tarefas", "ciclos", "conversas", "roteiro-geracoes"],
};

// Only apply a server-confirmed record. Do not append to filtered lists:
// mutation hooks may already own an optimistic placeholder for that record.
export function mergeConfirmedRecord(previous, record, includeArchived = false) {
  if (!record?.id) return previous;
  if (Array.isArray(previous)) {
    if (record.deleted || (record.arquivado === true && !includeArchived)) {
      return previous.filter((item) => item?.id !== record.id);
    }
    return previous.map((item) => item?.id === record.id ? { ...item, ...record } : item);
  }
  if (previous && typeof previous === "object" && previous.id === record.id) {
    return { ...previous, ...record };
  }
  return previous;
}

export async function reconcileOperationalCache(resource, record, client = queryClientInstance) {
  const root = roots[resource];
  if (root) {
    const queryKey = [...nextOsKeys.all, root];
    // Ignore reads started before this commit instead of letting them restore
    // old status/owner data after the write response arrives.
    await client.cancelQueries({ queryKey });
    for (const [key, previous] of client.getQueriesData({ queryKey })) {
      client.setQueryData(key, mergeConfirmedRecord(previous, record, key.includes("todos")));
    }
    await client.invalidateQueries({ queryKey, refetchType: "none" });
  }
  if (resource === "ConversaIA") {
    await client.invalidateQueries({ queryKey: [...nextOsKeys.all, "conversa"], refetchType: "none" });
  }
  await Promise.all((related[resource] || []).map((name) => client.invalidateQueries({
    queryKey: [...nextOsKeys.all, name], refetchType: "none",
  })));
  // A leitura filtrada por ciclo possui chave separada do cache global.
  // Uma gravacao confirmada pode alterar dependencias ou mover o registro;
  // invalidar estes snapshots para nao reapresentar status antigos.
  if (["Tarefa", "Agenda", "PecaConteudo", "RoteiroGeracao", "CicloMensal"].includes(resource)) {
    await client.invalidateQueries({ queryKey: [...nextOsKeys.all, "cycle-scope"], refetchType: "none" });
  }
  // Somente apos write confirmado e conciliado, jamais no estado otimista.
  if (client === queryClientInstance) persistSnapshot(client);
}

export async function invalidateProductionCaches(client = queryClientInstance) {
  await Promise.all(["tarefas", "pecas", "ciclos", "agenda"].map((name) => client.invalidateQueries({
    queryKey: [...nextOsKeys.all, name], refetchType: "active",
  })));
  await client.invalidateQueries({ queryKey: [...nextOsKeys.all, "cycle-scope"], refetchType: "none" });
}

// Keys are shared by screens but must never survive a change of identity,
// company, role or module permissions. A refresh of the same scope stays warm.
let accessFingerprint = "";
export function resetOperationalCacheForAccess(profile, client = queryClientInstance) {
  const fingerprint = profile ? JSON.stringify([
    profile.id || profile.user_id || profile.email_normalizado || "",
    profile.empresa_id || "", profile.status || "", profile.papel || "",
    [...(profile.effectiveModules || profile.modulos_habilitados || [])].sort(),
    Object.entries(profile.permissions || {}).sort(([a], [b]) => a.localeCompare(b))
      .map(([resource, actions]) => [resource, [...(Array.isArray(actions) ? actions : [])].sort()]),
  ]) : "";
  if (fingerprint === accessFingerprint) return;
  if (snapshotTimer) clearTimeout(snapshotTimer);
  snapshotTimer = null;
  snapshotUnsubscribe?.();
  snapshotUnsubscribe = null;
  accessFingerprint = fingerprint;
  activeSnapshotScope = "";
  dirtySnapshotNames.clear();
  // Nao deixar uma autorizacao anterior exibir registros de outra empresa.
  void client.cancelQueries({ queryKey: nextOsKeys.all });
  client.removeQueries({ queryKey: nextOsKeys.all });
  if (!fingerprint || profile?.status !== "ativo") {
    discardSnapshot();
    return;
  }
  activeSnapshotScope = fingerprint;
  hydrateSnapshot(client, fingerprint);
  observeSnapshot(client);
}
