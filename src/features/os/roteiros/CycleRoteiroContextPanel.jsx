import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AlertTriangle, CheckCircle2, ChevronDown, FileText, Loader2, Sparkles } from "lucide-react";
import { countMonthlyPautas } from "./monthlyRoteiroPlan";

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
}) {
  const [expanded, setExpanded] = useState(false);
  const briefing = String(ciclo?.briefing_mensal || "").trim();
  const pautas = String(ciclo?.pautas_mes || "").trim();
  const unavailable = !ciclo && !loading;
  const pautasCount = unavailable ? null : countMonthlyPautas(pautas);
  const ready = !loading && !error && !unavailable && Boolean(plan?.canGenerate);
  const pending = plan?.pendingCount || 0;
  const generated = plan?.generated || 0;

  const reference = String(ciclo?.mes_referencia || "");
  const monthMatch = reference.match(/^(\d{4})-(0[1-9]|1[0-2])$/);
  const cycleMonth = monthMatch
    ? new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" })
      .format(new Date(Date.UTC(Number(monthMatch[1]), Number(monthMatch[2]) - 1, 1)))
    : String(ciclo?.nome_ciclo || "");
  const countsAvailable = !loading && !error && !unavailable && plan?.mode !== "unknown";
  const completed = countsAvailable && pending === 0 && generated > 0 && !plan?.needsReconciliation;

  return (
    <section className={"os-roteiros-context mb-2 shrink-0 overflow-hidden rounded-xl border border-next-cyan/20 bg-card/90" + (completed ? " os-roteiros-context--complete" : "")} aria-label="Briefing e pautas do ciclo">
      <div className={completed ? "min-w-0 p-2.5 sm:px-3 sm:py-2.5" : "min-w-0 p-3 sm:p-4"}>
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={("flex shrink-0 items-center justify-center rounded-lg border border-next-cyan/20 bg-next-cyan/10 ") + (completed ? "h-8 w-8" : "h-10 w-10")}>
            <FileText className="h-4 w-4 text-next-cyan" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-xs font-bold text-foreground sm:text-sm">Planejamento do mês</h2>
            <div className={completed ? "mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0" : ""}>
              {clienteNome ? <p className="break-words text-xs font-medium leading-relaxed text-foreground/90">{clienteNome}</p> : null}
              {cycleMonth ? <p className="text-[11px] capitalize text-muted-foreground">{cycleMonth}</p> : null}
            </div>
          </div>
        </div>
        {!completed && <div className="mt-3 flex items-center gap-2">
          <span className={"inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[11px] font-semibold " +
            (briefing || pautas ? "border-green-500/25 bg-green-500/10 text-green-300" : "border-amber-500/20 text-amber-300")}>
            {briefing || pautas ? <CheckCircle2 className="h-3.5 w-3.5" /> : null}
            {loading ? "Carregando ciclo" : unavailable || error && !briefing && !pautas
              ? "Dados indisponíveis" : briefing || pautas ? "Contexto carregado" : "Sem briefing · opcional"}
          </span>
        </div>}
        {!completed && !loading && !error && !unavailable && !briefing && !pautas ? (
          <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
            Você pode gerar normalmente. O briefing e as pautas são referências opcionais e podem ser adicionados depois.
          </p>
        ) : null}
        {completed ? (
          <p role="status" className="mt-1.5 text-[11px] font-semibold text-green-300">
            {generated} roteiros gerados · Continue na conversa para revisar o pacote.
          </p>
        ) : <div className="mt-3 grid grid-cols-3 divide-x divide-border rounded-lg border border-border bg-secondary/30 py-2.5 text-center"
          aria-label="Resumo dos roteiros do mês">
          <div className="min-w-0 px-1.5">
            <p className="text-base font-bold tabular-nums text-foreground">{pautasCount ?? "—"}</p>
            <p className="text-[11px] text-muted-foreground">Pautas</p>
          </div>
          <div className="min-w-0 px-1.5">
            <p className="text-base font-bold tabular-nums text-foreground">{countsAvailable ? generated : "—"}</p>
            <p className="text-[11px] text-muted-foreground">Gerados</p>
          </div>
          <div className="min-w-0 px-1.5">
            <p className="text-base font-bold tabular-nums text-next-cyan">{countsAvailable ? pending : "—"}</p>
            <p className="text-[11px] text-muted-foreground">Pendentes</p>
          </div>
        </div>}
        <span className="sr-only">
          {pautasCount ?? "quantidade indisponível"} pautas; {loading ? "conferindo roteiros" : error || unavailable ? "contagem indisponível" :
            plan?.mode === "unknown" ? "volume não definido" : generated + " gerados · " + pending + " pendentes"}
        </span>
        <div className={(completed ? "mt-2" : "mt-3") + " grid min-w-0 grid-cols-2 gap-2"}>
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls="cycle-roteiro-preview"
            onClick={() => setExpanded(current => !current)}
            className="inline-flex min-h-9 min-w-0 items-center justify-center gap-1.5 rounded-lg border border-border bg-secondary px-2 text-[11px] font-semibold text-foreground hover:bg-secondary/70"
          >
            <span className="min-w-0">{expanded ? "Ocultar contexto" : "Ver contexto do ciclo"}</span>
            <ChevronDown className={"h-3.5 w-3.5 shrink-0 transition-transform " + (expanded ? "rotate-180" : "")} />
          </button>
          {completed ? (
            <button type="button" onClick={onContinueConversation}
              className="inline-flex min-h-9 min-w-0 items-center justify-center rounded-lg bg-next-pink px-2 text-[11px] font-bold text-white">
              Conversar e ajustar
            </button>
          ) : <button
            type="button"
            onClick={onGenerate}
            disabled={!ready || generating}
            aria-label={"Gerar " + pending + " roteiro" + (pending === 1 ? "" : "s") + " do mês"}
            className="inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg bg-next-pink px-2 text-center text-xs font-bold leading-tight text-white hover:bg-next-pink/90 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {generating ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <Sparkles className="h-4 w-4 shrink-0" />}
            <span>{generating ? "Preparando..." : "Gerar roteiros"}</span>
          </button>}
        </div>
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
          Todos os {plan.total} roteiros previstos na tarefa deste ciclo já constam no histórico. Use a conversa existente para revisar, em vez de gerar novamente.
        </p>
      ) : null}
      {!loading && !error && plan?.mode === "unknown" ? (
        <p role="status" className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
          Não há entregáveis de vídeo nem quantidade definida na tarefa de roteiros. Cadastre os entregáveis ou informe a quantidade na tarefa do ciclo.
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
            <h3 className="mb-2 text-xs font-bold text-foreground">Pautas e planejamento do mês</h3>
            <div className="max-h-[24dvh] overflow-y-auto break-words rounded-lg border border-border bg-secondary/40 p-3 text-xs leading-relaxed text-foreground/85">
              <ContentPreview text={pautas} empty="O planejamento de pautas ainda não foi salvo neste ciclo." />
            </div>
            {plan?.pendingPieces?.length > 0 && (
              <div className="mt-2 rounded-lg border border-next-cyan/20 bg-next-cyan/5 p-2.5 text-xs text-foreground">
                <strong>Entregáveis ainda sem roteiro ({plan.pendingPieces.length})</strong>
                <ul className="mt-1 space-y-0.5 text-muted-foreground">
                  {plan.pendingPieces.map(piece => <li key={piece.id}>• {piece.nome_peca || piece.tema_titulo || "Vídeo"}</li>)}
                </ul>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
