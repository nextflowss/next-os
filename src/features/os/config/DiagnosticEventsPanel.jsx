import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle, ArrowLeft, CheckCircle2, ChevronDown, ChevronUp,
  ClipboardCopy, Download, Loader2, RefreshCw, Search, ShieldAlert, TriangleAlert,
} from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { captureOperationalError, flushDiagnosticEvents } from "@/services/diagnostics/diagnostic-events.service";
import { PerformanceMetricsPanel } from "@/features/os/config/PerformanceMetricsPanel";

const STATUSES = [
  { value: "todos", label: "Todos os status" },
  { value: "aberto", label: "Abertos" },
  { value: "investigando", label: "Investigando" },
  { value: "resolvido", label: "Resolvidos" },
];
const SEVERITIES = [
  { value: "todos", label: "Todas as prioridades" },
  { value: "critico", label: "Crítico" },
  { value: "erro", label: "Erro" },
  { value: "aviso", label: "Aviso" },
  { value: "info", label: "Informação" },
];

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function severityClass(level) {
  if (level === "critico") return "border-red-500/20 text-red-400 bg-red-500/[0.06]";
  if (level === "erro") return "border-orange-400/20 text-orange-400 bg-orange-400/[0.05]";
  return "border-border text-muted-foreground bg-secondary";
}

function escapeCsv(value) {
  const safe = String(value ?? "").replace(/[\r\n]/g, " ").replace(/^\s*([=+@-])/, "'$1");
  return `"${safe.replaceAll('"', '""')}"`;
}

