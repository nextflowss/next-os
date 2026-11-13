import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AlertTriangle, CheckCircle2, ChevronDown, FileText, Loader2, Sparkles } from "lucide-react";
import { countMonthlyPautas } from "./monthlyRoteiroPlan";
import { cyclePeriodDisplay } from "@/services/contratos/contract-cycle-period";

const markdownParts = {
  h1: ({ children }) => <h4 className="mb-2 mt-3 text-sm font-bold text-foreground">{children}</h4>,
  h2: ({ children }) => <h4 className="mb-2 mt-3 text-sm font-bold text-foreground">{children}</h4>,
  h3: ({ children }) => <h5 className="mb-1.5 mt-2 text-xs font-bold text-foreground">{children}</h5>,
  p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="mb-2 ml-3 list-disc space-y-1">{children}</ul>,
  ol: ({ children }) => <ol className="mb-2 ml-3 list-decimal space-y-1">{children}</ol>,
  li: ({ children }) => <li>{children}</li>,
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  blockquote: ({ children }) => <blockquote className="my-2 border-l-2 border-next-cyan/40 pl-2 italic">{children}</blockquote>,
};

function ContentPreview({ text, empty }) {
  return text
    ? <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownParts}>{text}</ReactMarkdown>
    : <p>{empty}</p>;
}

