import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowLeft, CalendarDays, CheckCircle2, CreditCard, ExternalLink, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { billingService } from "@/services/billing/billing.service";
import { useAuth } from "@/lib/AuthContext";

const PLAN_LABELS = { start: "Start", business: "Business", pro: "Pro", pro_max: "Pro Max", interno: "Interno" };

const STATUS = {
  checkout_criado: { label: "Checkout iniciado", className: "border-amber-500/25 bg-amber-500/10 text-amber-300" },
  ativa: { label: "Ativa", className: "border-emerald-500/25 bg-emerald-500/10 text-emerald-300" },
  inadimplente: { label: "Pagamento pendente", className: "border-red-500/25 bg-red-500/10 text-red-300" },
  cancelada: { label: "Cancelada", className: "border-red-500/25 bg-red-500/10 text-red-300" },
  incompleta: { label: "Configuração incompleta", className: "border-amber-500/25 bg-amber-500/10 text-amber-300" },
  erro: { label: "Atenção necessária", className: "border-red-500/25 bg-red-500/10 text-red-300" },
  interno: { label: "Workspace interno", className: "border-next-cyan/25 bg-next-cyan/10 text-next-cyan" },
  nao_vinculada: { label: "Cobrança não vinculada", className: "border-border bg-secondary text-muted-foreground" },
};

function formatMoney(cents) {
  if (!Number(cents)) return "—";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(cents) / 100);
}

function formatDate(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("pt-BR");
}

function daysUntil(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  return Math.max(0, Math.ceil((date.getTime() - Date.now()) / 86400000));
}

