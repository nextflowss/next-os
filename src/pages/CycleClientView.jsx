import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, CheckCircle2, ExternalLink, Eye, EyeOff, FolderOpen, Loader2, MapPin, MessageSquareText, Video, WalletCards, X } from "lucide-react";
import { useParams } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
import { formatDateBR } from "@/lib/date-format";
import NextLogo from "@/components/NextLogo";
import { NEXT_OS_WORDMARK } from "@/lib/next-os-brand-assets";

const STATUS_CLASS = {
  aprovado: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
  publicado: "border-next-cyan/20 bg-next-cyan/10 text-next-cyan",
  aguardando_aprovacao: "border-amber-400/20 bg-amber-400/10 text-amber-300",
  producao: "border-next-pink/20 bg-next-pink/10 text-next-pink",
  cancelado: "border-border bg-secondary text-muted-foreground",
};

function humanMonth(value) {
  const [year, month] = String(value || "").split("-");
  if (!year || !month) return value || "";
  const date = new Date(Number(year), Number(month) - 1, 1);
  const monthName = date.toLocaleDateString("pt-BR", { month: "long" });
  return `${monthName} ${year}`;
}

function formatCurrency(value) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(value || 0));
}

function competencyLabel(value) {
  return humanMonth(value || "").replace(/^./, (letter) => letter.toUpperCase());
}

