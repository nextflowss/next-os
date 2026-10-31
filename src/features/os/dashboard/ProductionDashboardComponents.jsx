import { Link } from "react-router-dom";
import { AlertTriangle, ArrowRight, CalendarDays, CheckCircle2, CircleAlert, Clock3, Info, Trophy, UserRound } from "lucide-react";
import { humanMonthRef } from "@/lib/nextos";
import { formatCycleOperationalIssues } from "@/services/producao/production-state";
import { clientDisplayName } from "@/lib/client-display";
import { formatTrackedMinutes } from "@/features/os/dashboard/time-performance";

const KPI_TONES = {
  cyan: "border-next-cyan/20 bg-next-cyan/5 text-next-cyan",
  pink: "border-next-pink/20 bg-next-pink/5 text-next-pink",
  purple: "border-next-purple/20 bg-next-purple/5 text-next-purple",
  yellow: "border-yellow-500/20 bg-yellow-500/5 text-yellow-400",
  red: "border-red-500/20 bg-red-500/5 text-red-400",
  green: "border-green-500/20 bg-green-500/5 text-green-400",
};

const HEALTH_STYLE = {
  bloqueado: "border-orange-500/20 bg-orange-500/10 text-orange-400",
  atrasado: "border-red-500/20 bg-red-500/10 text-red-400",
  atencao: "border-yellow-500/20 bg-yellow-500/10 text-yellow-400",
  saudavel: "border-next-cyan/20 bg-next-cyan/10 text-next-cyan",
  concluido: "border-green-500/20 bg-green-500/10 text-green-400",
};

const HEALTH_LABEL = {
  bloqueado: "Bloqueado",
  atrasado: "Atrasado",
  atencao: "Atenção",
  saudavel: "Saudável",
  concluido: "Concluído",
};

const CYCLE_STATUS_LABEL = {
  planejamento: "Planejamento",
  em_andamento: "Em andamento",
  revisao: "Em andamento",
  aprovacao: "Em andamento",
  concluido: "Concluído",
  atrasado: "Em andamento",
  cancelado: "Cancelado",
};

