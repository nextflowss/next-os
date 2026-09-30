import { useMemo, useState } from "react";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
  subMonths,
} from "date-fns";
import { ptBR } from "date-fns/locale";
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, Plus, RefreshCw, X } from "lucide-react";
import { normalizePecaStatus, PECA_STATUS_OPTIONS } from "@/features/os/pecas/peca.schema";
import { responsibleIdentity } from "@/lib/responsible-users";
import { formatDateBR } from "@/lib/date-format";
import { clientDisplayName } from "@/lib/client-display";

const STATUS_LABELS = Object.fromEntries(PECA_STATUS_OPTIONS.map((item) => [item.value, item.label]));
const WEEKDAYS = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];

function dateKey(date) {
  return format(date, "yyyy-MM-dd");
}

function monthKey(date) {
  return format(date, "yyyy-MM");
}

function publicationDate(piece) {
  const published = piece?.status_da_peca === "publicado";
  const publishedDate = String(
    piece?.data_publicacao_real
      || piece?.status_override_em
      || piece?.updated_date
      || "",
  ).slice(0, 10);
  if (published && publishedDate) return publishedDate;
  return String(piece?.data_publicacao_prevista || "").slice(0, 10);
}

function byPublicationDate(left, right) {
  return publicationDate(left).localeCompare(publicationDate(right))
    || Number(left.ordem_da_peca || 0) - Number(right.ordem_da_peca || 0)
    || String(left.nome_peca || "").localeCompare(String(right.nome_peca || ""), "pt-BR");
}

function PieceEvent({ piece, getClienteById, getCicloById, responsibleDirectory, onEdit, compact = false }) {
  const ciclo = getCicloById(piece.ciclo_mensal_id);
  const cliente = getClienteById(piece.cliente_id || ciclo?.cliente_id);
  const responsible = responsibleIdentity(piece, responsibleDirectory);
  const published = piece.status_da_peca === "publicado";
  const effectivePublishedDate = published ? publicationDate(piece) : "";

  return (
    <button
      type="button"
      onClick={() => onEdit(piece)}
      className={`w-full rounded-lg border text-left transition-colors hover:border-next-pink/40 hover:bg-next-pink/5 ${published ? "border-green-500/20 bg-green-500/5" : "border-border bg-secondary/70"} ${compact ? "px-2 py-1.5" : "p-3"}`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className={`${compact ? "text-[11px]" : "text-sm"} min-w-0 truncate font-semibold text-foreground`}>{piece.nome_peca}</p>
        {published ? <span className="shrink-0 text-[9px] font-semibold uppercase tracking-wide text-green-400">Publicado</span> : null}
      </div>
      {!compact ? (
        <>
          <p className="mt-1 truncate text-xs text-muted-foreground">{clientDisplayName(cliente, "Sem cliente")}</p>
          <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] text-muted-foreground">
            <span>{STATUS_LABELS[normalizePecaStatus(piece.status_da_peca)] || normalizePecaStatus(piece.status_da_peca)}</span>
            {piece.canal ? <span>· {piece.canal}</span> : null}
            <span>· {responsible.name}</span>
          </div>
          {effectivePublishedDate ? <p className="mt-2 text-[10px] text-green-400">Publicado em {formatDateBR(effectivePublishedDate)}</p> : null}
        </>
      ) : (
        <p className="mt-0.5 truncate text-[9px] text-muted-foreground">{clientDisplayName(cliente, "Sem cliente")}</p>
      )}
    </button>
  );
}