export function SubscriptionPanel() {
  const { billingRecoveryOnly, refreshAccess } = useAuth();
  const [subscription, setSubscription] = useState(null);
  const [loading, setLoading] = useState(true);
  const [openingPortal, setOpeningPortal] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const result = await billingService.getSubscription();
      setSubscription(result);
      if (billingRecoveryOnly && result?.status === "ativa") await refreshAccess?.();
    } catch (caught) {
      setError(caught?.message || "Não foi possível carregar a assinatura.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const openPortal = async () => {
    if (openingPortal) return;
    setOpeningPortal(true);
    try {
      const result = await billingService.createPortalSession();
      if (!result?.url) throw new Error("O Stripe não retornou a área de cobrança.");
      window.location.assign(result.url);
    } catch (caught) {
      toast.error(caught?.message || "Não foi possível abrir a área de cobrança.");
      setOpeningPortal(false);
    }
  };

  if (loading) {
    return <div className="os-page"><div className="flex min-h-64 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando assinatura...</div></div>;
  }

  if (error) {
    return (
      <div className="os-page">
        <Link to="/os/config" className="mb-5 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" /> Configurações</Link>
        <div className="rounded-2xl border border-red-500/20 bg-red-500/10 p-6">
          <div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 h-5 w-5 text-red-300" /><div><h1 className="font-bold text-foreground">Não foi possível carregar a assinatura</h1><p className="mt-1 text-sm text-muted-foreground">{error}</p><button type="button" onClick={() => void load()} className="mt-4 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground">Tentar novamente</button></div></div>
        </div>
      </div>
    );
  }

  const status = STATUS[subscription?.status] || STATUS.nao_vinculada;
  const planLabel = PLAN_LABELS[subscription?.plano] || subscription?.plano || "—";
  const delinquent = subscription?.status === "inadimplente";
  const remainingGraceDays = daysUntil(subscription?.graceEndsAt);
  const recoveryMode = billingRecoveryOnly || subscription?.billingRecoveryOnly === true;

  return (
    <div className="os-page">
      {!recoveryMode ? <Link to="/os/config" className="mb-5 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" /> Configurações</Link> : null}

      <div className="os-page-header mb-6">
        <h1 className="text-2xl font-black text-foreground sm:text-3xl">Minha assinatura</h1>
        <p className="mt-1 text-sm text-muted-foreground">{subscription?.empresaNome ? `${subscription.empresaNome} · ` : ""}Plano e cobrança do Next OS.</p>
      </div>

      {delinquent ? (
        <div className="mb-5 rounded-2xl border border-red-500/25 bg-red-500/[0.07] p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-300" />
              <div>
                <h2 className="font-bold text-foreground">{recoveryMode ? "Workspace suspenso por pagamento pendente" : "Pagamento pendente"}</h2>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">
                  {recoveryMode
                    ? "O uso do Next OS está temporariamente suspenso. Regularize a cobrança abaixo; assim que o Stripe confirmar o pagamento, o workspace será reativado automaticamente."
                    : remainingGraceDays === null
                      ? "Não conseguimos confirmar a mensalidade. Regularize a cobrança para evitar a suspensão do workspace."
                      : remainingGraceDays > 0
                        ? `O pagamento ainda não foi confirmado. Restam ${remainingGraceDays} dia(s) do período de regularização antes da suspensão automática.`
                        : "O período de regularização terminou e a suspensão automática poderá ser aplicada a qualquer momento."}
                </p>
                {subscription?.delinquentSince ? <p className="mt-2 text-xs text-red-200">Pendente desde {formatDate(subscription.delinquentSince)} · etapa {String(subscription.recoveryStage || "d0").toUpperCase()}</p> : null}
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              {subscription?.hostedInvoiceUrl ? (
                <button type="button" onClick={() => window.location.assign(subscription.hostedInvoiceUrl)} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-bold text-white">
                  Regularizar agora
                </button>
              ) : null}
              <button type="button" onClick={() => void load()} disabled={loading} className="rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground disabled:opacity-50">
                Verificar pagamento
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Plano atual</p>
          <p className="mt-2 text-2xl font-black text-foreground">{planLabel}</p>
          <p className="mt-1 text-sm text-muted-foreground">{subscription?.valorMensalCentavos ? `${formatMoney(subscription.valorMensalCentavos)} / mês` : subscription?.billingSource === "interno" ? "Plano interno da plataforma" : "Valor não vinculado ao Stripe"}</p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Status</p>
          <span className={`mt-3 inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${status.className}`}>{status.label}</span>
          {subscription?.cancelAtPeriodEnd ? <p className="mt-3 text-xs leading-5 text-amber-300">Cancelamento solicitado para o fim do período atual.</p> : null}
        </div>

        <div className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-2 text-muted-foreground"><CalendarDays className="h-4 w-4" /><p className="text-[10px] font-semibold uppercase tracking-wider">Próximo período</p></div>
          <p className="mt-2 text-xl font-black text-foreground">{formatDate(subscription?.currentPeriodEnd)}</p>
          <p className="mt-1 text-xs text-muted-foreground">Data informada pela assinatura Stripe.</p>
        </div>
      </div>

      <div className="mt-5 rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-next-pink/10 text-next-pink"><CreditCard className="h-5 w-5" /></div>
            <div>
              <h2 className="font-bold text-foreground">Cobrança e pagamento</h2>
              <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
                {subscription?.billingAvailable
                  ? "Atualize o cartão, consulte cobranças e gerencie o cancelamento no portal seguro do Stripe."
                  : subscription?.billingSource === "interno"
                    ? "Este workspace é o ambiente interno da plataforma e não possui cobrança Stripe."
                    : "Este workspace ainda não possui uma assinatura Stripe vinculada. Nenhuma cobrança será criada por esta tela."}
              </p>
            </div>
          </div>

          {subscription?.billingAvailable ? (
            <button type="button" onClick={() => void openPortal()} disabled={openingPortal} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-next-pink px-4 py-3 text-sm font-bold text-white disabled:opacity-50">
              {openingPortal ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />}
              {openingPortal ? "Abrindo..." : "Gerenciar no Stripe"}
            </button>
          ) : null}
        </div>

        <div className="mt-5 flex items-start gap-2 rounded-xl border border-next-cyan/15 bg-next-cyan/[0.05] p-3 text-xs leading-5 text-muted-foreground">
          {subscription?.billingAvailable ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-next-cyan" /> : <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-next-cyan" />}
          O Next OS não recebe nem exibe o número completo do cartão. Alterações de pagamento são feitas diretamente no Stripe.
        </div>
      </div>
    </div>
  );
}

export default SubscriptionPanel;
