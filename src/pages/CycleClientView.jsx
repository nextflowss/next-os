import { useQuery } from "@tanstack/react-query";
import { ExternalLink, FolderOpen, Layers3, ListChecks } from "lucide-react";
import { useParams } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
import { formatDateBR } from "@/lib/date-format";

const STATUS_CLASS = {
  aprovado: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
  publicado: "border-next-cyan/20 bg-next-cyan/10 text-next-cyan",
  aguardando_aprovacao: "border-amber-400/20 bg-amber-400/10 text-amber-300",
  revisao_interna: "border-violet-400/20 bg-violet-400/10 text-violet-300",
  producao: "border-next-pink/20 bg-next-pink/10 text-next-pink",
};

function humanMonth(value) {
  const [year, month] = String(value || "").split("-");
  if (!year || !month) return value || "";
  const date = new Date(Number(year), Number(month) - 1, 1);
  return date.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
}

export default function CycleClientView() {
  const { token } = useParams();
  const query = useQuery({
    queryKey: ["cycle-client-view", token],
    enabled: Boolean(token),
    queryFn: async () => unwrapBase44FunctionResponse(await base44.functions.invoke("cycleShare", { operation: "public_view", token })),
    staleTime: 15_000,
    retry: 1,
  });

  if (query.isLoading) {
    return <div className="flex min-h-screen items-center justify-center bg-background"><div className="h-8 w-8 animate-spin rounded-full border-4 border-border border-t-next-pink" /></div>;
  }

  if (query.error || !query.data?.cycle) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
        <div className="w-full max-w-lg rounded-3xl border border-border bg-card p-8 text-center">
          <h1 className="text-xl font-black">Acompanhamento indisponível</h1>
          <p className="mt-2 text-sm text-muted-foreground">O link pode ter sido revogado, expirado ou o ciclo não está mais disponível.</p>
        </div>
      </div>
    );
  }

  const { cycle, metrics, deliverables = [] } = query.data;
  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <div className="mx-auto max-w-5xl">
        <header className="mb-6">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-next-pink">Next Flows · acompanhamento</p>
          <h1 className="mt-2 text-2xl font-black sm:text-3xl">{cycle.clientName}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{cycle.planName || cycle.name} · {humanMonth(cycle.month)}</p>
        </header>

        <section className="rounded-3xl border border-border bg-card p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-black">{cycle.name}</h2>
              <p className="mt-1 text-sm text-muted-foreground">Prazo do ciclo: {formatDateBR(cycle.dueDate)}</p>
            </div>
            <span className="rounded-full border border-next-cyan/20 bg-next-cyan/10 px-3 py-1 text-xs font-semibold text-next-cyan">{cycle.status}</span>
          </div>

          <div className="mt-6">
            <div className="mb-2 flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Progresso do mês</span>
              <strong>{cycle.progress}%</strong>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-foreground/10">
              <div className="h-full rounded-full bg-gradient-to-r from-next-pink to-next-cyan" style={{ width: `${cycle.progress}%` }} />
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-border bg-background/40 p-4">
              <div className="flex items-center gap-2 text-sm text-muted-foreground"><ListChecks className="h-4 w-4 text-next-cyan" /> Etapas concluídas</div>
              <p className="mt-2 text-2xl font-black">{metrics.tasksCompleted}/{metrics.tasksTotal}</p>
            </div>
            <div className="rounded-2xl border border-border bg-background/40 p-4">
              <div className="flex items-center gap-2 text-sm text-muted-foreground"><Layers3 className="h-4 w-4 text-next-purple" /> Entregáveis concluídos</div>
              <p className="mt-2 text-2xl font-black">{metrics.deliverablesCompleted}/{metrics.deliverablesTotal}</p>
            </div>
          </div>

          {cycle.deliverablesFolderUrl ? (
            <a href={cycle.deliverablesFolderUrl} target="_blank" rel="noreferrer" className="mt-5 inline-flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white hover:bg-next-pink/90">
              <FolderOpen className="h-4 w-4" /> Abrir entregáveis do mês <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : null}
        </section>

        <section className="mt-6">
          <div className="mb-3 flex items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-black">Entregáveis</h2>
              <p className="text-sm text-muted-foreground">Acompanhe cada criativo individualmente.</p>
            </div>
            <span className="text-xs text-muted-foreground">{deliverables.length} item(ns)</span>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {deliverables.map((item) => (
              <article key={item.id} className="rounded-2xl border border-border bg-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-bold">{item.name}</h3>
                    {item.title ? <p className="mt-1 text-sm text-muted-foreground">{item.title}</p> : null}
                  </div>
                  <span className={`shrink-0 rounded-full border px-2 py-1 text-[10px] font-semibold ${STATUS_CLASS[item.statusKey] || "border-border text-muted-foreground"}`}>{item.status}</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  {item.channel ? <span>{item.channel}</span> : null}
                  {item.publicationDate ? <span>{item.statusKey === "publicado" ? "Publicado" : "Previsto"}: {formatDateBR(item.publicationDate)}</span> : null}
                </div>
                {item.finalUrl ? (
                  <a href={item.finalUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-next-cyan hover:underline">
                    Ver arquivo final <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : null}
              </article>
            ))}
          </div>
        </section>

        <footer className="py-8 text-center text-xs text-muted-foreground">Atualizado automaticamente pelo Next OS.</footer>
      </div>
    </main>
  );
}
