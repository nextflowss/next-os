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
  onRetry,
}) {
  const [expanded, setExpanded] = useState(false);
  const briefing = String(ciclo?.briefing_mensal || "").trim();
  const pautas = String(ciclo?.pautas_mes || "").trim();
  const pautasCount = countMonthlyPautas(pautas);
  const ready = !loading && !error && Boolean(plan?.canGenerate) && Boolean(briefing || pautas);
  const pending = plan?.pendingCount || 0;
  const generated = plan?.generated || 0;

  return (
    <section className="mb-3 shrink-0 rounded-xl border border-next-cyan/20 bg-card/90" aria-label="Briefing e pautas do ciclo">
      <div className="flex min-w-0 flex-wrap items-center gap-2 px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-next-cyan/20 bg-next-cyan/10">
            <FileText className="h-4 w-4 text-next-cyan" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-foreground">Briefing e pautas do ciclo</h2>
            <p className="truncate text-[11px] text-muted-foreground">
              {[clienteNome, ciclo?.nome_ciclo].filter(Boolean).join(" · ")}
            </p>
          </div>
        </div>
        <span className={"inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-semibold " +
          (briefing || pautas ? "border-green-500/25 bg-green-500/10 text-green-300" : "border-amber-500/20 text-amber-300")}>
          {briefing || pautas ? <CheckCircle2 className="h-3 w-3" /> : null}
          {loading ? "Carregando ciclo" : briefing || pautas ? "Dados carregados" : "Sem briefing"}
        </span>
        <span className="shrink-0 text-[11px] text-muted-foreground">
          {pautasCount ? String(pautasCount) + " pautas" : "Sem pautas"}
          {loading ? " · conferindo roteiros…" : error ? " · contagem indisponível" :
            plan?.mode === "unknown" ? " · volume não definido" :
              " · " + generated + " gerados · " + pending + " pendentes"}
        </span>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls="cycle-roteiro-preview"
          onClick={() => setExpanded(current => !current)}
          className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg border border-border bg-secondary px-2.5 text-xs font-semibold text-foreground hover:bg-secondary/70"
        >
          {expanded ? "Ocultar dados" : "Ver briefing e pautas"}
          <ChevronDown className={"h-3.5 w-3.5 transition-transform " + (expanded ? "rotate-180" : "")} />
        </button>
        <button
          type="button"
          onClick={onGenerate}
          disabled={!ready || generating}
          aria-label={"Gerar " + pending + " roteiro" + (pending === 1 ? "" : "s") + " do mês"}
          className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-next-pink px-3 text-xs font-bold text-white hover:bg-next-pink/90 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {generating ? "Preparando..." : "Gerar roteiros do mês"}
        </button>
      </div>
      {error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2 text-xs text-red-300">
          <span>Não foi possível conferir o histórico dos roteiros. Os roteiros existentes foram preservados.</span>
          {onRetry ? <button type="button" onClick={onRetry} className="rounded-lg border border-red-400/30 px-2.5 py-1.5 font-semibold text-red-200">Tentar novamente</button> : null}
        </div>
      ) : null}
      {!loading && !error && plan?.needsReconciliation ? (
        <p role="status" className="flex items-start gap-1.5 border-t border-border px-3 py-2 text-xs text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Existem {plan.unlinkedCount} roteiros gerados sem vínculo com os entregáveis. Revise a associação antes de gerar novos e evitar duplicação.
        </p>
      ) : null}
      {!loading && !error && !plan?.needsReconciliation && plan?.mode === "task" && pending === 0 ? (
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
