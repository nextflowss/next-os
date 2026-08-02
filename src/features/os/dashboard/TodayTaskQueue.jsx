import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Check,
  CheckSquare2,
  CirclePlay,
  Clock3,
  ExternalLink,
  ListFilter,
  LockKeyhole,
  Video,
} from "lucide-react";

import { CompactEmpty, DashboardSection } from "@/features/os/dashboard/ProductionDashboardComponents";
import { TASK_STATUS_LABELS } from "@/lib/next-os-constants";
import { ResponsibleStatus } from "@/components/os/ResponsibleUserSelect";
import { responsibleIdentity } from "@/lib/responsible-users";

const STATUS_STYLE = {
  pendente: "border-border bg-secondary text-muted-foreground",
  em_andamento: "border-next-cyan/20 bg-next-cyan/10 text-next-cyan",
  bloqueada: "border-orange-500/20 bg-orange-500/10 text-orange-400",
  revisao: "border-next-purple/20 bg-next-purple/10 text-next-purple",
  concluida: "border-green-500/20 bg-green-500/10 text-green-400",
  cancelada: "border-red-500/20 bg-red-500/10 text-red-400",
};

const PRIORITY_STYLE = {
  urgente: "border-red-500/20 bg-red-500/10 text-red-400",
  alta: "border-yellow-500/20 bg-yellow-500/10 text-yellow-400",
  normal: "border-border bg-secondary text-muted-foreground",
  baixa: "border-border bg-secondary text-muted-foreground",
};

function formatDate(value) {
  if (!value) return "Sem prazo";
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

export function TodaySummary({ summary, partialTasks = false, partialPieces = false }) {
  const items = [
    { label: "Tarefas para hoje", value: summary.dueToday, icon: CheckSquare2, color: "text-next-cyan", partial: partialTasks },
    { label: "Atrasadas", value: summary.overdue, icon: Clock3, color: "text-red-400", partial: partialTasks },
    { label: "Bloqueadas", value: summary.blocked, icon: LockKeyhole, color: "text-orange-400", partial: partialTasks },
    { label: "Aprovações pendentes", value: summary.approvals, icon: Check, color: "text-next-purple", partial: partialPieces },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map(({ label, value, icon: Icon, color, partial }) => (
        <div key={label} className="rounded-2xl border border-border bg-card p-4">
          <div className="flex items-start justify-between gap-2"><p className="text-xs text-muted-foreground">{label}</p><Icon className={`h-4 w-4 ${color}`} /></div>
          <p className={`mt-2 text-2xl font-black ${color}`}>{partial ? `≥${value}` : value}</p>
        </div>
      ))}
    </div>
  );
}