function formatDate(value) {
  if (!value) return "Sem prazo";
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

function Count({ value, partial }) {
  return <>{partial ? `≥${value}` : value}</>;
}

export function DataScopeNotice({ scope, partialError = false, partialLoading = false }) {
  if (partialError) {
    return (
      <div role="status" className="flex items-start gap-2 rounded-xl border border-yellow-500/20 bg-yellow-500/5 px-3 py-2 text-xs text-yellow-300">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        Parte dos dados não pôde ser atualizada. As seções abaixo usam somente os registros carregados; tente atualizar novamente.
      </div>
    );
  }
  if (partialLoading) {
    return (
      <div role="status" className="flex items-start gap-2 rounded-xl border border-next-cyan/20 bg-next-cyan/5 px-3 py-2 text-xs text-next-cyan">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        Carregamento parcial em andamento. As seções serão atualizadas conforme as consultas terminarem.
      </div>
    );
  }
  if (!scope.potentiallyTruncated) return null;
  return (
    <div className="flex items-start gap-2 rounded-xl border border-yellow-500/20 bg-yellow-500/5 px-3 py-2 text-xs text-yellow-300">
      <Info className="mt-0.5 h-4 w-4 shrink-0" />
      Dados parciais: ao menos uma consulta atingiu o limite de {scope.limit} registros. As contagens são mínimos do conjunto carregado.
    </div>
  );
}

export function DashboardSection({ title, description = "", action = null, children, className = "" }) {
  return (
    <section className={`os-surface rounded-2xl border border-border bg-card ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
        <div>
          <h2 className="text-sm font-bold text-foreground">{title}</h2>
          {description ? <p className="mt-1 text-xs text-muted-foreground">{description}</p> : null}
        </div>
        {action}
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

export function ProductionKpiGrid({ items, partialByEntity = {} }) {
  return (
    <div className="os-dashboard-kpis grid grid-cols-4 gap-1.5 sm:gap-3">
      {items.map(({ icon: Icon, label, value, tone = "pink", to, entity, help }) => (
        <Link
          key={label}
          to={to}
          aria-label={`${label}: ${partialByEntity[entity] ? `pelo menos ${value}` : value}. Abrir módulo relacionado`}
          title={help || label}
          className={`os-kpi-card group min-w-0 rounded-xl border px-2 py-2.5 transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-next-pink/60 sm:p-3 ${KPI_TONES[tone] || KPI_TONES.pink}`}
        >
          <div className="mb-1 hidden items-center justify-between sm:flex">
            <Icon className="h-4 w-4" />
            <ArrowRight className="h-3.5 w-3.5 opacity-40 transition group-hover:translate-x-0.5" />
          </div>
          <p className="break-words text-xl font-black"><Count value={value} partial={partialByEntity[entity]} /></p>
          <p className="mt-0.5 break-words text-[10px] leading-tight text-muted-foreground sm:text-xs">{label}</p>
          {help ? <span className="sr-only">{help}</span> : null}
        </Link>
      ))}
    </div>
  );
}

function compactCycleContext(item) {
  const cycleName = String(item?.cycle?.nome_ciclo || "").trim();
  const clientName = clientDisplayName(item?.client, "");
  const monthLabel = item?.cycle?.mes_referencia ? humanMonthRef(item.cycle.mes_referencia) : "";
  const normalizedCycle = cycleName.toLocaleLowerCase("pt-BR");
  const repeatsClient = clientName && normalizedCycle.includes(clientName.toLocaleLowerCase("pt-BR"));
  const repeatsMonth = monthLabel && normalizedCycle.includes(monthLabel.toLocaleLowerCase("pt-BR"));
  return [
    cycleName && !repeatsClient && !repeatsMonth ? cycleName : "",
    monthLabel || "Sem competência",
    CYCLE_STATUS_LABEL[item?.cycle?.status_do_ciclo] || item?.cycle?.status_do_ciclo,
  ].filter(Boolean).join(" · ");
}

export function CycleHealthList({ items }) {
  if (!items.length) return <CompactEmpty message="Nenhum ciclo ativo no conjunto carregado." />;
  return (
    <div className="space-y-3">
      {items.map((item) => {
        const taskProgress = item.tasks.total ? Math.round((item.tasks.completed / item.tasks.total) * 100) : 0;
        const pieceProgress = item.pieces.total ? Math.round((item.pieces.completed / item.pieces.total) * 100) : 0;
        return (
          <Link key={item.cycle.id} to="/os/ciclos" className="block rounded-xl border border-border bg-secondary/40 p-4 transition hover:border-next-pink/30 hover:bg-secondary/70">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">{clientDisplayName(item.client, "Sem cliente")}</p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">{compactCycleContext(item)}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Responsável: <span className={item.responsible?.unassigned || item.responsible?.inactive ? "font-semibold text-orange-400" : "text-foreground"}>{item.responsible?.name || "Sem responsável"}{item.responsible?.inactive ? " · sem acesso ativo" : ""}</span>
                </p>
              </div>
              <span className={`rounded-full border px-2 py-1 text-xs font-medium ${HEALTH_STYLE[item.health] || "border-border text-muted-foreground"}`}>
                {HEALTH_LABEL[item.health] || item.health}
              </span>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Progress label="Tarefas" value={taskProgress} detail={`${item.tasks.completed}/${item.tasks.total}`} />
              <Progress label="Entregáveis" value={pieceProgress} detail={`${item.pieces.completed}/${item.pieces.total}`} />
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
              <span className={item.overdue || item.blocked ? "text-red-400" : "text-muted-foreground"}>{formatCycleOperationalIssues(item)}</span>
              <span className="text-muted-foreground">Data limite: {formatDate(item.cycle.prazo_do_mes)}</span>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function Progress({ label, value, detail }) {
  return (
    <div>
      <div className="mb-1.5 flex justify-between text-[11px] text-muted-foreground"><span>{label}</span><span>{detail} · {value}%</span></div>
      <div className="h-1.5 overflow-hidden rounded-full bg-foreground/10">
        <div className="h-full rounded-full bg-gradient-to-r from-next-pink to-next-cyan" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </div>
    </div>
  );
}

export function WorkloadByOwner({ items }) {
  if (!items.length) return <CompactEmpty message="Nenhuma carga operacional aberta." />;
  return (
    <div className="space-y-2">
      {items.map((item) => (
        <div key={item.key} className="rounded-xl border border-border bg-secondary/40 p-3">
          <div className="flex items-center gap-2">
            <UserRound className={`h-4 w-4 ${item.key === "__unassigned__" || item.inactive ? "text-orange-400" : "text-next-cyan"}`} />
            <p className={`text-sm font-semibold ${item.key === "__unassigned__" || item.inactive ? "text-orange-400" : "text-foreground"}`}>{item.owner}{item.inactive ? " · sem acesso ativo" : ""}</p>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-5">
            <MiniMetric label="Abertas" value={item.openTasks} />
            <MiniMetric label="Hoje" value={item.dueToday} />
            <MiniMetric label="Atrasadas" value={item.overdue} danger={item.overdue > 0} />
            <MiniMetric label="Bloqueadas" value={item.blocked} danger={item.blocked > 0} />
            <MiniMetric label="Entregáveis em andamento" value={item.piecesInProgress} />
          </div>
        </div>
      ))}
    </div>
  );
}

function MiniMetric({ label, value, danger = false }) {
  return <div className="rounded-lg border border-border bg-card/60 px-2 py-2"><p className={`font-bold ${danger ? "text-red-400" : "text-foreground"}`}>{value}</p><p className="text-muted-foreground">{label}</p></div>;
}

function estimateTone(status) {
  if (status === "acima") return "text-red-400";
  if (status === "atencao") return "text-yellow-400";
  if (status === "dentro") return "text-green-400";
  return "text-muted-foreground";
}

function EstimateLine({ actualMinutes, estimatedMinutes, status }) {
  return (
    <p className="mt-1 text-[11px] text-muted-foreground">
      <span className="font-semibold text-foreground">{formatTrackedMinutes(actualMinutes)}</span> realizado
      {estimatedMinutes > 0 ? <> · <span className={estimateTone(status)}>{formatTrackedMinutes(estimatedMinutes)} estimado</span></> : " · sem estimativa"}
    </p>
  );
}

function deadlineRateTone(rate) {
  if (rate == null) return "text-muted-foreground";
  if (rate >= 90) return "text-green-400";
  if (rate >= 70) return "text-yellow-400";
  return "text-red-400";
}

function deadlineRateBar(rate) {
  if (rate == null) return "bg-muted-foreground/30";
  if (rate >= 90) return "bg-green-400";
  if (rate >= 70) return "bg-yellow-400";
  return "bg-red-400";
}

export function TeamPerformancePanel({ data, timeUnavailable = false }) {
  if (!data?.rows?.length) return <CompactEmpty message="Ainda não há tarefas atribuídas suficientes para montar o desempenho da equipe." />;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <MiniMetric label="Concluídas" value={data.summary.completedTasks} />
        <MiniMetric label="No prazo" value={data.summary.onTimeCompleted} />
        <MiniMetric label="Atrasadas em aberto" value={data.summary.overdueOpen} danger={data.summary.overdueOpen > 0} />
        <MiniMetric label="Índice geral de prazo" value={data.summary.deadlineRate == null ? "—" : `${data.summary.deadlineRate}%`} danger={data.summary.deadlineRate != null && data.summary.deadlineRate < 70} />
      </div>

      <div className="rounded-xl border border-next-cyan/15 bg-next-cyan/[0.035] px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
        O ranking usa apenas o índice de prazo. Horas trabalhadas aparecem como carga real e não aumentam a posição. Empate: menos atrasos abertos e depois maior volume concluído.
      </div>

      <div className="space-y-2">
        {data.rows.slice(0, 10).map((item) => (
          <div key={item.id} className="rounded-xl border border-border bg-secondary/35 p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-black ${item.rank === 1 ? "border-next-pink/30 bg-next-pink/10 text-next-pink" : "border-border bg-card text-muted-foreground"}`}>
                  {item.rank === 1 ? <Trophy className="h-3.5 w-3.5" /> : item.rank ?? "—"}
                </div>
                <div className="min-w-0">
                  <p className={`truncate text-sm font-bold ${item.inactive ? "text-orange-400" : "text-foreground"}`}>
                    {item.name}{item.inactive ? " · sem acesso ativo" : ""}
                  </p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">
                    {item.sampleLabel}
                    {item.sharedTasks ? ` · ${item.sharedTasks} compartilhada(s)` : ""}
                    {item.unverifiedCompleted ? ` · ${item.unverifiedCompleted} concluída(s) sem data` : ""}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <p className={`text-lg font-black ${deadlineRateTone(item.deadlineRate)}`}>{item.deadlineRate == null ? "—" : `${item.deadlineRate}%`}</p>
                <p className="text-[10px] text-muted-foreground">índice de prazo</p>
              </div>
            </div>

            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-foreground/10">
              <div className={`h-full rounded-full ${deadlineRateBar(item.deadlineRate)}`} style={{ width: `${Math.max(0, Math.min(100, item.deadlineRate ?? 0))}%` }} />
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <MiniMetric label="Concluídas" value={item.completedTasks} />
              <MiniMetric label="No prazo" value={item.onTimeCompleted} />
              <MiniMetric label="Atrasadas" value={item.overdueOpen} danger={item.overdueOpen > 0} />
              <MiniMetric label="Horas reais" value={timeUnavailable ? "—" : formatTrackedMinutes(item.actualMinutes)} />
            </div>

            {item.sampleLow ? <p className="mt-2 text-[10px] text-yellow-400">Amostra baixa: evite tirar conclusão de desempenho com menos de 3 prazos avaliados.</p> : null}
          </div>
        ))}
      </div>

      <p className="text-[10px] leading-relaxed text-muted-foreground">
        Tarefas compartilhadas aparecem para todos os responsáveis envolvidos. Conclusões sem data registrada contam no volume, mas ficam fora do índice de prazo.
      </p>
    </div>
  );
}