function exportDiagnosticCsv(events) {
  const fields = [
    "ultima_ocorrencia", "primeira_ocorrencia", "modulo", "operacao",
    "codigo", "mensagem", "severidade", "status", "ocorrencias",
    "etapa", "http_status", "google_status", "google_motivo",
    "referencia_tipo", "referencia_id", "correlation_id",
  ];
  const lines = [fields.join(","), ...events.map((event) => fields.map((field) => escapeCsv(event[field])).join(","))];
  const url = URL.createObjectURL(new Blob(["\uFEFF", lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `nextos-eventos-${new Date().toISOString().slice(0, 10)}.csv`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function EventDetail({ event, onUpdate, busy }) {
  const [note, setNote] = useState(event.observacao_admin || "");
  const context = useMemo(() => {
    try {
      const parsed = JSON.parse(event.contexto || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch { return {}; }
  }, [event.contexto]);

  return (
    <div className="space-y-4 border-t border-border p-4 text-xs">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {[
          ["Primeira ocorrência", formatDate(event.primeira_ocorrencia)],
          ["Última ocorrência", formatDate(event.ultima_ocorrencia)],
          ["Etapa", event.etapa],
          ["HTTP", event.http_status || "—"],
          ["Google HTTP", event.google_status || "—"],
          ["Motivo do Google", event.google_motivo === "-" ? "—" : event.google_motivo],
          ["Referência", [event.referencia_tipo, event.referencia_id].filter((x) => x && x !== "-").join(": ") || "—"],
          ["Rota", event.rota || "—"],
          ["Origem", event.origem],
        ].map(([key, value]) => (
          <div key={key} className="min-w-0 rounded-lg border border-border bg-background/40 p-3">
            <p className="mb-1 text-muted-foreground">{key}</p>
            <p className="break-words font-medium text-foreground">{value || "—"}</p>
          </div>
        ))}
      </div>

      {Object.keys(context).length ? (
        <div className="rounded-lg border border-border bg-background/40 p-3">
          <p className="mb-2 font-semibold text-muted-foreground">Contexto técnico sanitizado</p>
          <div className="flex flex-wrap gap-2">
            {Object.entries(context).map(([key, value]) => (
              <span key={key} className="rounded-md border border-border bg-secondary px-2 py-1 text-foreground/80">
                {key}: {String(value)}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
        <span className="truncate font-mono text-[10px] text-muted-foreground">ID de rastreamento: {event.correlation_id}</span>
        <button type="button" className="flex shrink-0 items-center gap-1 text-next-cyan" onClick={() => {
          void navigator.clipboard.writeText(event.correlation_id || "").then(() => toast.success("ID copiado.")).catch(() => toast.warning("Não foi possível copiar."));
        }}><ClipboardCopy className="h-3.5 w-3.5" /> Copiar</button>
      </div>

      <div className="space-y-2">
        <label htmlFor={`note-${event.id}`} className="font-semibold text-foreground">Observação interna</label>
        <textarea
          id={`note-${event.id}`}
          value={note}
          maxLength={350}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Ex.: Google Drive sem permissão de escrita; ajuste aplicado e validado."
          rows={2}
          className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground outline-none focus:border-next-cyan/40"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        {[["aberto", "Reabrir"], ["investigando", "Investigando"], ["resolvido", "Marcar resolvido"]].map(([value, label]) => (
          <button key={value} type="button" onClick={() => void onUpdate(event, value, note)}
            disabled={busy || (event.status === value && note === (event.observacao_admin || ""))}
            className={`min-h-9 rounded-lg border px-3 py-1.5 text-xs font-semibold disabled:opacity-35 ${event.status === value ? "border-next-cyan/30 bg-next-cyan/10 text-next-cyan" : "border-border text-foreground"}`}>
            {label}
          </button>
        ))}
        {note !== (event.observacao_admin || "") ? <button type="button" disabled={busy} onClick={() => void onUpdate(event, event.status, note)}
          className="min-h-9 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground">Salvar nota</button> : null}
      </div>
    </div>
  );
}

export function DiagnosticEventsPanel() {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [status, setStatus] = useState("todos");
  const [severity, setSeverity] = useState("todos");
  const [moduleFilter, setModuleFilter] = useState("todos");
  const [period, setPeriod] = useState("7");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState("");
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async ({ showSpinner = false } = {}) => {
    if (showSpinner) setLoading(true);
    try {
      await flushDiagnosticEvents();
      const response = await base44.functions.invoke("manageDiagnosticEvents", { operation: "list" });
      const data = response?.data ?? response;
      if (!Array.isArray(data?.events)) throw new Error(data?.error || "Resposta inválida da Central de Eventos.");
      setEvents(data.events);
      setTruncated(data.truncated === true);
      setLoadError("");
    } catch (error) {
      setLoadError(error?.message || "Não foi possível consultar os eventos.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load({ showSpinner: true }); }, [load]);

  const modules = useMemo(() => [...new Set(events.map((event) => event.modulo).filter(Boolean))].sort(), [events]);
  const filtered = useMemo(() => {
    const threshold = period === "todos" ? 0 : Date.now() - Number(period) * 86400000;
    const query = search.trim().toLowerCase();
    return events.filter((event) => {
      if (status !== "todos" && event.status !== status) return false;
      if (severity !== "todos" && event.severidade !== severity) return false;
      if (moduleFilter !== "todos" && event.modulo !== moduleFilter) return false;
      if (threshold && new Date(event.ultima_ocorrencia || 0).getTime() < threshold) return false;
      return !query || [event.codigo, event.mensagem, event.operacao, event.modulo, event.correlation_id, event.referencia_id]
        .some((value) => String(value || "").toLowerCase().includes(query));
    });
  }, [events, status, severity, moduleFilter, period, search]);

  const summary = useMemo(() => ({
    total: events.length,
    active: events.filter((event) => event.status !== "resolvido").length,
    critical: events.filter((event) => event.status !== "resolvido" && event.severidade === "critico").length,
    resolved: events.filter((event) => event.status === "resolvido").length,
  }), [events]);

  const updateEvent = async (event, nextStatus, note) => {
    setBusyId(event.id);
    try {
      const response = await base44.functions.invoke("manageDiagnosticEvents", {
        operation: "set_status", id: event.id, status: nextStatus, observacao_admin: note,
      });
      const data = response?.data ?? response;
      if (!data?.event) throw new Error(data?.error || "Não foi possível atualizar o evento.");
      setEvents((current) => current.map((row) => row.id === event.id ? { ...row, ...data.event } : row));
      toast.success("Evento atualizado.");
    } catch (error) {
      toast.error(error?.message || "Não foi possível atualizar o evento.");
      captureOperationalError(error, { modulo: "diagnostico", operacao: "atualizar_evento", etapa: "status", origem: "interface" });
    } finally {
      setBusyId("");
    }
  };

  return (
    <div className="os-page space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to="/os/config" className="mb-3 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" /> Configurações</Link>
          <h1 className="text-2xl font-black text-foreground sm:text-3xl">Central de Eventos</h1>
          <p className="mt-1 text-sm text-muted-foreground">Falhas operacionais do Next OS, agrupadas por causa e etapa, sem expor dados sensíveis.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => exportDiagnosticCsv(filtered)} disabled={!filtered.length}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border px-3 text-xs font-semibold text-foreground disabled:opacity-40">
            <Download className="h-4 w-4" /> CSV
          </button>
          <button type="button" onClick={() => void load({ showSpinner: true })}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border px-3 text-xs font-semibold text-foreground">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Atualizar
          </button>
        </div>
      </div>

      <details className="group" open={false}>
        <summary className="mb-3 flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm font-semibold text-foreground">
          <span>Desempenho · tempos de carregamento, consultas e erro 429</span>
          <span className="text-xs font-normal text-muted-foreground group-open:hidden">Mostrar</span>
          <span className="hidden text-xs font-normal text-muted-foreground group-open:inline">Ocultar</span>
        </summary>
        <div className="mb-4"><PerformanceMetricsPanel /></div>
      </details>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { title: "Registrados", number: summary.total, icon: AlertCircle },
          { title: "Pendentes", number: summary.active, icon: TriangleAlert },
          { title: "Críticos", number: summary.critical, icon: ShieldAlert },
          { title: "Resolvidos", number: summary.resolved, icon: CheckCircle2 },
        ].map(({ title, number, icon: Icon }) => (
          <div key={title} className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center gap-2 text-xs text-muted-foreground"><Icon className="h-4 w-4" />{title}</div>
            <p className="mt-2 text-2xl font-bold tabular-nums text-foreground">{number}</p>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-border bg-card p-3 sm:p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-background px-3 lg:col-span-4">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar eventos" placeholder="Buscar erro, código, operação ou ID" className="w-full min-w-0 bg-transparent text-sm text-foreground outline-none" />
          </label>
          {[
            { label: "Status", value: status, onChange: setStatus, options: STATUSES },
            { label: "Prioridade", value: severity, onChange: setSeverity, options: SEVERITIES },
            { label: "Módulo", value: moduleFilter, onChange: setModuleFilter, options: [{ value: "todos", label: "Todos os módulos" }, ...modules.map((item) => ({ value: item, label: item }))] },
            { label: "Período", value: period, onChange: setPeriod, options: [{ value: "1", label: "Últimas 24h" }, { value: "7", label: "Últimos 7 dias" }, { value: "30", label: "Últimos 30 dias" }, { value: "todos", label: "Todo o histórico" }] },
          ].map((filter) => (
            <label key={filter.label} className="min-w-0 text-[11px] font-medium text-muted-foreground">
              {filter.label}
              <select value={filter.value} onChange={(e) => filter.onChange(e.target.value)}
                className="mt-1 block min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground">
                {filter.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
          ))}
        </div>
      </div>

      {loadError ? (
        <div role="alert" className="rounded-xl border border-red-400/20 bg-red-400/[0.05] p-4 text-sm text-red-400">
          {loadError} <button type="button" onClick={() => void load({ showSpinner: true })} className="ml-3 underline">Tentar novamente</button>
        </div>
      ) : null}
      {truncated ? <p className="text-xs text-amber-400">Exibindo registros recentes. O histórico maior requer consulta paginada.</p> : null}

      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex justify-between gap-2 border-b border-border px-4 py-3 text-xs text-muted-foreground">
          <span>{filtered.length} evento(s) nesta visualização</span>
          <span>Somente administradores</span>
        </div>
        {loading && !events.length ? <div className="flex items-center justify-center gap-2 p-9 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando eventos...</div>
          : filtered.length ? filtered.map((event) => (
            <div key={event.id} className="border-b border-border last:border-b-0">
              <button type="button" className="w-full px-4 py-3.5 text-left hover:bg-secondary/30"
                onClick={() => setExpanded((current) => current === event.id ? "" : event.id)}
                aria-expanded={expanded === event.id}>
                <div className="flex items-start gap-3">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-foreground">{event.modulo} · {event.operacao}</span>
                      <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${severityClass(event.severidade)}`}>{event.severidade}</span>
                      <span className="rounded-md border border-border bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{event.status}</span>
                      {event.ocorrencias > 1 ? <span className="text-[10px] text-muted-foreground">×{event.ocorrencias}</span> : null}
                    </div>
                    <p className="mt-1 text-xs font-semibold text-next-cyan">{event.codigo}</p>
                    <p className="mt-1 line-clamp-2 text-xs leading-5 text-foreground/75">{event.mensagem}</p>
                    <p className="mt-1.5 text-[10px] text-muted-foreground">{formatDate(event.ultima_ocorrencia)}</p>
                  </div>
                  {expanded === event.id ? <ChevronUp className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronDown className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />}
                </div>
              </button>
              {expanded === event.id ? <EventDetail key={event.id} event={event} onUpdate={updateEvent} busy={busyId === event.id} /> : null}
            </div>
          )) : !loadError ? <p className="p-9 text-center text-sm text-muted-foreground">Nenhum evento encontrado. Novos erros registrados aparecerão aqui.</p> : null}
      </div>
      <p className="text-[11px] leading-5 text-muted-foreground">
        O histórico começa com a ativação deste monitoramento. Falhas de rede são mantidas localmente para reenvio após reconexão, quando possível. Nenhum token ou conteúdo de arquivo é registrado.
      </p>
    </div>
  );
}

export default DiagnosticEventsPanel;