export function TodayFilters({ filters, onChange, owners, clients, canFilterMine }) {
  const focusOptions = [
    { value: "all", label: "Todos" },
    ...(canFilterMine ? [{ value: "mine", label: "Minhas tarefas" }] : []),
    { value: "overdue", label: "Atrasadas" },
    { value: "blocked", label: "Bloqueadas" },
  ];
  return (
    <div className="space-y-3 rounded-2xl border border-border bg-card p-3 sm:p-4">
      <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground"><ListFilter className="h-4 w-4" /> Filtros da fila</div>
      <div className="flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
        {focusOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange({ ...filters, focus: option.value })}
            className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition ${filters.focus === option.value ? "border-next-pink/30 bg-next-pink/10 text-next-pink" : "border-border bg-secondary text-muted-foreground hover:text-foreground"}`}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <select value={filters.owner} onChange={(event) => onChange({ ...filters, owner: event.target.value })} aria-label="Filtrar por responsável" className="w-full rounded-xl border border-border bg-secondary px-3 py-2.5 text-sm text-foreground">
          <option value="all">Todos os responsáveis</option>
          <option value="">Sem responsável</option>
          {owners.map((owner) => <option key={owner.value} value={owner.value}>{owner.label}</option>)}
        </select>
        <select value={filters.client} onChange={(event) => onChange({ ...filters, client: event.target.value })} aria-label="Filtrar por cliente" className="w-full rounded-xl border border-border bg-secondary px-3 py-2.5 text-sm text-foreground">
          <option value="all">Todos os clientes</option>
          {clients.map((client) => <option key={client.id} value={client.id}>{client.nome}</option>)}
        </select>
      </div>
    </div>
  );
}

export function TodayTaskQueue({ items, clientsById, cyclesById, piecesById, onStart, onComplete, actionTaskId, responsibleDirectory = [] }) {
  return (
    <DashboardSection
      title="Prioridades de hoje"
      description="Atrasos e bloqueios vêm antes do restante da agenda."
      action={<Link to="/os/tarefas" className="inline-flex items-center gap-1 text-xs font-semibold text-next-pink hover:text-foreground">Ver todas <ArrowRight className="h-3.5 w-3.5" /></Link>}
    >
      {!items.length ? <CompactEmpty message="Nenhuma tarefa corresponde aos filtros atuais." success /> : (
        <div className="divide-y divide-border">
          {items.slice(0, 24).map((item) => {
            const task = item.task;
            const client = clientsById.get(task.cliente_id);
            const cycle = cyclesById.get(task.ciclo_mensal_id);
            const piece = piecesById.get(task.peca_conteudo_id);
            const busy = actionTaskId === task.id;
            const responsible = responsibleIdentity(task, responsibleDirectory);
            return (
              <article key={task.id} className={`py-4 first:pt-0 last:pb-0 ${item.isOverdue ? "border-l-2 border-l-red-400 pl-3" : ""}`}>
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="min-w-0 truncate text-sm font-semibold text-foreground">{task.titulo}</h3>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${STATUS_STYLE[item.effectiveStatus] || STATUS_STYLE.pendente}`}>{TASK_STATUS_LABELS[item.effectiveStatus] || item.effectiveStatus}</span>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize ${PRIORITY_STYLE[task.prioridade] || PRIORITY_STYLE.normal}`}>{task.prioridade || "normal"}</span>
                      {task.tipo === "gravacao" ? <span className="inline-flex items-center gap-1 rounded-full border border-next-cyan/20 bg-next-cyan/10 px-2 py-0.5 text-[10px] text-next-cyan"><Video className="h-3 w-3" /> Gravação</span> : null}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span>{client?.nome || "Sem cliente"}</span>
                      <span>{cycle?.nome_ciclo || "Sem ciclo"}</span>
                      {piece ? <span>Peça: {piece.nome_peca}</span> : null}
                      <ResponsibleStatus identity={responsible} compact />
                      <span className={item.isOverdue ? "font-semibold text-red-400" : ""}>{item.isToday ? "Hoje" : formatDate(task.prazo)}</span>
                    </div>
                    {item.isBlocked ? (
                      <p className="mt-2 flex items-start gap-1.5 text-xs text-orange-400">
                        <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {item.blockers.length
                          ? `Depende de ${item.blockers.slice(0, 2).map((blocker) => blocker.missing ? `registro indisponível (${blocker.id})` : blocker.titulo || blocker.id).join(", ")}${item.blockers.length > 2 ? ` e mais ${item.blockers.length - 2}` : ""}.`
                          : "Marcada como bloqueada; revise o motivo na tarefa."}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 lg:max-w-[260px] lg:justify-end">
                    {onStart && task.status === "pendente" && !item.isBlocked ? <ActionButton disabled={busy} onClick={() => onStart(task)} icon={CirclePlay} label="Iniciar" /> : null}
                    {onComplete && !item.isBlocked && !["concluida", "cancelada"].includes(task.status) ? <ActionButton disabled={busy} onClick={() => onComplete(task)} icon={Check} label="Concluir" primary /> : null}
                    <RouteButton to="/os/tarefas" label="Abrir tarefa" />
                    {piece ? <RouteButton to="/os/pecas" label="Abrir peça" compact /> : null}
                    {cycle ? <RouteButton to="/os/ciclos" label="Abrir ciclo" compact /> : null}
                  </div>
                </div>
              </article>
            );
          })}
          {items.length > 24 ? <p className="pt-3 text-xs text-muted-foreground">Mais {items.length - 24} tarefa(s) correspondem aos filtros. Abra Tarefas para ver o conjunto completo.</p> : null}
        </div>
      )}
    </DashboardSection>
  );
}

function ActionButton({ icon: Icon, label, onClick, disabled, primary = false }) {
  return <button type="button" onClick={onClick} disabled={disabled} className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold transition disabled:opacity-50 ${primary ? "border-green-500/20 bg-green-500/10 text-green-400 hover:bg-green-500/20" : "border-next-cyan/20 bg-next-cyan/10 text-next-cyan hover:bg-next-cyan/20"}`}><Icon className="h-3.5 w-3.5" /> {label}</button>;
}