export function TimePerformancePanel({ data, truncated = false }) {
  if (!data?.entries) return <CompactEmpty message="Nenhuma hora real apontada nesta competência." />;

  const variance = data.overall?.varianceMinutes;
  return (
    <div className="space-y-4">
      {truncated ? (
        <div className="rounded-xl border border-yellow-500/20 bg-yellow-500/5 px-3 py-2 text-xs text-yellow-300">
          O período atingiu o limite de leitura. Os totais abaixo são mínimos do conjunto carregado.
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <MiniMetric label="Horas reais" value={formatTrackedMinutes(data.totalActualMinutes)} />
        <MiniMetric label="Estimado nas tarefas apontadas" value={data.totalEstimatedMinutes ? formatTrackedMinutes(data.totalEstimatedMinutes) : "—"} />
        <MiniMetric
          label="Diferença realizado × estimado"
          value={variance == null ? "—" : (variance > 0 ? "+" : variance < 0 ? "−" : "") + formatTrackedMinutes(Math.abs(variance))}
          danger={variance > 0}
        />
        <MiniMetric label="Tarefas com horas" value={data.trackedTasks} />
      </div>

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Comparação operacional de tempo, não nota de funcionário. A estimativa é somada uma vez por tarefa que recebeu apontamento.
      </p>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
        <div className="rounded-xl border border-border bg-secondary/30 p-3">
          <div className="mb-3 flex items-center gap-2"><UserRound className="h-4 w-4 text-next-cyan" /><p className="text-xs font-bold text-foreground">Horas por pessoa</p></div>
          <div className="space-y-2">
            {data.byOwner.slice(0, 6).map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card/60 px-3 py-2">
                <div className="min-w-0"><p className="truncate text-xs font-semibold text-foreground">{item.name}</p><p className="text-[10px] text-muted-foreground">{item.entries} apontamento(s)</p></div>
                <p className="shrink-0 text-sm font-black text-next-cyan">{formatTrackedMinutes(item.actualMinutes)}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-secondary/30 p-3">
          <div className="mb-3 flex items-center gap-2"><Clock3 className="h-4 w-4 text-next-pink" /><p className="text-xs font-bold text-foreground">Tarefas com mais tempo</p></div>
          <div className="space-y-2">
            {data.byTask.slice(0, 6).map((item) => (
              <div key={item.id} className="rounded-lg border border-border bg-card/60 px-3 py-2">
                <p className="truncate text-xs font-semibold text-foreground">{item.title}</p>
                <EstimateLine {...item} />
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-secondary/30 p-3">
          <div className="mb-3 flex items-center gap-2"><Clock3 className="h-4 w-4 text-next-purple" /><p className="text-xs font-bold text-foreground">Projetos</p></div>
          {data.byProject.length ? <div className="space-y-2">
            {data.byProject.slice(0, 6).map((item) => (
              <div key={item.id} className="rounded-lg border border-border bg-card/60 px-3 py-2">
                <p className="truncate text-xs font-semibold text-foreground">{item.name}</p>
                <EstimateLine {...item} />
              </div>
            ))}
          </div> : <p className="text-xs text-muted-foreground">Nenhum apontamento vinculado a projeto nesta competência.</p>}
        </div>
      </div>
    </div>
  );
}

export function PiecePipeline({ stages, cancelled = 0 }) {
  return (
    <div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
        {stages.map((stage, index) => (
          <Link key={stage.value} to="/os/pecas" className="relative rounded-xl border border-border bg-secondary/40 p-3 transition hover:border-next-cyan/30">
            <p className="text-xl font-black text-foreground">{stage.count}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">{stage.label}</p>
            {index < stages.length - 1 ? <ArrowRight className="absolute -right-2 top-1/2 z-10 hidden h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground xl:block" /> : null}
          </Link>
        ))}
      </div>
      {cancelled > 0 ? <p className="mt-3 text-xs text-muted-foreground">{cancelled} entregável(is) cancelado(s), fora do fluxo ativo.</p> : null}
    </div>
  );
}

export function WeeklyDeliveries({ data }) {
  const items = [
    { label: "Previstas", value: data.planned, tone: "text-foreground" },
    { label: "Concluídas", value: data.completed, tone: "text-green-400" },
    { label: "Pendentes", value: data.pending, tone: "text-yellow-400" },
    { label: "Atrasadas", value: data.overdue, tone: "text-red-400" },
  ];
  return (
    <div>
      <div className="mb-3 flex items-center gap-2 text-xs text-muted-foreground"><CalendarDays className="h-4 w-4" /> {formatDate(data.weekStart)} a {formatDate(data.weekEnd)}</div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {items.map((item) => <div key={item.label} className="rounded-xl border border-border bg-secondary/40 p-3"><p className={`text-xl font-black ${item.tone}`}>{item.value}</p><p className="text-xs text-muted-foreground">{item.label}</p></div>)}
      </div>
      {data.planned === 0 ? <p className="mt-3 text-xs text-muted-foreground">Nenhum entregável ou publicação com prazo nesta semana.</p> : null}
    </div>
  );
}

export function OperationalAlerts({ data }) {
  const alerts = [
    { label: "Tarefas atrasadas", value: data.overdueTasks, detail: data.maxOverdueTaskDays ? `Maior atraso: ${data.maxOverdueTaskDays} dia(s)` : "Sem atraso", danger: data.overdueTasks > 0, to: "/os/tarefas" },
    { label: "Entregáveis atrasados", value: data.overduePieces, detail: data.maxOverduePieceDays ? `Maior atraso: ${data.maxOverduePieceDays} dia(s)` : "Sem atraso", danger: data.overduePieces > 0, to: "/os/pecas" },
    { label: "Dependências bloqueantes", value: data.blockingDependencies, detail: `${data.blockedTasks} tarefa(s) afetada(s)`, danger: data.blockedTasks > 0, to: "/os/tarefas" },
    { label: "Ciclos com risco", value: data.riskyCycles, detail: "Bloqueio, atraso ou atenção", danger: data.riskyCycles > 0, to: "/os/ciclos" },
    { label: "Entregáveis parados", value: data.stalledPieces, detail: "Sem atualização há mais de 7 dias", danger: data.stalledPieces > 0, to: "/os/pecas" },
    { label: "Sem responsável", value: data.ownerlessTasks, detail: "Tarefas abertas sem responsável", danger: data.ownerlessTasks > 0, to: "/os/tarefas" },
  ];
  if (!alerts.some((item) => item.value > 0)) return <CompactEmpty message="Nenhum gargalo relevante no conjunto carregado." success />;
  return (
    <div className="grid grid-cols-2 gap-2 xl:grid-cols-3 2xl:grid-cols-6">
      {alerts.map((item) => (
        <Link key={item.label} to={item.to} className={`rounded-xl border p-3 transition hover:brightness-110 ${item.danger ? "border-red-500/20 bg-red-500/5" : "border-border bg-secondary/40"}`}>
          <div className="flex items-center justify-between"><p className="text-xs font-semibold text-foreground">{item.label}</p>{item.danger ? <CircleAlert className="h-4 w-4 text-red-400" /> : null}</div>
          <p className={`mt-2 text-xl font-black ${item.danger ? "text-red-400" : "text-foreground"}`}>{item.value}</p>
          <p className="mt-1 text-[10px] text-muted-foreground">{item.detail}</p>
        </Link>
      ))}
    </div>
  );
}

export function CompactEmpty({ message, success = false }) {
  return (
    <div className={`flex items-center gap-2 rounded-xl border px-3 py-3 text-sm ${success ? "border-green-500/20 bg-green-500/5 text-green-400" : "border-border bg-secondary/40 text-muted-foreground"}`}>
      {success ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <Info className="h-4 w-4 shrink-0" />}
      {message}
    </div>
  );
}
