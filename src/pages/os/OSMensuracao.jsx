// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Bookmark,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Eye,
  Heart,
  Instagram,
  Link2,
  Play,
  RefreshCw,
  Save,
  Send,
  SkipForward,
  Sparkles,
  Target,
  UserPlus,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { authorizedDataService } from "@/services/access/access.service";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

const TABS = [
  { id: "overview", label: "Visão Geral" },
  { id: "contents", label: "Conteúdos" },
  { id: "insights", label: "Insights IA" },
];

const EMPTY_FORM = {
  id: "",
  cliente_id: "",
  peca_conteudo_id: "",
  ciclo_mensal_id: "",
  permalink: "",
  data_publicacao: "",
  views: "",
  reach: "",
  likes: "",
  comments: "",
  shares: "",
  saved: "",
  reposts: "",
  duration_seconds: "",
  avg_watch_seconds: "",
  skip_rate: "",
  non_followers_rate: "",
  profile_visits: "",
  followers_gained: "",
  bio_link_taps: "",
};

function numberValue(value) {
  const parsed = Number(String(value ?? "").replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
}

function clamp(value, min = 0, max = 1) {
  return Math.max(min, Math.min(max, Number(value) || 0));
}

function pct(value, digits = 1) {
  return `${(Number(value || 0) * 100).toFixed(digits).replace(".", ",")}%`;
}

function fmt(value) {
  return new Intl.NumberFormat("pt-BR").format(Number(value || 0));
}

function parseMetricsJson(media) {
  try {
    const parsed = JSON.parse(media?.metricas_json || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function measurementOf(media) {
  return parseMetricsJson(media)?.mensuracao || {};
}

function mediaRates(media) {
  const measurement = measurementOf(media);
  const base = Number(media.reach || media.views || 0);
  const duration = numberValue(measurement.duration_seconds);
  const avgWatch = numberValue(measurement.avg_watch_seconds);
  return {
    retention: duration > 0 ? clamp(avgWatch / duration) : 0,
    skip: clamp(numberValue(measurement.skip_rate) / 100),
    shares: base > 0 ? Number(media.shares || 0) / base : 0,
    likes: base > 0 ? Number(media.likes || 0) / base : 0,
    saves: base > 0 ? Number(media.saved || 0) / base : 0,
    reposts: base > 0 ? numberValue(measurement.reposts) / base : 0,
    nonFollowers: clamp(numberValue(measurement.non_followers_rate) / 100),
    profileVisits: base > 0 ? numberValue(measurement.profile_visits) / base : 0,
    followers: base > 0 ? numberValue(measurement.followers_gained) / base : 0,
  };
}

function normalized(value, reference) {
  if (!reference) return 0;
  return clamp(value / reference);
}

export function algorithmScore(media) {
  const rates = mediaRates(media);
  const retentionQuality = rates.retention ? (0.7 * normalized(rates.retention, 0.5) + 0.3 * (1 - rates.skip)) : (1 - rates.skip) * 0.4;
  const score =
    25 * retentionQuality +
    25 * normalized(rates.shares, 0.03) +
    15 * normalized(rates.likes, 0.05) +
    15 * normalized(rates.saves, 0.02) +
    5 * normalized(rates.reposts, 0.005) +
    5 * normalized(rates.nonFollowers, 0.8) +
    5 * normalized(rates.profileVisits, 0.005) +
    5 * normalized(rates.followers, 0.001);
  return Math.round(clamp(score / 100) * 100);
}

function scoreLabel(score) {
  if (score >= 90) return { text: "Excepcional", cls: "text-emerald-400" };
  if (score >= 75) return { text: "Forte", cls: "text-next-pink" };
  if (score >= 60) return { text: "Bom", cls: "text-next-cyan" };
  if (score >= 40) return { text: "Regular", cls: "text-amber-400" };
  return { text: "Fraco", cls: "text-red-400" };
}

function insightFor(media) {
  const rates = mediaRates(media);
  const score = algorithmScore(media);
  const strengths = [];
  const gaps = [];
  if (rates.shares >= 0.02) strengths.push("compartilhamentos");
  if (rates.saves >= 0.012) strengths.push("salvamentos");
  if (rates.likes >= 0.035) strengths.push("curtidas");
  if (rates.nonFollowers >= 0.8) strengths.push("descoberta entre não seguidores");
  if (rates.retention >= 0.45) strengths.push("retenção");
  if (rates.skip >= 0.55) gaps.push("taxa de pulo alta");
  if (rates.retention > 0 && rates.retention < 0.35) gaps.push("retenção média baixa");
  if (rates.profileVisits > 0 && rates.profileVisits < 0.002) gaps.push("pouca conversão em visitas ao perfil");

  let action = "Continue acumulando histórico antes de replicar o padrão.";
  if (strengths.includes("compartilhamentos") && gaps.some((item) => item.includes("retenção") || item.includes("pulo"))) {
    action = "Preserve tema e motivo de compartilhamento, mas teste um gancho mais direto e uma versão mais curta.";
  } else if (strengths.includes("retenção") && strengths.includes("compartilhamentos")) {
    action = "Produza novas variações do mesmo tema e estrutura; este padrão combina retenção e distribuição.";
  } else if (rates.nonFollowers >= 0.8 && rates.shares >= 0.015) {
    action = "O conteúdo está rompendo a bolha. Repita o ângulo do tema e acompanhe conversão em perfil e seguidores.";
  }

  return {
    score,
    strengths,
    gaps,
    action,
    summary: strengths.length
      ? `O conteúdo se destaca por ${strengths.join(", ")}.`
      : "Ainda não há um sinal dominante suficiente para explicar a distribuição.",
  };
}

export default function OSMensuracao() {
  const [activeTab, setActiveTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [items, setItems] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [pecas, setPecas] = useState([]);
  const [ciclos, setCiclos] = useState([]);
  const [clienteFilter, setClienteFilter] = useState("");
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await authorizedDataService.listResources(["MidiaPortfolio", "Cliente", "PecaConteudo", "CicloMensal"]);
      setItems((data.MidiaPortfolio || []).sort((a, b) => String(b.data_publicacao || b.created_date || "").localeCompare(String(a.data_publicacao || a.created_date || ""))));
      setClientes((data.Cliente || []).filter((item) => item.arquivado !== true));
      setPecas((data.PecaConteudo || []).filter((item) => item.arquivado !== true));
      setCiclos((data.CicloMensal || []).filter((item) => item.arquivado !== true));
    } catch (loadError) {
      setError(loadError?.message || "Não foi possível carregar a mensuração.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const measuredItems = useMemo(() => items.filter((item) => {
    const measurement = measurementOf(item);
    const hasMeasurement = Boolean(measurement.peca_conteudo_id || item.views || item.reach || item.likes || item.shares || item.saved);
    const clientMatches = !clienteFilter || item.cliente_id === clienteFilter;
    return hasMeasurement && clientMatches;
  }), [items, clienteFilter]);

  const clientMap = useMemo(() => new Map(clientes.map((item) => [item.id, item])), [clientes]);
  const pieceMap = useMemo(() => new Map(pecas.map((item) => [item.id, item])), [pecas]);

  const totals = useMemo(() => measuredItems.reduce((acc, media) => {
    const measurement = measurementOf(media);
    acc.views += Number(media.views || 0);
    acc.reach += Number(media.reach || 0);
    acc.likes += Number(media.likes || 0);
    acc.shares += Number(media.shares || 0);
    acc.saved += Number(media.saved || 0);
    acc.profileVisits += numberValue(measurement.profile_visits);
    acc.followers += numberValue(measurement.followers_gained);
    acc.score += algorithmScore(media);
    return acc;
  }, { views: 0, reach: 0, likes: 0, shares: 0, saved: 0, profileVisits: 0, followers: 0, score: 0 }), [measuredItems]);

  const avgScore = measuredItems.length ? Math.round(totals.score / measuredItems.length) : 0;
  const ranked = useMemo(() => [...measuredItems].sort((a, b) => algorithmScore(b) - algorithmScore(a)), [measuredItems]);

  const openNew = () => {
    setForm({ ...EMPTY_FORM, cliente_id: clienteFilter || "" });
    setModal(true);
  };

  const openEdit = (media) => {
    const measurement = measurementOf(media);
    setForm({
      id: media.id,
      cliente_id: media.cliente_id || "",
      peca_conteudo_id: measurement.peca_conteudo_id || "",
      ciclo_mensal_id: measurement.ciclo_mensal_id || "",
      permalink: media.permalink || "",
      data_publicacao: String(media.data_publicacao || "").slice(0, 10),
      views: media.views ?? "",
      reach: media.reach ?? "",
      likes: media.likes ?? "",
      comments: media.comments ?? "",
      shares: media.shares ?? "",
      saved: media.saved ?? "",
      reposts: measurement.reposts ?? "",
      duration_seconds: measurement.duration_seconds ?? "",
      avg_watch_seconds: measurement.avg_watch_seconds ?? "",
      skip_rate: measurement.skip_rate ?? "",
      non_followers_rate: measurement.non_followers_rate ?? "",
      profile_visits: measurement.profile_visits ?? "",
      followers_gained: measurement.followers_gained ?? "",
      bio_link_taps: measurement.bio_link_taps ?? "",
    });
    setModal(true);
  };

  const save = async () => {
    if (!form.cliente_id) {
      setError("Selecione o cliente antes de salvar a mensuração.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const previous = form.id ? items.find((item) => item.id === form.id) : null;
      const raw = previous ? parseMetricsJson(previous) : {};
      const measurement = {
        peca_conteudo_id: form.peca_conteudo_id || "",
        ciclo_mensal_id: form.ciclo_mensal_id || "",
        duration_seconds: numberValue(form.duration_seconds),
        avg_watch_seconds: numberValue(form.avg_watch_seconds),
        skip_rate: numberValue(form.skip_rate),
        non_followers_rate: numberValue(form.non_followers_rate),
        profile_visits: numberValue(form.profile_visits),
        followers_gained: numberValue(form.followers_gained),
        bio_link_taps: numberValue(form.bio_link_taps),
        reposts: numberValue(form.reposts),
        measurement_source: "manual",
        measured_at: new Date().toISOString(),
      };
      const payload = {
        cliente_id: form.cliente_id,
        origem: previous?.origem || "instagram",
        tipo_vinculo: previous?.tipo_vinculo || "proprio",
        metricas_origem: previous?.metricas_origem === "instagram_insights" ? "instagram_insights" : "manual",
        instagram_product_type: previous?.instagram_product_type || "REELS",
        tipo_midia: previous?.tipo_midia || "video",
        permalink: form.permalink || previous?.permalink || "",
        data_publicacao: form.data_publicacao ? `${form.data_publicacao}T12:00:00.000Z` : (previous?.data_publicacao || ""),
        views: numberValue(form.views),
        reach: numberValue(form.reach),
        likes: numberValue(form.likes),
        comments: numberValue(form.comments),
        shares: numberValue(form.shares),
        saved: numberValue(form.saved),
        total_interactions: numberValue(form.likes) + numberValue(form.comments) + numberValue(form.shares) + numberValue(form.saved) + numberValue(form.reposts),
        metricas_json: JSON.stringify({ ...raw, mensuracao: measurement }),
        sincronizado_em: new Date().toISOString(),
      };
      if (form.id) await authorizedDataService.command("MidiaPortfolio", "update", { id: form.id, data: payload });
      else await authorizedDataService.command("MidiaPortfolio", "create", { data: payload });
      setModal(false);
      await load();
    } catch (saveError) {
      setError(saveError?.message || "Não foi possível salvar a mensuração.");
    } finally {
      setSaving(false);
    }
  };

  const syncInstagram = async () => {
    setSyncing(true);
    setError("");
    try {
      await invokeNextOSBackendFunction("syncInstagramPortfolio", {});
      await load();
    } catch (syncError) {
      setError(syncError?.message || "Não foi possível sincronizar o Instagram.");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="os-page">
      <div className="os-page-header mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-foreground sm:text-3xl">Mensuração</h1>
          <p className="mt-1 text-sm text-muted-foreground">Transforme desempenho de conteúdo em decisão para o próximo ciclo.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={syncInstagram} disabled={syncing} className="inline-flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm font-semibold text-foreground/70 transition hover:text-foreground disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} /> {syncing ? "Sincronizando..." : "Sincronizar Instagram"}
          </button>
          <button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-next-pink/90">
            <BarChart3 className="h-4 w-4" /> Nova mensuração
          </button>
        </div>
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="os-segment-strip inline-flex rounded-xl border border-border bg-secondary p-1">
          {TABS.map((tab) => <button key={tab.id} type="button" onClick={() => setActiveTab(tab.id)} className={`rounded-lg px-3 py-2 text-sm font-semibold transition-colors sm:px-4 ${activeTab === tab.id ? "bg-card text-foreground" : "text-muted-foreground hover:text-foreground"}`}>{tab.label}</button>)}
        </div>
        <select value={clienteFilter} onChange={(event) => setClienteFilter(event.target.value)} className="min-w-48 rounded-xl border border-border bg-card px-3 py-2.5 text-sm text-foreground outline-none focus:border-next-pink/50">
          <option value="">Todos os clientes</option>
          {clientes.map((cliente) => <option key={cliente.id} value={cliente.id}>{cliente.nome}</option>)}
        </select>
      </div>

      {error ? <div className="mb-5 rounded-2xl border border-red-500/25 bg-red-500/10 p-4 text-sm text-red-200">{error}</div> : null}

      {loading ? <LoadingBlock /> : activeTab === "overview" ? (
        <Overview totals={totals} avgScore={avgScore} count={measuredItems.length} ranked={ranked} clientMap={clientMap} pieceMap={pieceMap} onOpen={openEdit} />
      ) : activeTab === "contents" ? (
        <ContentList items={ranked} clientMap={clientMap} pieceMap={pieceMap} onOpen={openEdit} />
      ) : (
        <Insights items={ranked} clientMap={clientMap} pieceMap={pieceMap} />
      )}

      {modal ? <MeasurementModal form={form} setForm={setForm} clientes={clientes} pecas={pecas} ciclos={ciclos} saving={saving} onClose={() => setModal(false)} onSave={save} /> : null}
    </div>
  );
}

function Overview({ totals, avgScore, count, ranked, clientMap, pieceMap, onOpen }) {
  return <div className="space-y-5">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 2xl:grid-cols-8">
      <Kpi icon={Eye} label="Visualizações" value={fmt(totals.views)} />
      <Kpi icon={Users} label="Alcance" value={fmt(totals.reach)} />
      <Kpi icon={Heart} label="Curtidas" value={fmt(totals.likes)} />
      <Kpi icon={Send} label="Compartilhamentos" value={fmt(totals.shares)} />
      <Kpi icon={Bookmark} label="Salvamentos" value={fmt(totals.saved)} />
      <Kpi icon={ArrowUpRight} label="Visitas ao perfil" value={fmt(totals.profileVisits)} />
      <Kpi icon={UserPlus} label="Seguidores" value={fmt(totals.followers)} />
      <Kpi icon={Activity} label="Nota média" value={count ? `${avgScore}/100` : "—"} />
    </div>

    <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div><h2 className="font-bold text-foreground">Conteúdos com maior sinal</h2><p className="text-xs text-muted-foreground">Ranking interno do Next OS; não representa pontuação oficial do Instagram.</p></div>
        <Target className="h-5 w-5 text-next-pink" />
      </div>
      {ranked.length ? <div className="space-y-2">{ranked.slice(0, 5).map((media, index) => <ContentRow key={media.id} media={media} index={index} clientMap={clientMap} pieceMap={pieceMap} onOpen={onOpen} />)}</div> : <EmptyState />}
    </section>
  </div>;
}

function ContentList({ items, clientMap, pieceMap, onOpen }) {
  if (!items.length) return <EmptyState />;
  return <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">{items.map((media, index) => <ContentCard key={media.id} media={media} index={index} clientMap={clientMap} pieceMap={pieceMap} onOpen={onOpen} />)}</div>;
}

function Insights({ items, clientMap, pieceMap }) {
  if (!items.length) return <EmptyState />;
  return <div className="space-y-4">{items.map((media, index) => {
    const insight = insightFor(media);
    const piece = pieceMap.get(measurementOf(media).peca_conteudo_id);
    const client = clientMap.get(media.cliente_id);
    return <article key={media.id} className="rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">#{index + 1} · {client?.nome || "Cliente"}</p><h2 className="mt-1 text-lg font-black text-foreground">{piece?.tema_titulo || piece?.nome_peca || media.legenda?.slice(0, 70) || "Conteúdo do Instagram"}</h2></div>
        <ScoreBadge score={insight.score} />
      </div>
      <div className="mt-4 grid gap-3 lg:grid-cols-3">
        <InsightBox title="O que funcionou" text={insight.summary} />
        <InsightBox title="Gargalo" text={insight.gaps.length ? insight.gaps.join(", ") : "Nenhum gargalo dominante identificado com os dados disponíveis."} />
        <InsightBox title="Próxima ação" text={insight.action} accent />
      </div>
    </article>;
  })}</div>;
}

function ContentRow({ media, index, clientMap, pieceMap, onOpen }) {
  const measurement = measurementOf(media);
  const piece = pieceMap.get(measurement.peca_conteudo_id);
  const client = clientMap.get(media.cliente_id);
  return <button type="button" onClick={() => onOpen(media)} className="grid w-full grid-cols-[auto_1fr_auto] items-center gap-3 rounded-xl border border-border bg-secondary/40 p-3 text-left transition hover:border-next-pink/30">
    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-background text-xs font-black text-muted-foreground">#{index + 1}</span>
    <span className="min-w-0"><span className="block truncate text-sm font-bold text-foreground">{piece?.tema_titulo || piece?.nome_peca || media.legenda || "Conteúdo do Instagram"}</span><span className="block truncate text-xs text-muted-foreground">{client?.nome || "Sem cliente"} · {fmt(media.views)} views · {fmt(media.shares)} compartilhamentos</span></span>
    <ScoreBadge score={algorithmScore(media)} compact />
  </button>;
}

function ContentCard({ media, index, clientMap, pieceMap, onOpen }) {
  const measurement = measurementOf(media);
  const rates = mediaRates(media);
  const piece = pieceMap.get(measurement.peca_conteudo_id);
  const client = clientMap.get(media.cliente_id);
  return <article className="rounded-2xl border border-border bg-card p-5">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0"><p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">#{index + 1} · {client?.nome || "Cliente"}</p><h2 className="mt-1 truncate text-lg font-black text-foreground">{piece?.tema_titulo || piece?.nome_peca || media.legenda || "Conteúdo do Instagram"}</h2></div>
      <ScoreBadge score={algorithmScore(media)} />
    </div>
    <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
      <MiniMetric label="Views" value={fmt(media.views)} />
      <MiniMetric label="Retenção" value={measurement.duration_seconds ? pct(rates.retention) : "—"} />
      <MiniMetric label="Compart." value={pct(rates.shares)} />
      <MiniMetric label="Salvos" value={pct(rates.saves)} />
      <MiniMetric label="Curtidas" value={pct(rates.likes)} />
      <MiniMetric label="Pulo" value={measurement.skip_rate !== undefined ? `${numberValue(measurement.skip_rate).toFixed(1).replace(".", ",")}%` : "—"} />
      <MiniMetric label="Não seguidores" value={measurement.non_followers_rate !== undefined ? `${numberValue(measurement.non_followers_rate).toFixed(1).replace(".", ",")}%` : "—"} />
      <MiniMetric label="Seguidores" value={fmt(measurement.followers_gained)} />
    </div>
    <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-4">
      <span className="text-xs text-muted-foreground">{measurement.avg_watch_seconds ? `${measurement.avg_watch_seconds}s médios de ${measurement.duration_seconds || "?"}s` : "Retenção ainda não informada"}</span>
      <button type="button" onClick={() => onOpen(media)} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-foreground/70 hover:text-foreground">Editar dados</button>
    </div>
  </article>;
}

function ScoreBadge({ score, compact = false }) {
  const label = scoreLabel(score);
  return <div className={`shrink-0 rounded-xl border border-next-pink/20 bg-next-pink/5 text-center ${compact ? "px-2 py-1" : "px-3 py-2"}`}><strong className={`${compact ? "text-sm" : "text-lg"} ${label.cls}`}>{score}</strong>{compact ? null : <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label.text}</span>}</div>;
}

function Kpi({ icon: Icon, label, value }) {
  return <div className="rounded-2xl border border-border bg-card p-4"><Icon className="mb-3 h-4 w-4 text-next-pink" /><strong className="block text-xl font-black text-foreground">{value}</strong><span className="mt-1 block text-[11px] text-muted-foreground">{label}</span></div>;
}

function MiniMetric({ label, value }) {
  return <div className="rounded-xl border border-border bg-secondary/40 p-3"><span className="block text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span><strong className="mt-1 block text-sm text-foreground">{value}</strong></div>;
}

function InsightBox({ title, text, accent = false }) {
  return <div className={`rounded-xl border p-4 ${accent ? "border-next-pink/25 bg-next-pink/5" : "border-border bg-secondary/40"}`}><div className="mb-2 flex items-center gap-2"><Sparkles className={`h-3.5 w-3.5 ${accent ? "text-next-pink" : "text-muted-foreground"}`} /><span className="text-xs font-bold uppercase tracking-wider text-foreground/70">{title}</span></div><p className="text-sm leading-relaxed text-muted-foreground">{text}</p></div>;
}

function EmptyState() {
  return <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center"><Instagram className="mx-auto mb-3 h-8 w-8 text-next-pink" /><h2 className="font-bold text-foreground">Ainda não há mensurações</h2><p className="mx-auto mt-2 max-w-lg text-sm text-muted-foreground">Sincronize o Instagram ou cadastre os Insights manualmente e vincule ao entregável correspondente.</p></div>;
}

function LoadingBlock() {
  return <div className="flex h-48 items-center justify-center"><div className="h-8 w-8 animate-spin rounded-full border-4 border-border border-t-next-pink" /></div>;
}

function MeasurementModal({ form, setForm, clientes, pecas, ciclos, saving, onClose, onSave }) {
  const [activeStep, setActiveStep] = useState(1);
  const clientPieces = pecas.filter((item) => !form.cliente_id || item.cliente_id === form.cliente_id);
  const clientCycles = ciclos.filter((item) => !form.cliente_id || item.cliente_id === form.cliente_id);
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));

  return <div className="fixed inset-0 z-[90] bg-background/98 backdrop-blur-md sm:flex sm:items-center sm:justify-center sm:bg-black/70 sm:p-5" role="dialog" aria-modal="true">
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-background shadow-2xl sm:h-auto sm:max-h-[94dvh] sm:max-w-5xl sm:rounded-3xl sm:border sm:border-border">
      <div className="shrink-0 border-b border-border/70 bg-background/95 px-3 pb-3 pt-[max(10px,env(safe-area-inset-top))] backdrop-blur-md sm:px-6 sm:py-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-xl font-black leading-tight tracking-tight text-foreground sm:text-3xl">{form.id ? "Editar mensuração" : "Nova mensuração"}</h2>
            <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-muted-foreground sm:mt-1 sm:text-base">Cadastre os dados do Insights do Reel e vincule ao entregável.</p>
          </div>
          <button type="button" onClick={onClose} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-2xl border border-border bg-secondary px-3 text-sm font-semibold text-foreground/80 transition hover:text-foreground sm:px-4">
            <X className="h-5 w-5" /><span className="hidden sm:inline">Cancelar</span>
          </button>
        </div>
      </div>

      <div className="shrink-0 border-b border-border/70 bg-background/95 px-2.5 py-2 md:hidden">
        <div className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {[
            [1, "Vínculo"],
            [2, "Publicação"],
            [3, "Visão geral"],
            [4, "Algoritmo"],
            [5, "Resultado"],
          ].map(([step, label]) => (
            <button key={step} type="button" onClick={() => setActiveStep(step)} className={`shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-bold transition ${activeStep === step ? "border-next-pink/40 bg-next-pink/15 text-next-pink" : "border-border bg-secondary/60 text-muted-foreground"}`}>
              {step}. {label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto overflow-x-hidden px-2.5 pb-24 pt-2 sm:px-6 sm:pb-28 sm:pt-5">
        <div className="mx-auto max-w-5xl space-y-2.5 sm:space-y-4">
          <div className={activeStep === 1 ? "block" : "hidden md:block"}>
          <FormSection icon={UserRound} title="1. Vinculação" tone="pink">
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              <SelectField label="Cliente *" value={form.cliente_id} onChange={(event) => setForm((current) => ({ ...current, cliente_id: event.target.value, peca_conteudo_id: "", ciclo_mensal_id: "" }))}><option value="">Selecione</option>{clientes.map((item) => <option key={item.id} value={item.id}>{item.nome}</option>)}</SelectField>
              <SelectField label="Entregável" value={form.peca_conteudo_id} onChange={(event) => {
                const piece = pecas.find((item) => item.id === event.target.value);
                setForm((current) => ({ ...current, peca_conteudo_id: event.target.value, ciclo_mensal_id: piece?.ciclo_mensal_id || current.ciclo_mensal_id }));
              }}><option value="">Sem vínculo</option>{clientPieces.map((item) => <option key={item.id} value={item.id}>{item.tema_titulo || item.nome_peca}</option>)}</SelectField>
              <SelectField label="Ciclo" value={form.ciclo_mensal_id} onChange={set("ciclo_mensal_id")}><option value="">Sem ciclo</option>{clientCycles.map((item) => <option key={item.id} value={item.id}>{item.nome_ciclo || item.mes_referencia}</option>)}</SelectField>
            </div>
          </FormSection>
          </div>

          <div className={activeStep === 2 ? "block" : "hidden md:block"}>
          <FormSection icon={CalendarDays} title="2. Publicação" tone="pink">
            <div className="grid grid-cols-2 gap-2 sm:gap-3">
              <Field icon={CalendarDays} label="Data da publicação" type="date" value={form.data_publicacao} onChange={set("data_publicacao")} />
              <Field icon={Link2} label="Link do Reel *" value={form.permalink} onChange={set("permalink")} helper="Cole o link completo do Reel." />
            </div>
          </FormSection>
          </div>

          <div className={activeStep === 3 ? "block" : "hidden md:block"}>
          <FormSection icon={BarChart3} title="3. Visão geral" tone="blue" hint="Preencha os dados principais do vídeo.">
            <div className="grid grid-cols-2 gap-2 sm:gap-3">
              <Field icon={Eye} label="Visualizações" type="number" value={form.views} onChange={set("views")} />
              <Field icon={Users} label="Visualizadores únicos / alcance" type="number" value={form.reach} onChange={set("reach")} />
              <Field icon={Clock3} label="Duração do vídeo (segundos)" type="number" value={form.duration_seconds} onChange={set("duration_seconds")} />
              <Field icon={Play} label="Tempo médio assistido (segundos)" type="number" value={form.avg_watch_seconds} onChange={set("avg_watch_seconds")} />
            </div>
          </FormSection>
          </div>

          <div className={activeStep === 4 ? "block" : "hidden md:block"}>
          <FormSection icon={Activity} title="4. Sinais do algoritmo" tone="green" hint="Informe as taxas e métricas de engajamento.">
            <div className="grid grid-cols-2 gap-2 sm:gap-3">
              <Field icon={SkipForward} label="Taxa de pulo (%)" type="number" step="0.1" value={form.skip_rate} onChange={set("skip_rate")} />
              <Field icon={Users} label="Não seguidores (%)" type="number" step="0.1" value={form.non_followers_rate} onChange={set("non_followers_rate")} />
              <Field icon={Send} label="Compartilhamentos" type="number" value={form.shares} onChange={set("shares")} />
              <Field icon={Heart} label="Curtidas" type="number" value={form.likes} onChange={set("likes")} />
              <Field icon={Bookmark} label="Salvamentos" type="number" value={form.saved} onChange={set("saved")} />
              <Field icon={RefreshCw} label="Reposts" type="number" value={form.reposts} onChange={set("reposts")} />
              <Field icon={Activity} label="Comentários" type="number" value={form.comments} onChange={set("comments")} />
            </div>
          </FormSection>
          </div>

          <div className={activeStep === 5 ? "block" : "hidden md:block"}>
          <FormSection icon={Target} title="5. Resultado" tone="purple" hint="Meça a conversão gerada pelo conteúdo.">
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              <Field icon={ArrowUpRight} label="Visitas ao perfil" type="number" value={form.profile_visits} onChange={set("profile_visits")} />
              <Field icon={UserPlus} label="Seguidores gerados" type="number" value={form.followers_gained} onChange={set("followers_gained")} />
              <Field icon={Link2} label="Toques no link da bio" type="number" value={form.bio_link_taps} onChange={set("bio_link_taps")} />
            </div>
          </FormSection>
          </div>
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-0 z-20 border-t border-border bg-background/95 p-2.5 pb-[calc(env(safe-area-inset-bottom)+10px)] backdrop-blur-xl sm:p-4">
        <div className="mx-auto grid max-w-5xl grid-cols-2 gap-2 sm:flex sm:justify-end">
          <button type="button" onClick={() => activeStep > 1 ? setActiveStep((step) => step - 1) : onClose()} className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-secondary px-4 text-sm font-bold text-foreground/80 transition hover:text-foreground sm:h-12 sm:min-w-40 sm:rounded-2xl">
            <ChevronLeft className="h-4 w-4 md:hidden" />{activeStep > 1 ? "Anterior" : "Voltar"}
          </button>
          {activeStep < 5 ? (
            <button type="button" onClick={() => setActiveStep((step) => Math.min(5, step + 1))} className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-next-pink px-4 text-sm font-bold text-white shadow-lg shadow-next-pink/10 transition hover:bg-next-pink/90 md:hidden">
              Próximo <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <button type="button" onClick={onSave} disabled={saving} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-next-pink px-4 text-sm font-bold text-white shadow-lg shadow-next-pink/10 transition hover:bg-next-pink/90 disabled:opacity-50 sm:h-12 sm:min-w-56 sm:rounded-2xl"><Save className="h-4 w-4" />{saving ? "Salvando..." : "Salvar"}</button>
          )}
          <button type="button" onClick={onSave} disabled={saving} className="hidden h-12 items-center justify-center gap-2 rounded-2xl bg-next-pink px-5 text-sm font-bold text-white shadow-lg shadow-next-pink/10 transition hover:bg-next-pink/90 disabled:opacity-50 md:inline-flex sm:min-w-56"><Save className="h-4 w-4" />{saving ? "Salvando..." : "Salvar mensuração"}</button>
        </div>
      </div>
    </div>
  </div>;
}

function FormSection({ icon: Icon, title, hint, tone = "pink", children }) {
  const toneClass = tone === "blue" ? "text-sky-400" : tone === "green" ? "text-emerald-400" : tone === "purple" ? "text-violet-400" : "text-next-pink";
  return <section className="rounded-xl border border-border bg-card/70 p-2.5 sm:rounded-3xl sm:p-5">
    <div className="mb-2.5 flex items-center justify-between gap-2 sm:mb-4 sm:gap-3">
      <div className="flex min-w-0 items-center gap-2"><Icon className={`h-4 w-4 shrink-0 sm:h-5 sm:w-5 ${toneClass}`} /><h3 className="truncate text-[13px] font-black text-foreground sm:text-lg">{title}</h3></div>
      {hint ? <p className="hidden text-xs text-muted-foreground md:block">{hint}</p> : null}
    </div>
    {children}
  </section>;
}

const inputClass = "h-11 w-full min-w-0 rounded-xl border border-border bg-background/70 px-2.5 text-[13px] text-foreground outline-none transition focus:border-next-pink/50 sm:h-14 sm:rounded-2xl sm:px-4 sm:text-base";

function Field({ label, className = "", icon: Icon, helper, ...props }) {
  return <label className={`block min-w-0 ${className}`}>
    <span className="mb-1 block truncate text-[10px] font-bold text-muted-foreground sm:mb-1.5 sm:text-xs">{label}</span>
    <div className="relative min-w-0">
      {Icon ? <Icon className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-foreground/70 sm:left-3 sm:h-5 sm:w-5" /> : null}
      <input {...props} className={`${inputClass} ${Icon ? "pl-8 sm:pl-10" : ""}`} />
    </div>
    {helper ? <span className="mt-1 hidden truncate text-[10px] text-muted-foreground sm:block">{helper}</span> : null}
  </label>;
}

function SelectField({ label, children, ...props }) {
  return <label className="block min-w-0"><span className="mb-1 block truncate text-[10px] font-bold text-muted-foreground sm:mb-1.5 sm:text-xs">{label}</span><select {...props} className={`${inputClass} appearance-auto px-1.5 sm:px-3`}>{children}</select></label>;
}
