import { CompactFilterSelect } from "@/components/os/ListToolbar";
import { FilterDisclosure } from "@/components/os/FilterDisclosure";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  Check,
  CheckSquare2,
  CirclePlay,
  Clock3,
  ExternalLink,
  LockKeyhole,
  Video,
} from "lucide-react";

import { CompactEmpty, DashboardSection } from "@/features/os/dashboard/ProductionDashboardComponents";
import { ResponsibleStatus } from "@/components/os/ResponsibleUserSelect";
import { responsibleIdentity } from "@/lib/responsible-users";
import { cyclePeriodDisplay } from "@/services/contratos/contract-cycle-period";
import { clientDisplayName } from "@/lib/client-display";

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

function deadlineLabel(deadline, today) {
  if (!deadline) return "Sem prazo";
  const from = new Date(`${today}T12:00:00`);
  const to = new Date(`${deadline}T12:00:00`);
  const diff = Math.round((to.getTime() - from.getTime()) / 86_400_000);
  if (diff === 0) return "Hoje";
  if (diff === 1) return "Amanhã";
  if (diff > 1) return `em ${diff} dias`;
  if (diff === -1) return "1 dia atrasada";
  return `${Math.abs(diff)} dias atrasada`;
}

function compactCycleLabel(cycle, clientName = "") {
  if (!cycle) return "Sem ciclo";
  const periodLabel = cyclePeriodDisplay(cycle, {}, "compact");
  if (periodLabel) return periodLabel;
  const cycleName = String(cycle.nome_ciclo || "").trim();
  if (!cycleName) return "Ciclo";
  const normalizedCycle = cycleName.toLocaleLowerCase("pt-BR");
  const repeatsClient = clientName && normalizedCycle.includes(String(clientName).toLocaleLowerCase("pt-BR"));
  return repeatsClient ? "Ciclo" : cycleName;
}

export function TodaySummary({ summary, partialTasks = false, partialPieces = false, onFocus, activeFocus = "all" }) {
  const items = [
    { label: "Hoje", value: summary.dueToday, icon: CheckSquare2, color: "text-next-cyan", partial: partialTasks || partialPieces, focus: "today" },
    { label: "Atrasos", value: summary.overdue, icon: Clock3, color: "text-red-400", partial: partialTasks || partialPieces, focus: "overdue" },
    { label: "Bloqueadas", value: summary.blocked, icon: LockKeyhole, color: "text-orange-400", partial: partialTasks, focus: "blocked" },
    { label: "Aprovações", value: summary.approvals, icon: Check, color: "text-next-purple", partial: partialPieces, to: "/os/pecas" },
  ];
  return (
    <div className="os-today-kpis grid grid-cols-2 gap-2 sm:grid-cols-4">
      {items.map(({ label, value, icon: Icon, color, partial, focus, to }) => {
        const content = <><div className="flex items-start justify-between gap-2"><p className="text-xs font-medium leading-tight text-muted-foreground">{label}</p><Icon className={`hidden h-4 w-4 sm:block ${color}`} /></div><p className={`mt-1 text-xl font-black ${color}`}>{partial ? `≥${value}` : value}</p></>;
        const className = `min-w-0 rounded-xl border bg-card px-2 py-2.5 text-left transition hover:-translate-y-0.5 hover:border-white/20 ${activeFocus === focus ? "border-next-pink/40 ring-1 ring-next-pink/10" : "border-border"}`;
        return to ? <Link key={label} to={to} className={className}>{content}</Link> : <button key={label} type="button" aria-pressed={activeFocus === focus} onClick={() => onFocus?.(activeFocus === focus ? "all" : focus)} className={className}>{content}</button>;
      })}
    </div>
  );
}

export function TodayFilters({ filters, onChange, owners, clients, canFilterMine }) {
  const options = [{ id: "all", label: "Todas" }, ...(canFilterMine ? [{ id: "mine", label: "Minhas" }] : []), { id: "today", label: "Hoje" }, { id: "overdue", label: "Atrasos" }, { id: "blocked", label: "Bloqueadas" }];
  return <div className="flex min-w-0 flex-wrap items-center gap-2">
    <CompactFilterSelect label="Exibir tarefas" value={filters.focus} onChange={(focus) => onChange({ ...filters, focus })} options={options} />
    <FilterDisclosure activeCount={Number(filters.client !== "all") + Number(filters.owner !== "all")}
      onClear={() => onChange({ ...filters, client: "all", owner: "all" })}>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs">Cliente<select value={filters.client} onChange={(event) => onChange({ ...filters, client: event.target.value })} aria-label="Filtrar por cliente" className="mt-1 w-full rounded-lg border border-border bg-secondary p-2">
          <option value="all">Todos</option>{clients.map((client) => <option key={client.id} value={client.id}>{client.nome}</option>)}
        </select></label>
        {filters.focus !== "mine" ? <label className="text-xs">Equipe<select value={filters.owner} onChange={(event) => onChange({ ...filters, owner: event.target.value })} aria-label="Filtrar por responsável" className="mt-1 w-full rounded-lg border border-border bg-secondary p-2">
          <option value="all">Todos</option><option value="">Sem dono</option>{owners.map((owner) => <option key={owner.value} value={owner.value}>{owner.label}</option>)}
        </select></label> : null}
      </div>
    </FilterDisclosure>
  </div>;
}