function RouteButton({ to, label, compact = false }) {
  return <Link to={to} title={label} aria-label={label} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary px-2.5 py-2 text-xs text-muted-foreground transition hover:text-foreground">{compact ? <ExternalLink className="h-3.5 w-3.5" /> : <><ExternalLink className="h-3.5 w-3.5" /> {label}</>}</Link>;
}

export function TodayOperationalGrid({ operations, clientsById, cyclesById, responsibleDirectory = [] }) {
  const cards = [];
  if (operations.recordings.length) cards.push({
    key: "recordings", title: "Gravações de hoje", icon: Video, tone: "text-next-cyan",
    content: operations.recordings.slice(0, 6).map(({ task }) => ({ id: task.id, title: task.titulo, detail: `${clientsById.get(task.cliente_id)?.nome || "Sem cliente"} · ${responsibleIdentity(task, responsibleDirectory).name}`, deadline: "Hoje", to: "/os/tarefas" })),
  });
  if (operations.approvals.length) cards.push({
    key: "approvals", title: "Aprovações pendentes", icon: Check, tone: "text-next-purple",
    content: operations.approvals.slice(0, 6).map((piece) => ({ id: piece.id, title: piece.nome_peca, detail: `${clientsById.get(piece.cliente_id)?.nome || "Sem cliente"} · ${responsibleIdentity(piece, responsibleDirectory).name}`, deadline: formatDate(piece.prazo), to: "/os/pecas" })),
  });
  if (operations.deliveries.length) cards.push({
    key: "deliveries", title: "Entregas próximas", icon: CalendarClock, tone: "text-yellow-400",
    content: operations.deliveries.slice(0, 6).map((delivery) => ({ id: `${delivery.kind}-${delivery.id}`, title: delivery.title, detail: delivery.kind === "piece" ? clientsById.get(delivery.record.cliente_id)?.nome || "Sem cliente" : cyclesById.get(delivery.record.ciclo_mensal_id)?.nome_ciclo || "Sem ciclo", deadline: formatDate(delivery.deadline), to: delivery.kind === "piece" ? "/os/pecas" : "/os/tarefas" })),
  });
  if (operations.blocked.length) cards.push({
    key: "blocked", title: "Bloqueios", icon: AlertTriangle, tone: "text-orange-400",
    content: operations.blocked.slice(0, 6).map(({ task, blockers }) => ({ id: task.id, title: task.titulo, detail: blockers.length ? `${blockers.length} dependência(s) pendente(s)` : "Bloqueio registrado na tarefa", deadline: responsibleIdentity(task, responsibleDirectory).name, to: "/os/tarefas" })),
  });

  if (!cards.length) return <CompactEmpty message="Sem gravações, aprovações, entregas próximas ou bloqueios para destacar." success />;
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      {cards.map(({ key, title, icon: Icon, tone, content }) => (
        <DashboardSection key={key} title={title} action={<Icon className={`h-4 w-4 ${tone}`} />}>
          <div className="space-y-2">
            {content.map((item) => (
              <Link key={item.id} to={item.to} className="flex items-start justify-between gap-3 rounded-xl border border-border bg-secondary/40 p-3 transition hover:border-next-pink/30">
                <div className="min-w-0"><p className="truncate text-xs font-semibold text-foreground">{item.title}</p><p className="mt-1 truncate text-[10px] text-muted-foreground">{item.detail}</p></div>
                <span className="shrink-0 text-[10px] text-muted-foreground">{item.deadline}</span>
              </Link>
            ))}
          </div>
        </DashboardSection>
      ))}
    </div>
  );
}