export function EditorialCalendar({
  pecas = [],
  getClienteById,
  getCicloById,
  responsibleDirectory = [],
  onEdit,
  onCreateAtDate,
  onRescheduleBatch,
  canCreate = false,
  initialMonth = null,
}) {
  const [month, setMonth] = useState(() => initialMonth || new Date());
  const [reschedule, setReschedule] = useState(null);
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [rescheduling, setRescheduling] = useState(false);
  const [expandedDay, setExpandedDay] = useState(null);
  const today = new Date();
  const currentMonthKey = monthKey(month);

  const scheduled = useMemo(() => pecas
    .filter((piece) => publicationDate(piece) && piece.status_da_peca !== "cancelado")
    .sort(byPublicationDate), [pecas]);
  const unscheduled = useMemo(() => pecas
    .filter((piece) => !publicationDate(piece) && piece.status_da_peca !== "cancelado")
    .sort((a, b) => Number(a.ordem_da_peca || 0) - Number(b.ordem_da_peca || 0)), [pecas]);
  const monthPieces = useMemo(() => scheduled.filter((piece) => publicationDate(piece).startsWith(currentMonthKey)), [scheduled, currentMonthKey]);
  const piecesByDate = useMemo(() => {
    const map = new Map();
    for (const piece of monthPieces) {
      const key = publicationDate(piece);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(piece);
    }
    return map;
  }, [monthPieces]);
  const calendarDays = useMemo(() => eachDayOfInterval({
    start: startOfWeek(startOfMonth(month), { weekStartsOn: 1 }),
    end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }),
  }), [month]);
  const agendaDays = useMemo(() => [...piecesByDate.entries()].sort(([left], [right]) => left.localeCompare(right)), [piecesByDate]);

  const createAt = (date) => {
    if (!canCreate || !onCreateAtDate) return;
    onCreateAtDate(typeof date === "string" ? date : dateKey(date));
  };
  const openReschedule = (sourceDate, pieces) => {
    const movable = pieces.filter((piece) => !["publicado", "cancelado"].includes(piece.status_da_peca));
    if (!movable.length || !onRescheduleBatch) return;
    setReschedule({ sourceDate, pieces: movable });
    setRescheduleDate(sourceDate);
  };
  const confirmReschedule = async () => {
    if (!reschedule || !rescheduleDate || rescheduleDate === reschedule.sourceDate) return;
    setRescheduling(true);
    try {
      await onRescheduleBatch(reschedule.pieces, rescheduleDate, reschedule.sourceDate);
      setReschedule(null);
      setRescheduleDate("");
      setMonth(new Date(`${rescheduleDate}T12:00:00`));
    } finally {
      setRescheduling(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2"><CalendarDays className="h-5 w-5 text-next-pink" /><h2 className="font-bold text-foreground">Calendário editorial</h2></div>
            <p className="mt-1 text-xs text-muted-foreground">Publicação prevista é independente do prazo operacional do entregável.</p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setMonth((current) => subMonths(current, 1))} aria-label="Mês anterior" className="rounded-lg border border-border p-2 text-muted-foreground hover:text-foreground"><ChevronLeft className="h-4 w-4" /></button>
            <button type="button" onClick={() => setMonth(new Date())} className="min-w-36 rounded-lg border border-border px-3 py-2 text-sm font-semibold text-foreground">{format(month, "MMMM yyyy", { locale: ptBR })}</button>
            <button type="button" onClick={() => setMonth((current) => addMonths(current, 1))} aria-label="Próximo mês" className="rounded-lg border border-border p-2 text-muted-foreground hover:text-foreground"><ChevronRight className="h-4 w-4" /></button>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:max-w-md">
          <div className="rounded-xl bg-secondary px-3 py-2"><p className="text-[10px] uppercase tracking-wide text-muted-foreground">Planejadas no mês</p><p className="mt-1 text-lg font-black text-foreground">{monthPieces.length}</p></div>
          <div className="rounded-xl bg-secondary px-3 py-2"><p className="text-[10px] uppercase tracking-wide text-muted-foreground">Sem data</p><p className="mt-1 text-lg font-black text-foreground">{unscheduled.length}</p></div>
        </div>
      </div>

      <div className="hidden overflow-hidden rounded-2xl border border-border bg-card lg:block">
        <div className="grid grid-cols-7 border-b border-border bg-secondary/50">
          {WEEKDAYS.map((day) => <div key={day} className="px-2 py-2 text-center text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{day}</div>)}
        </div>
        <div className="grid grid-cols-7">
          {calendarDays.map((day) => {
            const key = dateKey(day);
            const events = piecesByDate.get(key) || [];
            const outside = !isSameMonth(day, month);
            const todayCell = isSameDay(day, today);
            return (
              <div key={key} className={`min-h-36 border-b border-r border-border p-2 ${outside ? "bg-secondary/20" : "bg-card"}`}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${todayCell ? "bg-next-pink text-white" : outside ? "text-muted-foreground/40" : "text-muted-foreground"}`}>{format(day, "d")}</span>
                  <div className="flex items-center gap-1">
                    {events.some((piece) => !["publicado", "cancelado"].includes(piece.status_da_peca)) && onRescheduleBatch ? <button type="button" onClick={() => openReschedule(key, events)} aria-label={`Reagendar publicações de ${key}`} className="rounded-md p-1 text-muted-foreground/50 hover:bg-next-cyan/10 hover:text-next-cyan"><RefreshCw className="h-3.5 w-3.5" /></button> : null}
                    {canCreate && !outside ? <button type="button" onClick={() => createAt(day)} aria-label={`Criar entregável em ${key}`} className="rounded-md p-1 text-muted-foreground/50 hover:bg-next-pink/10 hover:text-next-pink"><Plus className="h-3.5 w-3.5" /></button> : null}
                  </div>
                </div>
                <div className="space-y-1.5">
                  {events.slice(0, 4).map((piece) => <PieceEvent key={piece.id} piece={piece} getClienteById={getClienteById} getCicloById={getCicloById} responsibleDirectory={responsibleDirectory} onEdit={onEdit} compact />)}
                  {events.length > 4 ? (
                    <button
                      type="button"
                      onClick={() => setExpandedDay({ key, pieces: events })}
                      className="w-full rounded-md px-1 py-1 text-left text-[9px] font-semibold text-next-pink transition hover:bg-next-pink/10 hover:text-next-pink"
                      aria-label={`Ver mais ${events.length - 4} publicações de ${key}`}
                    >
                      +{events.length - 4} outras
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="space-y-3 lg:hidden">
        {agendaDays.length === 0 ? <div className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">Nenhuma publicação planejada neste mês.</div> : agendaDays.map(([key, pieces]) => {
          const date = new Date(`${key}T12:00:00`);
          return (
            <section key={key} className="rounded-2xl border border-border bg-card p-3">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div><p className="text-sm font-bold capitalize text-foreground">{format(date, "EEEE, d", { locale: ptBR })}</p><p className="text-[10px] text-muted-foreground">{pieces.length} {pieces.length === 1 ? "publicação" : "publicações"}</p></div>
                <div className="flex items-center gap-2">
                  {pieces.some((piece) => !["publicado", "cancelado"].includes(piece.status_da_peca)) && onRescheduleBatch ? <button type="button" onClick={() => openReschedule(key, pieces)} className="flex items-center gap-1 rounded-lg border border-next-cyan/20 px-2 py-1.5 text-xs text-next-cyan"><RefreshCw className="h-3.5 w-3.5" /> Reagendar lote</button> : null}
                  {canCreate ? <button type="button" onClick={() => createAt(key)} className="flex items-center gap-1 rounded-lg border border-border px-2 py-1.5 text-xs text-muted-foreground"><Plus className="h-3.5 w-3.5" /> Adicionar</button> : null}
                </div>
              </div>
              <div className="space-y-2">{pieces.map((piece) => <PieceEvent key={piece.id} piece={piece} getClienteById={getClienteById} getCicloById={getCicloById} responsibleDirectory={responsibleDirectory} onEdit={onEdit} />)}</div>
            </section>
          );
        })}
        {agendaDays.length === 0 && canCreate ? <button type="button" onClick={() => createAt(`${currentMonthKey}-01`)} className="flex w-full items-center justify-center gap-2 rounded-xl border border-next-pink/30 bg-next-pink/5 px-4 py-3 text-sm font-semibold text-next-pink"><Plus className="h-4 w-4" /> Planejar primeira publicação</button> : null}
      </div>

      {expandedDay ? (
        <div className="os-modal-overlay fixed inset-0 z-[90] overflow-y-auto bg-black/80 p-4 backdrop-blur-sm" onClick={() => setExpandedDay(null)}>
          <div className="mx-auto my-8 w-full max-w-2xl overflow-hidden rounded-2xl border border-border bg-card shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 border-b border-border p-5">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-next-pink">Publicações do dia</p>
                <h3 className="mt-1 text-lg font-black text-foreground">{formatDateBR(expandedDay.key)}</h3>
                <p className="mt-1 text-xs text-muted-foreground">{expandedDay.pieces.length} {expandedDay.pieces.length === 1 ? "entregável" : "entregáveis"} neste dia.</p>
              </div>
              <button type="button" onClick={() => setExpandedDay(null)} className="rounded-lg border border-border p-2 text-muted-foreground hover:text-foreground" aria-label="Fechar publicações do dia"><X className="h-4 w-4" /></button>
            </div>
            <div className="max-h-[70dvh] space-y-2 overflow-y-auto p-4">
              {expandedDay.pieces.map((piece) => <PieceEvent key={piece.id} piece={piece} getClienteById={getClienteById} getCicloById={getCicloById} responsibleDirectory={responsibleDirectory} onEdit={(item) => { setExpandedDay(null); onEdit(item); }} />)}
            </div>
          </div>
        </div>
      ) : null}

      {reschedule ? (
        <div className="os-modal-overlay fixed inset-0 z-50 overflow-y-auto bg-black/80 p-4 backdrop-blur-sm" onClick={() => !rescheduling && setReschedule(null)}>
          <div className="mx-auto my-4 max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-border bg-card p-6 touch-pan-y" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3"><div><h3 className="text-lg font-black text-foreground">Reagendar publicação em lote</h3><p className="mt-1 text-xs text-muted-foreground">{reschedule.pieces.length} entregável(is) planejado(s) para {formatDateBR(reschedule.sourceDate)} serão movidos juntos.</p></div><button type="button" onClick={() => setReschedule(null)} disabled={rescheduling}><X className="h-5 w-5 text-muted-foreground" /></button></div>
            <label className="mt-5 block text-xs uppercase tracking-wider text-muted-foreground">Nova data de publicação<input type="date" value={rescheduleDate} onChange={(event) => setRescheduleDate(event.target.value)} className="mt-1 w-full rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground" /></label>
            <p className="mt-2 text-xs text-muted-foreground">A data anterior deixa de ser a data planejada. Entregáveis já publicados não são alterados.</p>
            <div className="mt-6 flex justify-end gap-3"><button type="button" onClick={() => setReschedule(null)} disabled={rescheduling} className="rounded-xl border border-border px-4 py-2.5 text-sm text-muted-foreground">Cancelar</button><button type="button" onClick={() => void confirmReschedule()} disabled={rescheduling || !rescheduleDate || rescheduleDate === reschedule.sourceDate} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{rescheduling ? "Reagendando..." : "Confirmar nova data"}</button></div>
          </div>
        </div>
      ) : null}

      {unscheduled.length > 0 ? (
        <section className="rounded-2xl border border-amber-500/20 bg-amber-500/5 p-4">
          <div className="mb-3 flex items-center gap-2"><Clock3 className="h-4 w-4 text-amber-400" /><h3 className="text-sm font-bold text-foreground">Sem data de publicação</h3><span className="text-xs text-muted-foreground">{unscheduled.length}</span></div>
          <p className="mb-3 text-xs text-muted-foreground">Estes entregáveis existem na produção, mas ainda não possuem data de publicação registrada.</p>
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {unscheduled.map((piece) => <PieceEvent key={piece.id} piece={piece} getClienteById={getClienteById} getCicloById={getCicloById} responsibleDirectory={responsibleDirectory} onEdit={onEdit} />)}
          </div>
        </section>
      ) : null}
    </div>
  );
}