export function TodayAgenda({ agenda = [], today, clientsById }) {
  const events = agenda
    .filter((item) => item.data === today && item.status !== "cancelado" && item.arquivado !== true)
    .sort((a, b) => String(a.hora_inicio || "").localeCompare(String(b.hora_inicio || "")));
  if (!events.length) return null;
  return (
    <DashboardSection title="Agenda de hoje" description={`${events.length} compromisso(s) agendado(s)`} action={<Link to="/os/tarefas?view=agenda" className="text-xs font-semibold text-next-pink">Abrir agenda →</Link>}>
      <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
        {events.slice(0, 6).map((event) => (
          <Link key={event.id} to={`/os/tarefas?view=agenda&agenda=${encodeURIComponent(event.id)}`} className="flex items-center gap-3 rounded-xl border border-border bg-secondary/40 p-3 transition hover:border-next-cyan/30">
            <div className="flex h-10 min-w-[64px] items-center justify-center rounded-lg bg-next-cyan/10 text-sm font-black text-next-cyan">{event.hora_inicio || "—"}</div>
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-foreground">{event.titulo}</p><p className="mt-0.5 truncate text-xs text-muted-foreground">{clientsById.get(event.cliente_id)?.nome || "Sem cliente"}{event.local ? ` · ${event.local}` : ""}</p></div>
            <CalendarDays className="h-4 w-4 shrink-0 text-muted-foreground" />
          </Link>
        ))}
      </div>
    </DashboardSection>
  );
}

export function TodayTaskQueue({ items, clientsById, cyclesById, projectsById = new Map(), piecesById, onStart, onComplete, actionTaskId, responsibleDirectory = [], today }) {
  return (
    <DashboardSection
      title="Prioridades de hoje"
      description="Só o que exige ação agora."
      action={<Link to="/os/tarefas" className="inline-flex items-center gap-1 text-xs font-semibold text-next-pink hover:text-foreground">Ver todas <ArrowRight className="h-3.5 w-3.5" /></Link>}
    >
      {!items.length ? <CompactEmpty message="Nenhuma tarefa corresponde aos filtros atuais." success /> : (
        <div className="divide-y divide-border">
          {items.slice(0, 6).map((item) => {
            const task = item.task;
            const client = clientsById.get(task.cliente_id);
            const cycle = cyclesById.get(task.ciclo_mensal_id);
            const project = projectsById.get(task.projeto_id);
            const piece = piecesById.get(task.peca_conteudo_id);
            const busy = actionTaskId === task.id;
            const responsible = responsibleIdentity(task, responsibleDirectory);
            return (
              <article key={task.id} className={`py-4 first:pt-0 last:pb-0 ${item.isOverdue ? "border-l-2 border-l-red-400 pl-3" : ""}`}>
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="min-w-0 truncate text-sm font-semibold text-foreground">{task.titulo}</h3>
                      {item.isBlocked ? (
                        <span className="rounded-full border border-orange-500/20 bg-orange-500/10 px-2 py-0.5 text-[10px] font-semibold text-orange-400">Bloqueada</span>
                      ) : item.deadline ? (
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${item.isOverdue ? "border-red-500/20 bg-red-500/10 text-red-400" : item.isToday ? "border-next-cyan/20 bg-next-cyan/10 text-next-cyan" : "border-border bg-secondary text-muted-foreground"}`}>
                          {deadlineLabel(item.deadline, today)}
                        </span>
                      ) : null}
                      {["alta", "urgente"].includes(task.prioridade) ? <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize ${PRIORITY_STYLE[task.prioridade]}`}>{task.prioridade}</span> : null}
                      {task.tipo === "gravacao" ? <span className="inline-flex items-center gap-1 rounded-full border border-next-cyan/20 bg-next-cyan/10 px-2 py-0.5 text-[10px] text-next-cyan"><Video className="h-3 w-3" /> Gravação</span> : null}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <span>{clientDisplayName(client, "Sem cliente")}</span>
                      <span>·</span>
                      <ResponsibleStatus identity={responsible} compact />
                      {item.deadline ? <><span>·</span><span>Prazo {formatDate(item.deadline)}</span></> : null}
                      {piece ? <><span>·</span><span>{piece.nome_peca}</span></> : null}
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
                  <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap lg:shrink-0 lg:justify-end">
                    {onStart && task.status === "pendente" && !item.isBlocked ? <ActionButton disabled={busy} onClick={() => onStart(task)} icon={CirclePlay} label="Iniciar" /> : null}
                    {onComplete && !item.isBlocked && !["concluida", "cancelada"].includes(task.status) ? <ActionButton disabled={busy} onClick={() => onComplete(task)} icon={Check} label="Concluir" primary /> : null}
                    <RouteButton to={`/os/tarefas?tarefa=${encodeURIComponent(task.id)}`} label="Abrir" />
                    {piece ? <RouteButton to={`/os/pecas?peca=${encodeURIComponent(piece.id)}`} label="Abrir entregável" compact /> : null}
                    {cycle ? <RouteButton to={`/os/ciclos?ciclo=${encodeURIComponent(cycle.id)}`} label="Abrir ciclo" compact /> : null}
                    {project ? <RouteButton to={`/os/projetos?projeto=${encodeURIComponent(project.id)}`} label="Abrir projeto" compact /> : null}
                  </div>
                </div>
              </article>
            );
          })}
          {items.length > 6 ? <p className="pt-3 text-xs text-muted-foreground">Mais {items.length - 6} ação(ões). Abra Tarefas para ver tudo.</p> : null}
        </div>
      )}
    </DashboardSection>
  );
}

