import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  BriefcaseBusiness,
  Building2,
  Check,
  CheckCircle2,
  Circle,
  Cloud,
  Loader2,
  MessageCircle,
  RefreshCw,
  Rocket,
  Share2,
  SkipForward,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { onboardingService } from "@/services/onboarding/onboarding.service";
import { useAuth } from "@/lib/AuthContext";

const ICONS = {
  empresa: Building2,
  catalogo: BriefcaseBusiness,
  equipe: Users,
  google: Cloud,
  whatsapp: MessageCircle,
  meta: Share2,
  cliente: UserPlus,
};

function statusLabel(status) {
  if (status === "concluido") return "Onboarding concluído";
  if (status === "ignorado") return "Onboarding pulado";
  if (status === "pendente") return "Configuração inicial";
  if (status === "nao_aplicavel") return "Workspace interno";
  return "Checklist de configuração";
}

function StepCard({ step }) {
  const Icon = ICONS[step.id] || Circle;
  return (
    <div className={`rounded-2xl border p-4 transition sm:p-5 ${step.completed ? "border-emerald-500/20 bg-emerald-500/[0.04]" : "border-border bg-card"}`}>
      <div className="flex items-start gap-3">
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${step.completed ? "bg-emerald-500/10 text-emerald-400" : "bg-secondary text-muted-foreground"}`}>
          {step.completed ? <CheckCircle2 className="h-5 w-5" /> : <Icon className="h-5 w-5" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-bold text-foreground">{step.title}</h2>
            {step.required ? (
              <span className="rounded-full border border-next-pink/20 bg-next-pink/10 px-2 py-0.5 text-[10px] font-semibold text-next-pink">Essencial</span>
            ) : (
              <span className="rounded-full border border-border bg-secondary px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">Recomendado</span>
            )}
            {step.completed ? <span className="text-xs font-semibold text-emerald-400">Concluído</span> : null}
          </div>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{step.description}</p>
          {!step.completed ? (
            <Link to={step.href} className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-next-cyan hover:underline">
              Configurar agora <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function OSOnboarding() {
  const navigate = useNavigate();
  const { isAdmin, empresaNome, refreshAccess } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      setData(await onboardingService.getStatus());
    } catch (error) {
      toast.error(error?.message || "Não foi possível carregar a configuração inicial.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { if (isAdmin) void load(); }, [isAdmin]);

  const requiredMissing = useMemo(
    () => (data?.steps || []).filter((step) => step.required && !step.completed),
    [data],
  );

  const finish = async () => {
    setAction("complete");
    try {
      const result = await onboardingService.complete();
      setData(result);
      await refreshAccess?.();
      toast.success("Onboarding concluído. Seu workspace está pronto.");
      navigate("/os", { replace: true });
    } catch (error) {
      toast.error(error?.message || "Não foi possível concluir o onboarding.");
    } finally {
      setAction("");
    }
  };

  const skip = async () => {
    if (!window.confirm("Pular a configuração inicial agora? Você poderá voltar a este checklist pelas Configurações.")) return;
    setAction("skip");
    try {
      const result = await onboardingService.skip();
      setData(result);
      await refreshAccess?.();
      toast.success("Configuração inicial pulada por agora.");
      navigate("/os", { replace: true });
    } catch (error) {
      toast.error(error?.message || "Não foi possível pular o onboarding.");
    } finally {
      setAction("");
    }
  };

  if (!isAdmin) {
    return <div className="os-page"><div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">Somente o administrador da empresa pode acessar a configuração inicial.</div></div>;
  }

  if (loading && !data) {
    return <div className="os-page"><div className="flex min-h-72 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Preparando seu workspace...</div></div>;
  }

  if (!data) {
    return (
      <div className="os-page">
        <div className="rounded-2xl border border-red-500/20 bg-red-500/5 p-6">
          <p className="font-bold text-foreground">Não foi possível carregar o onboarding.</p>
          <button type="button" onClick={() => void load()} className="mt-4 inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold"><RefreshCw className="h-4 w-4" /> Tentar novamente</button>
        </div>
      </div>
    );
  }

  const summary = data.summary || {};
  const pending = data.status === "pendente";
  const tracked = data.tracked === true;

  return (
    <div className="os-page">
      <div className="rounded-3xl border border-next-cyan/20 bg-gradient-to-br from-next-cyan/[0.08] via-card to-next-pink/[0.05] p-5 sm:p-7">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2 text-next-cyan"><Rocket className="h-5 w-5" /><span className="text-xs font-bold uppercase tracking-[0.16em]">{statusLabel(data.status)}</span></div>
            <h1 className="mt-3 text-2xl font-black text-foreground sm:text-3xl">Prepare o {empresaNome || data.company?.name || "Next OS"} para operar</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">As etapas abaixo usam as configurações reais do seu workspace. O progresso é atualizado conforme você cadastra dados e conecta as integrações.</p>
          </div>
          <div className="min-w-52 rounded-2xl border border-border bg-background/50 p-4">
            <div className="flex items-end justify-between gap-3">
              <div><p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Progresso</p><p className="mt-1 text-3xl font-black text-foreground">{Number(summary.percent || 0)}%</p></div>
              <p className="text-xs font-semibold text-muted-foreground">{summary.completed || 0}/{summary.total || 0}</p>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full bg-next-cyan transition-all" style={{ width: `${Math.min(100, Number(summary.percent || 0))}%` }} /></div>
            <p className="mt-2 text-[11px] leading-5 text-muted-foreground">{summary.requiredCompleted || 0}/{summary.requiredTotal || 0} etapas essenciais concluídas.</p>
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-3 lg:grid-cols-2">
        {(data.steps || []).map((step) => <StepCard key={step.id} step={step} />)}
      </div>

      {tracked ? (
        <div className="mt-6 rounded-2xl border border-border bg-card p-5 sm:p-6">
          {pending && requiredMissing.length ? (
            <div className="mb-4 rounded-xl border border-amber-500/20 bg-amber-500/[0.06] p-3 text-xs leading-5 text-amber-200">
              Para concluir, falta: <strong>{requiredMissing.map((step) => step.title).join(", ")}</strong>. As integrações recomendadas podem ser feitas depois.
            </div>
          ) : null}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-bold text-foreground">{pending ? "Finalize quando o básico estiver pronto" : statusLabel(data.status)}</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{pending ? "O onboarding não bloqueia o uso das telas. Ele organiza apenas a ativação inicial do workspace." : "Você pode continuar usando este checklist para revisar a configuração quando quiser."}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {pending ? (
                <>
                  <button type="button" onClick={() => void skip()} disabled={Boolean(action)} className="inline-flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm font-semibold text-foreground disabled:opacity-50"><SkipForward className="h-4 w-4" /> Pular por agora</button>
                  <button type="button" onClick={() => void finish()} disabled={!summary.canComplete || Boolean(action)} className="inline-flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">
                    {action === "complete" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Concluir onboarding
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => navigate("/os")} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-bold text-white">Ir ao dashboard</button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-6 rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">Este workspace é anterior ao onboarding automático ou é um ambiente interno. O checklist continua disponível para revisão, mas não altera o acesso ao sistema.</div>
      )}
    </div>
  );
}
