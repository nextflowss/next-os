
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Building2,
  CheckCircle2,
  CircleDollarSign,
  CreditCard,
  Loader2,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Users,
  WalletCards,
} from "lucide-react";
import { tenantService } from "@/services/tenants/tenant.service";
import { useAuth } from "@/lib/AuthContext";
import { SaaSRequestsQueue } from "@/features/os/saas/SaaSRequestsQueue";

const PLAN_LABELS = { start: "Start", business: "Business", pro: "Pro", pro_max: "Pro Max" };
const STATUS_LABELS = {
  ativa: "Ativa",
  inadimplente: "Inadimplente",
  cancelada: "Cancelada",
  checkout_criado: "Checkout",
  incompleta: "Incompleta",
  erro: "Erro",
};

function currentMonthKey() {
  const now = new Date();
  return now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0");
}

function money(cents) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  }).format(Number(cents || 0) / 100);
}

function monthLabel(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})$/);
  if (!match) return value || "—";
  const date = new Date(Number(match[1]), Number(match[2]) - 1, 1);
  const label = date.toLocaleDateString("pt-BR", { month: "short", year: "2-digit" }).replace(".", "");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function dateLabel(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("pt-BR");
}

function MetricCard({ icon: Icon, label, value, help, tone = "default" }) {
  const toneClass = tone === "danger"
    ? "border-red-500/20 bg-red-500/[0.05]"
    : tone === "success"
      ? "border-emerald-500/20 bg-emerald-500/[0.05]"
      : tone === "warning"
        ? "border-amber-500/20 bg-amber-500/[0.05]"
        : "border-border bg-card";
  const iconClass = tone === "danger"
    ? "text-red-300 bg-red-500/10"
    : tone === "success"
      ? "text-emerald-300 bg-emerald-500/10"
      : tone === "warning"
        ? "text-amber-300 bg-amber-500/10"
        : "text-next-cyan bg-next-cyan/10";

  return (
    <div className={"rounded-2xl border p-4 sm:p-5 " + toneClass}>
      <div className={"flex h-9 w-9 items-center justify-center rounded-xl " + iconClass}><Icon className="h-4 w-4" /></div>
      <p className="mt-4 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-black text-foreground">{value}</p>
      {help ? <p className="mt-1 text-xs leading-5 text-muted-foreground">{help}</p> : null}
    </div>
  );
}

