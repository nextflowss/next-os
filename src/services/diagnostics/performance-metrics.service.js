// Medicoes locais do Next OS. Nao faz fetch, nao coleta IDs, payloads nem URLs.
// Amostras agregadas por operacao, restritas a sessao e a identidade autorizada.
const STORAGE_KEY = "nextos:performance-session:v1";
const MAX_GROUPS = 36;
const MAX_SAMPLES = 70;
const TTL_MS = 24 * 60 * 60_000;
const ALLOWED_KINDS = new Set(["gateway", "screen", "sync"]);
let scope = "";
let session = null;
let persistTimer = null;
function persistSoon() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try { if (scope && session?.scope === scope) store()?.setItem(STORAGE_KEY, JSON.stringify(session)); }
    catch { /* quota e modo privado nao interferem nas operações */ }
  }, 600);
}

function store() {
  try { return typeof window === "undefined" ? null : window.sessionStorage; }
  catch { return null; }
}
function emptySession() {
  return { scope, startedAt: Date.now(), savedAt: Date.now(), metrics: {} };
}
function safeOperation(value) {
  const text = String(value || "").slice(0, 90);
  return /^[a-zA-Z0-9_.-]{1,90}$/.test(text) ? text : "";
}
function validSample(value) {
  return Number.isFinite(value) && value >= 0 && value < 3_600_000;
}
function hydrate() {
  try {
    const parsed = JSON.parse(store()?.getItem(STORAGE_KEY) || "null");
    if (parsed?.scope === scope && Date.now() - Number(parsed.startedAt || 0) <= TTL_MS
      && parsed.metrics && typeof parsed.metrics === "object" && !Array.isArray(parsed.metrics)) {
      return parsed;
    }
    store()?.removeItem(STORAGE_KEY);
  } catch { /* sessao privada, quota cheia ou valor invalido */ }
  return emptySession();
}
export function setPerformanceScope(tenantId = "", userId = "") {
  const next = tenantId && userId ? String(userId) + "|" + String(tenantId) : "";
  if (next === scope) return;
  const oldScope = scope;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = null;
  scope = next;
  session = null;
  // Na primeira autenticacao permitir restaurar a MESMA sessao; trocar de
  // usuario/empresa ou fazer logout apaga as medições da identidade anterior.
  if (oldScope || !next) {
    try { store()?.removeItem(STORAGE_KEY); } catch { /* sem sessionStorage */ }
  }
}
export function recordPerformanceMetric(input = {}) {
  try {
    if (!scope || typeof window === "undefined" || !window.location.pathname.startsWith("/os")) return;
    const kind = String(input.kind || "");
    const operation = safeOperation(input.operation);
    if (!ALLOWED_KINDS.has(kind) || !operation || !validSample(Number(input.elapsedMs))) return;
    if (!session || Date.now() - session.startedAt > TTL_MS) session = hydrate();
    if (Date.now() - session.startedAt > TTL_MS) session = emptySession();
    const key = kind + ":" + operation;
    const metrics = session.metrics;
    if (!metrics[key] && Object.keys(metrics).length >= MAX_GROUPS) {
      const oldest = Object.keys(metrics).sort((a,b) => Number(metrics[a].lastAt) - Number(metrics[b].lastAt))[0];
      delete metrics[oldest];
    }
    const old = metrics[key] || { kind, operation, count: 0, errors: 0, rateLimits: 0, retries: 0, samples: [], lastAt: 0 };
    const elapsed = Math.round(Number(input.elapsedMs));
    old.count++;
    old.errors += input.failed === true ? 1 : 0;
    old.rateLimits += Math.max(0, Math.min(5, Math.floor(Number(input.rateLimits || (Number(input.status) === 429 ? 1 : 0)) || 0)));
    old.retries += Math.max(0, Math.min(5, Math.floor(Number(input.retries || 0)) || 0));
    old.samples.push(elapsed);
    old.samples = old.samples.slice(-MAX_SAMPLES);
    old.lastAt = Date.now();
    metrics[key] = old;
    session.savedAt = Date.now();
    // As metricas nao devem adicionar I/O sincronizado a cada consulta.
    persistSoon();
  } catch { /* telemetria nunca interfere na operacao real */ }
}
function percentile(sorted, ratio) {
  return sorted.length ? sorted[Math.ceil(sorted.length * ratio) - 1] : 0;
}
export function getPerformanceMetrics() {
  if (!scope) return { startedAt: null, rows: [], totals: { requests: 0, rateLimits: 0, errors: 0, retries: 0 } };
  if (!session || Date.now() - session.startedAt > TTL_MS) session = hydrate();
  if (Date.now() - session.startedAt > TTL_MS) session = emptySession();
  const rows = Object.values(session.metrics).filter((m) => m && ALLOWED_KINDS.has(m.kind)
    && safeOperation(m.operation)).map((m) => {
    const samples = Array.isArray(m.samples) ? m.samples.filter(validSample).sort((a,b) => a-b) : [];
    return { kind: m.kind, operation: m.operation, count: m.count || 0,
      errors: m.errors || 0, rateLimits: m.rateLimits || 0, retries: m.retries || 0,
      p50: percentile(samples, 0.5), p95: percentile(samples, 0.95), lastAt: m.lastAt || 0 };
  }).sort((a,b) => b.lastAt-a.lastAt);
  return { startedAt: session.startedAt, rows, totals: {
    requests: rows.filter((r) => r.kind === "gateway").reduce((n,r) => n+r.count,0),
    rateLimits: rows.reduce((n,r) => n+r.rateLimits,0),
    errors: rows.reduce((n,r) => n+r.errors,0),
    retries: rows.reduce((n,r) => n+r.retries,0),
  } };
}
export function clearPerformanceMetrics() {
  if (!scope) return;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = null;
  session = emptySession();
  try { store()?.removeItem(STORAGE_KEY); } catch { /* sem storage */ }
}