function ActionButton({ icon: Icon, label, onClick, disabled, primary = false }) {
  return <button type="button" onClick={onClick} disabled={disabled} className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-xs font-semibold transition disabled:opacity-50 ${primary ? "border-green-500/20 bg-green-500/10 text-green-400 hover:bg-green-500/20" : "border-next-cyan/20 bg-next-cyan/10 text-next-cyan hover:bg-next-cyan/20"}`}><Icon className="h-3.5 w-3.5" /> {label}</button>;
}

function RouteButton({ to, label, compact = false }) {
  return <Link to={to} title={label} aria-label={label} className={`inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-lg border border-border bg-secondary text-xs text-muted-foreground transition hover:border-foreground/20 hover:text-foreground ${compact ? "w-9 px-0" : "gap-1.5 px-3"}`}>{compact ? <ExternalLink className="h-3.5 w-3.5" /> : <><ExternalLink className="h-3.5 w-3.5" /> {label}</>}</Link>;
}

export function TodayOperationalGrid({ operations, clientsById, cyclesById, responsibleDirectory = [] }) {
  const cards = [];
  if (operations.overduePieces.length) cards.push({
    key: "overdue-pieces", title: "Entregáveis atrasados", icon: AlertTriangle, tone: "text-red-400",
    content: operations.overduePieces.slice(0, 6).map((piece) => ({ id: piece.id, title: piece.nome_peca, detail: `${clientsById.get(piece.cliente_id)?.nome || "Sem cliente"} · ${responsibleIdentity(piece, responsibleDirectory).name}`, deadline: `Prazo: ${formatDate(piece.prazo)}`, to: `/os/pecas?peca=${encodeURIComponent(piece.id)}` })),
  });
  if (operations.recordings.length) cards.push({
    key: "recordings", title: "Gravações de hoje", icon: Video, tone: "text-next-cyan",
    content: operations.recordings.slice(0, 6).map(({ task }) => ({ id: task.id, title: task.titulo, detail: `${clientsById.get(task.cliente_id)?.nome || "Sem cliente"} · ${responsibleIdentity(task, responsibleDirectory).name}`, deadline: "Hoje", to: `/os/tarefas?tarefa=${encodeURIComponent(task.id)}` })),
  });
  if (operations.approvals.length) cards.push({
    key: "approvals", title: "Aprovações pendentes", icon: Check, tone: "text-next-purple",
    content: operations.approvals.slice(0, 6).map((piece) => ({ id: piece.id, title: piece.nome_peca, detail: `${clientsById.get(piece.cliente_id)?.nome || "Sem cliente"} · ${responsibleIdentity(piece, responsibleDirectory).name}`, deadline: formatDate(piece.prazo), to: `/os/pecas?peca=${encodeURIComponent(piece.id)}` })),
  });
  if (operations.deliveries.length) cards.push({
    key: "deliveries", title: "Entregas próximas", icon: CalendarClock, tone: "text-yellow-400",
    content: operations.deliveries.slice(0, 6).map((delivery) => ({ id: `${delivery.kind}-${delivery.id}`, title: delivery.title, detail: delivery.kind === "piece" ? clientDisplayName(clientsById.get(delivery.record.cliente_id), "Sem cliente") : compactCycleLabel(cyclesById.get(delivery.record.ciclo_mensal_id)), deadline: formatDate(delivery.deadline), to: delivery.kind === "piece" ? `/os/pecas?peca=${encodeURIComponent(delivery.id)}` : `/os/tarefas?tarefa=${encodeURIComponent(delivery.id)}` })),
  });
  if (operations.blocked.length) cards.push({
    key: "blocked", title: "Bloqueios", icon: AlertTriangle, tone: "text-orange-400",
    content: operations.blocked.slice(0, 6).map(({ task, blockers }) => ({ id: task.id, title: task.titulo, detail: blockers.length ? `${blockers.length} dependência(s) pendente(s)` : "Bloqueio registrado na tarefa", deadline: responsibleIdentity(task, responsibleDirectory).name, to: `/os/tarefas?tarefa=${encodeURIComponent(task.id)}` })),
  });

  if (!cards.length) return null;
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