export function CycleRoteiroContextPanel({
  ciclo,
  clienteNome = "",
  plan,
  loading = false,
  error = "",
  generating = false,
  onGenerate,
  onContinueConversation,
  onRetry,
  embedded = false,
  showCompletedAction = true,
}) {
  const [expanded, setExpanded] = useState(false);
  const briefing = String(ciclo?.briefing_mensal || "").trim();
  const pautas = String(ciclo?.pautas_mes || "").trim();
  const unavailable = !ciclo && !loading;
  const pautasCount = unavailable ? null : countMonthlyPautas(pautas);
  const ready = !loading && !error && !unavailable && Boolean(plan?.canGenerate);
  const pending = plan?.pendingCount || 0;
  const generated = plan?.generated || 0;
  const cyclePeriod = cyclePeriodDisplay(ciclo, {}, "numeric") || String(ciclo?.nome_ciclo || "");
  const countsAvailable = !loading && !error && !unavailable && plan?.mode !== "unknown";
  const completed = countsAvailable && pending === 0 && generated > 0 && !plan?.needsReconciliation;
  const contextState = loading
    ? "Carregando"
    : unavailable || error && !briefing && !pautas
      ? "Dados indisponíveis"
      : briefing || pautas ? "Contexto pronto" : "Sem briefing · opcional";
  const summary = countsAvailable
    ? completed
      ? `${generated} roteiros`
      : `${pautasCount ?? "—"} pautas · ${generated} gerados · ${pending} pendentes`
    : "";

  return (
    <section
      className={
        embedded
          ? "os-roteiros-context min-w-0 flex-1"
          : "os-roteiros-context mb-1.5 shrink-0 overflow-hidden rounded-xl border border-next-cyan/20 bg-card/90"
      }
      aria-label="Briefing e pautas do ciclo"
    >
      <div className={embedded
        ? "flex min-w-0 flex-wrap items-center gap-2 px-1 py-0.5"
        : "flex min-w-0 flex-wrap items-center gap-2 p-2.5 sm:px-3 sm:py-2.5"}>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-next-cyan/20 bg-next-cyan/10">
          <FileText className="h-4 w-4 text-next-cyan" />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <h2 className="shrink-0 text-[11px] font-bold text-foreground sm:text-xs">Planejamento</h2>
            {completed ? (
              <span className="hidden rounded-full border border-green-500/20 bg-green-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-green-300 sm:inline-flex">
                {summary}
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
            <span className="font-semibold text-foreground/90">{clienteNome || "Cliente"}</span>
            {cyclePeriod ? ` · ${cyclePeriod}` : ""}
            {!completed && summary ? ` · ${summary}` : ""}
          </p>
        </div>

        {!completed ? (
          <span className={"hidden shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-[9px] font-semibold lg:inline-flex " +
            (briefing || pautas ? "border-green-500/20 bg-green-500/10 text-green-300" : "border-amber-500/20 text-amber-300")}>
            {briefing || pautas ? <CheckCircle2 className="h-3 w-3" /> : null}
            {contextState}
          </span>
        ) : null}

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls="cycle-roteiro-preview"
            aria-label={expanded ? "Ocultar contexto do ciclo" : "Ver contexto do ciclo"}
            onClick={() => setExpanded((current) => !current)}
            className="inline-flex min-h-8 items-center justify-center gap-1 rounded-lg border border-border bg-secondary px-2.5 text-[10px] font-semibold text-foreground hover:bg-secondary/70"
          >
            <span>{expanded ? "Ocultar" : "Contexto"}</span>
            <ChevronDown className={"h-3.5 w-3.5 shrink-0 transition-transform " + (expanded ? "rotate-180" : "")} />
          </button>

          {!completed ? (
            <button
              type="button"
              onClick={onGenerate}
              disabled={!ready || generating}
              aria-label={"Gerar " + pending + " roteiro" + (pending === 1 ? "" : "s") + " do mês"}
              className="inline-flex min-h-8 items-center justify-center gap-1 rounded-lg bg-next-pink px-2.5 text-[10px] font-bold text-white hover:bg-next-pink/90 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              <span>{generating ? "Preparando..." : "Gerar"}</span>
            </button>
          ) : showCompletedAction ? (
            <button
              type="button"
              onClick={onContinueConversation}
              className="inline-flex min-h-8 items-center justify-center rounded-lg bg-next-pink px-2.5 text-[10px] font-bold text-white"
              aria-label="Conversar e ajustar"
            >
              Ajustar
            </button>
          ) : null}
        </div>

        <span className="sr-only">
          {pautasCount ?? "quantidade indisponível"} pautas; {loading ? "conferindo roteiros" : error || unavailable ? "contagem indisponível" :
            plan?.mode === "unknown" ? "volume não definido" : "gerados: " + generated + "; pendentes: " + pending}
        </span>
      </div>

      {error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2 text-xs text-red-300">
          <span>{error.includes("histórico") ? "Não foi possível conferir o histórico dos roteiros."
            : "Não foi possível consultar todos os dados do ciclo."} O histórico e as pautas salvas foram preservados.</span>
          {onRetry ? <button type="button" onClick={onRetry} className="rounded-lg border border-red-400/30 px-2.5 py-1.5 font-semibold text-red-200">Tentar novamente</button> : null}
        </div>
      ) : null}

      {!loading && !error && plan?.needsReconciliation ? (
        <p role="status" className="flex items-start gap-1.5 border-t border-border px-3 py-2 text-xs text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Existem {plan.unlinkedCount} roteiros gerados sem vínculo com os entregáveis. Revise a associação antes de gerar novos e evitar duplicação.
        </p>
      ) : null}

      {!completed && !loading && !error && !plan?.needsReconciliation && plan?.mode === "task" && pending === 0 ? (
        <p role="status" className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
          Todos os {plan.total} roteiros previstos na tarefa deste ciclo já constam no histórico. Use a conversa existente para revisar.
        </p>
      ) : null}

      {!loading && !error && plan?.mode === "unknown" ? (
        <p role="status" className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
          Não há entregáveis de vídeo nem quantidade definida na tarefa de roteiros.
        </p>
      ) : null}

      {expanded ? (
        <div id="cycle-roteiro-preview" className="grid max-h-[36dvh] min-w-0 gap-3 overflow-y-auto border-t border-border p-3 sm:max-h-[42dvh] sm:grid-cols-2 sm:p-4">
          <div className="min-w-0">
            <h3 className="mb-2 text-xs font-bold text-foreground">Briefing mensal</h3>
            <div className="max-h-[24dvh] overflow-y-auto break-words rounded-lg border border-border bg-secondary/40 p-3 text-xs leading-relaxed text-foreground/85">
              <ContentPreview text={briefing} empty="O briefing ainda não foi salvo neste ciclo." />
            </div>
          </div>
          <div className="min-w-0">
            <h3 className="mb-2 text-xs font-bold text-foreground">Pautas e planejamento</h3>
            <div className="max-h-[24dvh] overflow-y-auto break-words rounded-lg border border-border bg-secondary/40 p-3 text-xs leading-relaxed text-foreground/85">
              <ContentPreview text={pautas} empty="O planejamento de pautas ainda não foi salvo neste ciclo." />
            </div>
            {plan?.pendingPieces?.length > 0 ? (
              <div className="mt-2 rounded-lg border border-next-cyan/20 bg-next-cyan/5 p-2.5 text-xs text-foreground">
                <strong>Entregáveis ainda sem roteiro ({plan.pendingPieces.length})</strong>
                <ul className="mt-1 space-y-0.5 text-muted-foreground">
                  {plan.pendingPieces.map((piece) => <li key={piece.id}>• {piece.nome_peca || piece.tema_titulo || "Vídeo"}</li>)}
                </ul>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
