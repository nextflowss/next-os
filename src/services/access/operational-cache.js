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
const operationalChangeListeners = new Set();

// Apenas alteracoes confirmadas pelo servidor publicam eventos locais.
export function subscribeOperationalChanges(listener) {
  if (typeof listener !== "function") return () => undefined;
  operationalChangeListeners.add(listener);
  return () => operationalChangeListeners.delete(listener);
}
function notifyOperationalChange(event) {
  for (const listener of operationalChangeListeners) {
    try { listener(event); } catch { /* notificacao nao reverte escrita concluida */ }
  }
}
export function getOperationalAccessScope() { return activeSnapshotScope; }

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
  Tarefa: "tarefas", Agenda: "agenda", PecaConteudo: "pecas", RoteiroGeracao: "roteiro-geracoes",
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

export function upsertConfirmedRecords(previous, records, includeArchived = false) {
  if (!Array.isArray(previous) || !Array.isArray(records) || !records.length) return previous;
  const next = [...previous];
  for (const record of records) {
    if (!record?.id) continue;
    const index = next.findIndex((item) => String(item?.id) === String(record.id));
    if (record.deleted || (record.arquivado === true && !includeArchived)) {
      if (index >= 0) next.splice(index, 1);
      continue;
    }
    if (index >= 0) next[index] = { ...next[index], ...record };
    else next.push(record);
  }
  return next;
}

export async function reconcileConfirmedBatch(resource, records, client = queryClientInstance, expectedScope = undefined) {
  if (!Array.isArray(records) || !records.length) return;
  if (expectedScope !== undefined && expectedScope !== activeSnapshotScope) return;
  const root = roots[resource];
  if (!root) return;
  const queryKey = [...nextOsKeys.all, root];
  const sameScope = () => expectedScope === undefined || expectedScope === activeSnapshotScope;

  await client.cancelQueries({ queryKey });
  if (!sameScope()) return;
  for (const [key, previous] of client.getQueriesData({ queryKey })) {
    if (!Array.isArray(previous)) continue;
    client.setQueryData(key, upsertConfirmedRecords(previous, records, key.includes("todos")));
  }
  await client.invalidateQueries({ queryKey, refetchType: "none" });

  const cycleIds = [...new Set(records.map((record) => cycleIdForRecord(resource, record)).filter(Boolean))];
  await Promise.all((related[resource] || []).map((name) => client.invalidateQueries({
    queryKey: [...nextOsKeys.all, name], refetchType: "none",
  })));
  if (["Tarefa", "Agenda", "PecaConteudo", "RoteiroGeracao", "CicloMensal"].includes(resource)) {
    await invalidateScopedCycles(client, cycleIds);
  }
  if (client === queryClientInstance && sameScope()) {
    persistSnapshot(client);
    notifyOperationalChange({ kind: "batch_confirmed", resource, records, cycleIds });
  }
}

function cycleIdForRecord(resource, record) {
  return String(resource === "CicloMensal" ? (record?.id || "") : (record?.ciclo_mensal_id || "")).trim();
}
function cycleIdsFromCache(client, resource, record, root) {
  const ids = new Set();
  const incoming = cycleIdForRecord(resource, record);
  if (incoming) ids.add(incoming);
  if (root && record?.id) {
    for (const [, rows] of client.getQueriesData({ queryKey: [...nextOsKeys.all, root] })) {
      if (!Array.isArray(rows)) continue;
      const priorId = cycleIdForRecord(resource, rows.find((item) => item?.id === record.id));
      if (priorId) ids.add(priorId);
    }
  }
  return [...ids];
}
async function invalidateScopedCycles(client, cycleIds) {
  const ids = [...new Set((cycleIds || []).filter(Boolean).map(String))];
  if (!ids.length) {
    const queryKey = [...nextOsKeys.all, "cycle-scope"];
    await client.cancelQueries({ queryKey });
    await client.invalidateQueries({ queryKey, refetchType: "none" });
    return;
  }
  await Promise.all(ids.map(async (id) => {
    const queryKey = [...nextOsKeys.all, "cycle-scope", id];
    await client.cancelQueries({ queryKey });
    await client.invalidateQueries({ queryKey, refetchType: "none" });
  }));
}

export async function reconcileOperationalCache(resource, record, client = queryClientInstance, expectedScope = undefined) {
  // Uma resposta antiga nao pode repovoar cache apos a troca de tenant.
  if (expectedScope !== undefined && expectedScope !== activeSnapshotScope) return;
  const sameScope = () => expectedScope === undefined || expectedScope === activeSnapshotScope;
  const root = roots[resource];
  const cycleIds = cycleIdsFromCache(client, resource, record, root);
  if (root) {
    const queryKey = [...nextOsKeys.all, root];
    // Ignore reads started before this commit instead of letting them restore
    // old status/owner data after the write response arrives.
    await client.cancelQueries({ queryKey });
    if (!sameScope()) return;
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
    await invalidateScopedCycles(client, cycleIds);
  }
  // Somente apos write confirmado e conciliado, jamais no estado otimista.
  if (client === queryClientInstance && sameScope()) {
    persistSnapshot(client);
    notifyOperationalChange({ kind: "confirmed", resource, record, cycleIds });
  }
}

export async function invalidateProductionCaches(client = queryClientInstance, affected = {}, expectedScope = undefined) {
  const sameScope = () => expectedScope === undefined || expectedScope === activeSnapshotScope;
  if (!sameScope()) return;
  // Recalculo de producao altera status de ciclo/peca: invalidar sem
  // disparar varios refetches simultaneos, mantendo os ultimos dados visiveis.
  const cycleIds = new Set();
  if (affected?.cycleId) cycleIds.add(String(affected.cycleId));
  const root = affected?.taskId ? "tarefas" : affected?.pieceId ? "pecas" : "";
  if (root) for (const [, rows] of client.getQueriesData({ queryKey: [...nextOsKeys.all, root] })) {
    if (!Array.isArray(rows)) continue;
    const id = affected.taskId || affected.pieceId;
    const row = rows.find((item) => String(item?.id) === String(id));
    if (row?.ciclo_mensal_id) cycleIds.add(String(row.ciclo_mensal_id));
  }
  await Promise.all(["tarefas", "pecas", "ciclos", "agenda"].map(async (name) => {
    const queryKey = [...nextOsKeys.all, name];
    // Descartar respostas iniciadas antes do recálculo confirmado.
    await client.cancelQueries({ queryKey });
    await client.invalidateQueries({ queryKey, refetchType: "none" });
  }));
  if (!sameScope()) return;
  await invalidateScopedCycles(client, [...cycleIds]);
  if (!sameScope()) return;
  if (client === queryClientInstance) {
    persistSnapshot(client);
    notifyOperationalChange({ kind: "production_sync", cycleIds: [...cycleIds], affected });
  }
  // Dashboards que usam useQuery ainda precisam receber as mudanças.
  // Revalidar APENAS queries com observadores ativos, uma de cada vez.
  // Páginas com cache manual tratam o evento local sem criar novo lote.
  for (const name of ["ciclos", "pecas", "agenda", "tarefas"]) {
    if (!sameScope()) return;
    const key = [...nextOsKeys.all, name];
    const observed = client.getQueryCache().find({ queryKey: key, exact: true });
    if (observed?.getObserversCount() > 0) {
      await client.refetchQueries({ queryKey: key, exact: true, type: "active" });
    }
  }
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