function formatBrazilDocument(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length === 11) {
    return { label: "CPF", value: digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") };
  }
  if (digits.length === 14) {
    return { label: "CNPJ", value: digits.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") };
  }
  return { label: "CNPJ/CPF", value: String(value || "").trim() };
}

function deliverableGroupLabel(item) {
  const type = String(item?.type || "").toLowerCase();
  const name = String(item?.name || "").toLowerCase();
  if (type === "storytelling" || name.includes("storytelling")) return "Storytelling";
  if (type === "reels") return "Reels";
  if (["video_curto", "video_institucional"].includes(type)) return "Vídeos";
  if (type === "carrossel") return "Carrosséis";
  if (type === "arte_estatica") return "Artes estáticas";
  if (type === "stories") return "Stories";
  if (type === "foto") return "Fotos";
  if (type === "criativo_campanha") return "Criativos de campanha";
  return "Outros entregáveis";
}

const GROUP_ORDER = ["Reels", "Storytelling", "Vídeos", "Carrosséis", "Artes estáticas", "Stories", "Fotos", "Criativos de campanha", "Outros entregáveis"];

function compactScheduleTitle(item, clientName = "") {
  const title = String(item?.title || "").trim();
  if (!title) return "";
  const normalized = title.toLocaleLowerCase("pt-BR");
  const client = String(clientName || "").trim().toLocaleLowerCase("pt-BR");
  if (/^grava[cç][aã]o\s*[·\-:]\s*cliente$/i.test(title)) return "";
  if (["gravação", "publicação", "reunião", "visita", "agendamento"].includes(normalized)) return "";
  if (client && normalized === client) return "";
  return title;
}

export default function CycleClientView() {
  const { token } = useParams();
  const [financeVisible, setFinanceVisible] = useState(false);
  const [feedbackPieceId, setFeedbackPieceId] = useState("");
  const [feedbackText, setFeedbackText] = useState("");
  const [actionPieceId, setActionPieceId] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionErrorPieceId, setActionErrorPieceId] = useState("");
  useEffect(() => {
    const previousTitle = document.title;
    return () => { document.title = previousTitle; };
  }, []);

  const query = useQuery({
    queryKey: ["cycle-client-view", token],
    enabled: Boolean(token),
    queryFn: async () => unwrapBase44FunctionResponse(await base44.functions.invoke("cycleShare", { operation: "public_view", token })),
    staleTime: 15_000,
    retry: 1,
  });

  const runClientAction = async (operation, pieceId, comment = "") => {
    setActionPieceId(pieceId);
    setActionError("");
    setActionErrorPieceId("");
    try {
      await unwrapBase44FunctionResponse(await base44.functions.invoke("cycleShare", {
        operation,
        token,
        pieceId,
        ...(comment ? { comment } : {}),
      }));
      setFeedbackPieceId("");
      setFeedbackText("");
      await query.refetch();
    } catch (error) {
      setActionError(error?.message || "Não foi possível concluir esta ação agora.");
      setActionErrorPieceId(pieceId);
    } finally {
      setActionPieceId("");
    }
  };

  if (query.isLoading) {
    return <div className="flex min-h-screen items-center justify-center bg-background"><div className="h-8 w-8 animate-spin rounded-full border-4 border-border border-t-next-pink" /></div>;
  }

  if (query.error || !query.data?.cycle) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
        <div className="w-full max-w-lg rounded-3xl border border-border bg-card p-8 text-center">
          <h1 className="text-xl font-black">Portal do Cliente indisponível</h1>
          <p className="mt-2 text-sm text-muted-foreground">O link pode ter sido revogado, expirado ou o ciclo não está mais disponível.</p>
        </div>
      </div>
    );
  }

  const { company = {}, cycle, metrics, schedule = [], finance = { openTotal: 0, paidTotal: 0, nextDueDate: "", receivedCompetencies: [], items: [] }, files = [], deliverables = [] } = query.data;
  const companyDocument = formatBrazilDocument(company.document);
  document.title = `Portal Cliente | ${company.name || "Next"}`;
  const deliverableGroups = Object.entries(deliverables.reduce((groups, item) => {
    const label = deliverableGroupLabel(item);
    if (!groups[label]) groups[label] = [];
    groups[label].push(item);
    return groups;
  }, {})).sort(([left], [right]) => GROUP_ORDER.indexOf(left) - GROUP_ORDER.indexOf(right));
  const hasFinancialData = Array.isArray(finance.items) && finance.items.length > 0;
  return (
    <main className="cycle-client-portal min-h-screen bg-background text-foreground">
      <div className="cycle-client-glow cycle-client-glow--pink" />
      <div className="cycle-client-glow cycle-client-glow--cyan" />
      <div className="relative mx-auto max-w-6xl px-4 pb-10 pt-5 sm:px-6 sm:pt-7 lg:px-8">
        <header className="cycle-client-brandbar mb-5 flex items-center justify-between gap-4 rounded-2xl border border-border/70 bg-card/75 px-4 py-3 backdrop-blur-xl sm:px-5">
          <div className="min-w-0">
            <NextLogo size="lg" className="max-w-[8.5rem] sm:max-w-[10rem]" />
            {companyDocument.value ? <p className="mt-1.5 truncate text-[10px] uppercase tracking-[0.12em] text-muted-foreground/75">{companyDocument.label} {companyDocument.value}</p> : null}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <img src={NEXT_OS_WORDMARK} alt="Next OS" className="h-6 w-auto object-contain sm:h-7" />
            <span className="text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/65">Portal do cliente</span>
          </div>
        </header>

        <section className="cycle-client-hero relative mb-6 overflow-hidden rounded-[1.75rem] border border-border/70 bg-card/[0.85] px-5 py-6 shadow-2xl shadow-black/5 sm:px-7 sm:py-8">
          <div className="cycle-client-hero-grid" />
          <div className="relative z-10 grid gap-6 lg:grid-cols-[1fr_auto] lg:items-end">
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-[0.22em] text-next-cyan">Acompanhamento da operação</p>
              <h1 className="mt-3 text-3xl font-black leading-[0.98] tracking-[-0.045em] text-foreground sm:text-4xl lg:text-5xl">{cycle.clientName}</h1>
              <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <span className="rounded-full border border-next-pink/20 bg-next-pink/[0.08] px-3 py-1.5 font-semibold text-next-pink">{humanMonth(cycle.month)}</span>
                {cycle.planName ? <span>{cycle.planName}</span> : null}
              </div>
            </div>
            <div className="flex flex-col items-start gap-2 lg:items-end">
              <span className="rounded-full border border-next-cyan/20 bg-next-cyan/10 px-3 py-1.5 text-xs font-bold text-next-cyan">{cycle.status}</span>
              <p className="text-xs text-muted-foreground">Prazo {formatDateBR(cycle.dueDate)}</p>
            </div>
          </div>

          <div className="relative z-10 mt-7 grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
            <div className="min-w-0">
              <div className="mb-2 flex items-center justify-between gap-3 text-xs">
                <span className="font-semibold text-muted-foreground">Progresso geral</span>
                <strong className="text-base text-foreground">{cycle.progress}%</strong>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-foreground/10">
                <div className="h-full rounded-full bg-gradient-to-r from-next-pink via-next-purple to-next-cyan" style={{ width: `${cycle.progress}%` }} />
              </div>
            </div>
            <div className="cycle-client-mini-metric">
              <span>Tarefas</span>
              <strong>{metrics.tasksCompleted}/{metrics.tasksTotal}</strong>
            </div>
            <div className="cycle-client-mini-metric">
              <span>Entregáveis</span>
              <strong>{metrics.deliverablesCompleted}/{metrics.deliverablesTotal}</strong>
            </div>
          </div>
        </section>

        {cycle.deliverablesFolderUrl ? (
          <section className="cycle-client-filebar mb-6 overflow-hidden rounded-2xl border border-border/70 bg-card/[0.65] backdrop-blur">
            <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-next-pink/20 bg-next-pink/10 text-next-pink">
                  <FolderOpen className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="font-bold text-foreground">Arquivos do mês</p>
                  <p className="truncate text-xs text-muted-foreground">Materiais finais disponíveis para leitura no Google Drive.</p>
                </div>
              </div>
              <a href={cycle.deliverablesFolderUrl} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-bold text-white transition hover:-translate-y-0.5 hover:bg-next-pink/90">
                Abrir pasta <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
            <div className="border-t border-border/70 px-4 py-3 sm:px-5">
              {Array.isArray(files) && files.length > 0 ? (
                <div className="grid gap-2 md:grid-cols-2">
                  {files.map((file) => (
                    <a key={file.id} href={file.url} target="_blank" rel="noreferrer" className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-border/70 bg-background/35 px-3 py-2.5 transition hover:border-next-cyan/30 hover:bg-background/50">
                      <span className="flex min-w-0 items-center gap-2">
                        <FolderOpen className="h-4 w-4 shrink-0 text-next-cyan" />
                        <span className="truncate text-sm font-semibold">{file.name}</span>
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    </a>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Nenhum arquivo final foi enviado para a pasta de entregáveis deste ciclo.</p>
              )}
            </div>
          </section>
        ) : null}

        {Array.isArray(schedule) && schedule.length > 0 ? (
          <section className="cycle-client-section cycle-client-section--agenda mt-6 rounded-3xl border border-border/70 bg-card/[0.78] p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-next-cyan/20 bg-next-cyan/10 text-next-cyan">
                <CalendarClock className="h-5 w-5" />
              </span>
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.2em] text-next-cyan">Próximos marcos</p>
                <h2 className="mt-1 text-lg font-black">Agenda</h2>
                <p className="mt-1 text-sm text-muted-foreground">Gravações, reuniões e publicações.</p>
              </div>
            </div>

            <div className="mt-5 grid gap-3 md:grid-cols-2">
              {schedule.map((item) => {
                const isRecording = item.type === "gravacao";
                const isPublication = item.type === "publicacao";
                const displayTitle = compactScheduleTitle(item, cycle.clientName);
                return (
                  <article key={item.id} className={`cycle-client-agenda-card rounded-2xl border p-4 ${item.status === "realizado" ? "border-emerald-400/20 bg-emerald-400/[0.045]" : "border-border/80 bg-background/[0.35]"}`}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-semibold">
                          {isRecording ? <Video className="h-4 w-4 text-next-pink" /> : <CalendarClock className="h-4 w-4 text-next-cyan" />}
                          <span>{isRecording ? "Gravação" : isPublication ? "Publicação" : item.type === "reuniao" ? "Reunião" : item.type === "visita" ? "Visita" : "Agendamento"}</span>
                        </div>
                        {displayTitle ? <h3 className="mt-1 font-bold">{displayTitle}</h3> : null}
                        <p className="mt-1 text-sm text-muted-foreground">
                          {formatDateBR(item.date)}{item.startTime ? ` · ${item.startTime}` : ""}{item.endTime ? ` às ${item.endTime}` : ""}
                        </p>
                        {item.location ? <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground"><MapPin className="h-3.5 w-3.5" /> {item.location}</p> : null}
                      </div>
                      <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${item.status === "realizado" ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-300" : "border-next-cyan/20 bg-next-cyan/10 text-next-cyan"}`}>
                        {item.status === "realizado" ? "Realizado" : "Agendado"}
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ) : null}

        {hasFinancialData ? (
          <section className="cycle-client-section mt-6 overflow-hidden rounded-3xl border border-border/70 bg-card/[0.78]">
            <button
              type="button"
              onClick={() => setFinanceVisible((visible) => !visible)}
              aria-expanded={financeVisible}
              aria-controls="cycle-client-finance"
              className="flex w-full items-center justify-between gap-4 p-5 text-left transition hover:bg-foreground/[0.025] sm:p-6"
            >
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-next-purple/20 bg-next-purple/10 text-next-purple">
                  <WalletCards className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-[9px] font-black uppercase tracking-[0.2em] text-next-purple">Visão financeira</p>
                  <h2 className="mt-1 text-lg font-black">Financeiro</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{financeVisible ? "Valores desta competência." : "Toque para visualizar os valores."}</p>
                </div>
              </div>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-background/50 text-muted-foreground transition hover:border-next-cyan/30 hover:text-next-cyan" title={financeVisible ? "Ocultar valores" : "Mostrar valores"}>
                {financeVisible ? <Eye className="h-5 w-5" /> : <EyeOff className="h-5 w-5" />}
              </span>
            </button>

            {financeVisible ? (
              <div id="cycle-client-finance" className="border-t border-border px-5 pb-5 pt-1 sm:px-6 sm:pb-6">
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-2xl border border-border bg-background/40 p-4">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground"><WalletCards className="h-4 w-4 text-amber-300" /> Em aberto</div>
                    <p className="mt-2 text-xl font-black">{formatCurrency(finance.openTotal)}</p>
                  </div>
                  <div className="rounded-2xl border border-border bg-background/40 p-4">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground"><CalendarClock className="h-4 w-4 text-next-purple" /> Próximo vencimento</div>
                    <p className="mt-2 text-xl font-black">{finance.nextDueDate ? formatDateBR(finance.nextDueDate) : "Sem pendência"}</p>
                  </div>
                  <div className="rounded-2xl border border-border bg-background/40 p-4">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground"><WalletCards className="h-4 w-4 text-next-cyan" /> Recebido neste mês</div>
                    <p className="mt-2 text-xl font-black">{formatCurrency(finance.paidTotal)}</p>
                    {Array.isArray(finance.receivedCompetencies) && finance.receivedCompetencies.length > 0 ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Ref. {finance.receivedCompetencies.map(competencyLabel).join(" · ")}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="mt-4 divide-y divide-border overflow-hidden rounded-2xl border border-border">
                  {finance.items.map((item) => (
                    <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 bg-background/30 px-4 py-3 text-sm">
                      <div>
                        <p className="font-semibold">{formatCurrency(item.amount)}</p>
                        <p className="mt-0.5 text-xs font-semibold text-foreground/80">Competência: {competencyLabel(item.competency || cycle.month)}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {item.statusKey === "pago" && item.paidDate ? `Recebido em ${formatDateBR(item.paidDate)}` : `Vencimento ${formatDateBR(item.dueDate)}`}
                        </p>
                      </div>
                      <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${item.statusKey === "pago" ? "border-next-cyan/20 bg-next-cyan/10 text-next-cyan" : item.statusKey === "atrasado" ? "border-red-400/20 bg-red-400/10 text-red-300" : "border-amber-400/20 bg-amber-400/10 text-amber-300"}`}>
                        {item.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        <section className="mt-6">
          <div className="mb-4 flex items-end justify-between gap-3 px-1">
            <div>
              <p className="text-[9px] font-black uppercase tracking-[0.2em] text-next-pink">Produção</p>
              <h2 className="mt-1 text-xl font-black">Entregáveis</h2>
              <p className="mt-1 text-sm text-muted-foreground">Acompanhe o que já avançou e o que vem a seguir.</p>
            </div>
            <span className="shrink-0 rounded-full border border-border bg-card/60 px-3 py-1.5 text-[10px] font-semibold text-muted-foreground">{deliverables.length} no total</span>
          </div>

          <div className="space-y-5">
            {deliverableGroups.map(([groupLabel, items]) => {
              const completed = items.filter((item) => ["aprovado", "publicado"].includes(item.statusKey)).length;
              return (
                <div key={groupLabel} className="cycle-client-deliverable-group rounded-3xl border border-border/70 bg-card/[0.65] p-4 sm:p-5">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-black">{groupLabel}</h3>
                      <p className="mt-0.5 text-xs text-muted-foreground">{completed}/{items.length} concluídos</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {items.map((item) => (
                      <article key={item.id} className="cycle-client-deliverable-card rounded-2xl border border-border/80 bg-background/[0.35] p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h4 className="font-bold">{item.name}</h4>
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
                            Ver conteúdo <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        ) : null}

                        {item.statusKey === "aguardando_aprovacao" ? (
                          <div className="mt-4 border-t border-border/70 pt-4">
                            {item.finalUrl ? (
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <button
                                  type="button"
                                  disabled={actionPieceId === item.id}
                                  onClick={() => void runClientAction("client_approve", item.id)}
                                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-500/90 disabled:opacity-60"
                                >
                                  {actionPieceId === item.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                                  Aprovar
                                </button>
                                <button
                                  type="button"
                                  disabled={actionPieceId === item.id}
                                  onClick={() => { setFeedbackPieceId(item.id); setFeedbackText(""); setActionError(""); setActionErrorPieceId(""); }}
                                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-bold text-foreground transition hover:border-next-pink/30 hover:text-next-pink disabled:opacity-60"
                                >
                                  <MessageSquareText className="h-4 w-4" /> Solicitar ajuste
                                </button>
                              </div>
                            ) : (
                              <p className="rounded-xl border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-xs leading-5 text-amber-200">O material ainda não tem um arquivo final disponível para conferência.</p>
                            )}

                            {feedbackPieceId === item.id ? (
                              <div className="mt-3 rounded-xl border border-border bg-card p-3">
                                <div className="mb-2 flex items-center justify-between gap-2">
                                  <p className="text-xs font-bold">O que precisa ser ajustado?</p>
                                  <button type="button" onClick={() => { setFeedbackPieceId(""); setFeedbackText(""); }} className="rounded-lg p-1 text-muted-foreground hover:bg-secondary hover:text-foreground" aria-label="Cancelar solicitação"><X className="h-4 w-4" /></button>
                                </div>
                                <textarea
                                  value={feedbackText}
                                  onChange={(event) => setFeedbackText(event.target.value)}
                                  rows={3}
                                  maxLength={2000}
                                  placeholder="Ex.: trocar a cena inicial e reduzir o texto da legenda."
                                  className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground outline-none focus:border-next-pink/40"
                                />
                                <button
                                  type="button"
                                  disabled={actionPieceId === item.id || feedbackText.trim().length < 3}
                                  onClick={() => void runClientAction("client_request_changes", item.id, feedbackText.trim())}
                                  className="mt-2 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-next-pink px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
                                >
                                  {actionPieceId === item.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageSquareText className="h-4 w-4" />}
                                  Enviar ajuste
                                </button>
                              </div>
                            ) : null}
                            {actionError && actionErrorPieceId === item.id ? <p className="mt-2 text-xs text-red-300">{actionError}</p> : null}
                          </div>
                        ) : null}
                      </article>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <footer className="py-9 text-center text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/60">Acompanhamento seguro · atualização automática</footer>
      </div>
    </main>
  );
}