function Section({ title, description, children, action = null }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-bold text-foreground">{title}</h2>
          {description ? <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function Bar({ value, max, danger = false }) {
  const width = max > 0 ? Math.max(value > 0 ? 5 : 0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="h-2 overflow-hidden rounded-full bg-secondary">
      <div className={"h-full rounded-full " + (danger ? "bg-red-400" : "bg-next-pink")} style={{ width: String(width) + "%" }} />
    </div>
  );
}

export default function OSSaaSDashboard() {
  const { isPlatformAdmin } = useAuth();
  const [month, setMonth] = useState(currentMonthKey);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = async (background = false) => {
    if (background) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const result = await tenantService.dashboard(month);
      setData(result?.dashboard || null);
    } catch (caught) {
      setError(caught?.message || "Não foi possível carregar o dashboard SaaS.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (isPlatformAdmin) void load(false);
  }, [isPlatformAdmin, month]);

  const planMax = useMemo(
    () => Math.max(1, ...(data?.planDistribution || []).map((item) => Number(item.total || 0))),
    [data],
  );

  if (!isPlatformAdmin) {
    return <div className="os-page"><div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">Esta área é exclusiva do Super Admin da plataforma.</div></div>;
  }

  if (loading && !data) {
    return <div className="os-page"><div className="flex min-h-72 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando indicadores SaaS...</div></div>;
  }

  if (error && !data) {
    return (
      <div className="os-page">
        <div className="rounded-2xl border border-red-500/20 bg-red-500/[0.05] p-6">
          <p className="font-bold text-foreground">Não foi possível carregar o dashboard SaaS.</p>
          <p className="mt-1 text-sm text-muted-foreground">{error}</p>
          <button type="button" onClick={() => void load(false)} className="mt-4 inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold"><RefreshCw className="h-4 w-4" /> Tentar novamente</button>
        </div>
      </div>
    );
  }

  const financial = data?.financial || {};
  const subscriptions = data?.subscriptions || {};
  const workspaces = data?.workspaces || {};
  const onboarding = data?.onboarding || {};
  const dunning = data?.dunning || {};

  return (
    <div className="os-page space-y-5">
      <div className="os-page-header flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex items-center gap-2 text-next-cyan"><WalletCards className="h-5 w-5" /><span className="text-xs font-bold uppercase tracking-[0.16em]">Plataforma</span></div>
          <h1 className="mt-2 text-2xl font-black text-foreground sm:text-3xl">Dashboard SaaS</h1>
          <p className="mt-1 text-sm text-muted-foreground">Receita recorrente, assinaturas e saúde dos workspaces do Next OS.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} className="h-10 rounded-xl border border-border bg-card px-3 text-sm font-semibold text-foreground" aria-label="Competência do dashboard SaaS" />
          <button type="button" onClick={() => void load(true)} disabled={refreshing} className="inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-card px-3 text-sm font-semibold disabled:opacity-50">
            <RefreshCw className={"h-4 w-4 " + (refreshing ? "animate-spin" : "")} /> Atualizar
          </button>
          <Link to="/os/config/empresas" className="inline-flex h-10 items-center rounded-xl bg-next-pink px-4 text-sm font-bold text-white">Empresas</Link>
        </div>
      </div>

      {data?.scopePartial ? (
        <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.06] p-3 text-xs leading-5 text-amber-200">
          A leitura atingiu o limite operacional de 500 registros. Os indicadores podem estar parciais e devem ser paginados antes de escalar além desse volume.
        </div>
      ) : null}

      {error ? <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.05] p-3 text-xs text-amber-200">{error}</div> : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard icon={CircleDollarSign} label="MRR ativo" value={money(financial.mrrActiveCents)} help={String(subscriptions.active || 0) + " assinatura(s) ativa(s)"} tone="success" />
        <MetricCard icon={TrendingUp} label="ARR projetado" value={money(financial.arrProjectedCents)} help="MRR ativo × 12 meses" />
        <MetricCard icon={ShieldAlert} label="MRR em risco" value={money(financial.mrrAtRiskCents)} help={String(subscriptions.delinquent || 0) + " assinatura(s) inadimplente(s)"} tone={subscriptions.delinquent ? "danger" : "default"} />
        <MetricCard icon={CreditCard} label={"Implantação · " + monthLabel(data?.month)} value={money(financial.setupProvisionedCents)} help="Valor de implantação das assinaturas provisionadas no mês" />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard icon={UserCheck} label="Novas assinaturas" value={subscriptions.newThisMonth || 0} help={"Provisionadas em " + monthLabel(data?.month)} tone="success" />
        <MetricCard icon={TrendingDown} label="Canceladas no mês" value={subscriptions.canceledThisMonth || 0} help={money(financial.lostMrrThisMonthCents) + " de MRR associado"} tone={subscriptions.canceledThisMonth ? "danger" : "default"} />
        <MetricCard icon={Users} label="Churn aproximado" value={Number(subscriptions.churnRatePercent || 0).toLocaleString("pt-BR") + "%"} help="Cancelamentos do mês ÷ base recorrente atual + cancelamentos" tone={subscriptions.churnRatePercent > 5 ? "warning" : "default"} />
        <MetricCard icon={CheckCircle2} label="Cobranças recuperadas" value={subscriptions.recoveredThisMonth || 0} help={money(financial.recoveredMrrCents) + " de MRR recuperado no mês"} tone="success" />
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Section title="Planos" description="Base recorrente atual: ativas + inadimplentes.">
          <div className="space-y-4">
            {(data?.planDistribution || []).map((item) => (
              <div key={item.plan}>
                <div className="mb-1.5 flex items-end justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-foreground">{PLAN_LABELS[item.plan] || item.plan}</p>
                    <p className="text-[11px] text-muted-foreground">{item.active} ativa(s){item.delinquent ? " · " + item.delinquent + " em risco" : ""}</p>
                  </div>
                  <div className="text-right"><p className="text-sm font-bold text-foreground">{item.total}</p><p className="text-[11px] text-muted-foreground">{money(item.mrrActiveCents)} MRR</p></div>
                </div>
                <Bar value={item.total} max={planMax} danger={item.delinquent > 0} />
              </div>
            ))}
          </div>
        </Section>

        <Section title="Workspaces" description="Situação atual das empresas da plataforma.">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl border border-border bg-background/40 p-3"><p className="text-xs text-muted-foreground">Total</p><p className="mt-1 text-2xl font-black">{workspaces.total || 0}</p></div>
            <div className="rounded-xl border border-emerald-500/15 bg-emerald-500/[0.04] p-3"><p className="text-xs text-muted-foreground">Ativos</p><p className="mt-1 text-2xl font-black">{workspaces.active || 0}</p></div>
            <div className="rounded-xl border border-amber-500/15 bg-amber-500/[0.04] p-3"><p className="text-xs text-muted-foreground">Suspensos</p><p className="mt-1 text-2xl font-black">{workspaces.suspended || 0}</p></div>
            <div className="rounded-xl border border-border bg-background/40 p-3"><p className="text-xs text-muted-foreground">Cancelados</p><p className="mt-1 text-2xl font-black">{workspaces.canceled || 0}</p></div>
          </div>
          <p className="mt-3 text-[11px] leading-5 text-muted-foreground">{workspaces.suspendedBilling || 0} por inadimplência · {workspaces.suspendedAdministrative || 0} por suspensão administrativa.</p>
        </Section>

        <Section title="Onboarding" description="Acompanhamento da ativação dos novos assinantes.">
          <div className="space-y-3">
            {[
              ["Concluídos", onboarding.completed || 0, "text-emerald-300"],
              ["Pendentes", onboarding.pending || 0, "text-amber-300"],
              ["Pulados", onboarding.skipped || 0, "text-muted-foreground"],
              ["Legados", onboarding.legacy || 0, "text-muted-foreground"],
            ].map(([label, value, className]) => (
              <div key={label} className="flex items-center justify-between rounded-xl border border-border bg-background/40 px-3 py-2.5">
                <span className="text-xs text-muted-foreground">{label}</span><strong className={"text-sm " + className}>{value}</strong>
              </div>
            ))}
          </div>
        </Section>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Section title="Régua de inadimplência" description="Assinaturas que ainda estão dentro ou após o período de recuperação.">
          <div className="grid grid-cols-4 gap-2">
            {["d0", "d3", "d5", "d7"].map((stage) => (
              <div key={stage} className={"rounded-xl border p-3 text-center " + (stage === "d7" ? "border-red-500/20 bg-red-500/[0.05]" : "border-border bg-background/40")}>
                <p className="text-[10px] font-semibold uppercase text-muted-foreground">{stage.toUpperCase()}</p>
                <p className="mt-1 text-2xl font-black text-foreground">{dunning[stage] || 0}</p>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">MRR em risco total: <strong className="text-foreground">{money(financial.mrrAtRiskCents)}</strong>.</p>
        </Section>

        <Section title="Status das assinaturas" description="Fotografia atual dos registros de assinatura.">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {(subscriptions.byStatus || []).map((item) => (
              <div key={item.status} className="rounded-xl border border-border bg-background/40 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{STATUS_LABELS[item.status] || item.status}</p>
                <p className="mt-1 text-xl font-black">{item.count}</p>
              </div>
            ))}
          </div>
        </Section>
      </div>

      <Section title="Movimento dos últimos 6 meses" description="Entradas, cancelamentos e recuperações por competência. Não representa MRR histórico.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-xs">
            <thead><tr className="border-b border-border text-muted-foreground"><th className="px-2 py-2 font-semibold">Mês</th><th className="px-2 py-2 font-semibold">Novas</th><th className="px-2 py-2 font-semibold">Canceladas</th><th className="px-2 py-2 font-semibold">Recuperadas</th><th className="px-2 py-2 text-right font-semibold">Implantação provisionada</th></tr></thead>
            <tbody>
              {(data?.activity || []).map((item) => (
                <tr key={item.month} className="border-b border-border/60 last:border-0">
                  <td className="px-2 py-3 font-semibold text-foreground">{monthLabel(item.month)}</td>
                  <td className="px-2 py-3 text-emerald-300">{item.newSubscriptions}</td>
                  <td className="px-2 py-3 text-red-300">{item.canceledSubscriptions}</td>
                  <td className="px-2 py-3 text-next-cyan">{item.recoveredSubscriptions}</td>
                  <td className="px-2 py-3 text-right font-semibold text-foreground">{money(item.setupProvisionedCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <SaaSRequestsQueue />

      <Section
        title="Empresas que exigem atenção"
        description="Prioridade: suspensões, inadimplência, erros de assinatura e onboarding pendente."
        action={<Link to="/os/config/empresas" className="text-xs font-semibold text-next-pink hover:underline">Gerenciar empresas →</Link>}
      >
        {(data?.attention || []).length === 0 ? (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/15 bg-emerald-500/[0.04] p-4 text-sm text-emerald-300"><CheckCircle2 className="h-4 w-4" /> Nenhuma empresa exige atenção agora.</div>
        ) : (
          <div className="space-y-2">
            {(data?.attention || []).map((item) => (
              <article key={item.key} className="rounded-xl border border-border bg-background/40 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Building2 className="h-4 w-4 text-next-pink" />
                      <h3 className="font-bold text-foreground">{item.companyName || "Workspace sem nome"}</h3>
                      <span className="rounded-full border border-border px-2 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">{PLAN_LABELS[item.plan] || item.plan || "—"}</span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">{(item.reasons || []).map((reason) => <span key={reason} className="rounded-full border border-amber-500/20 bg-amber-500/[0.05] px-2 py-1 text-[10px] font-semibold text-amber-200">{reason}</span>)}</div>
                    {item.delinquentSince ? <p className="mt-2 text-[11px] text-muted-foreground">Inadimplente desde {dateLabel(item.delinquentSince)}{item.recoveryStage ? " · " + String(item.recoveryStage).toUpperCase() : ""}</p> : null}
                  </div>
                  <div className="text-left sm:text-right"><p className="text-xs text-muted-foreground">MRR</p><p className="mt-0.5 font-bold text-foreground">{money(item.monthlyCents)}</p></div>
                </div>
              </article>
            ))}
          </div>
        )}
      </Section>

      <p className="pb-2 text-[10px] text-muted-foreground">Atualizado em {data?.generatedAt ? new Date(data.generatedAt).toLocaleString("pt-BR") : "—"}. MRR considera apenas assinaturas ativas; inadimplência aparece separadamente como MRR em risco.</p>
    </div>
  );
}
