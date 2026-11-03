// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Film,
  RefreshCw,
} from "lucide-react";

import { ErrorBlock, LoadingBlock } from "@/components/shared/PageState";
import {
  CycleHealthList,
  DashboardSection,
  DataScopeNotice,
  OperationalAlerts,
  PiecePipeline,
  ProductionKpiGrid,
  TeamPerformancePanel,
  TimePerformancePanel,
  WeeklyDeliveries,
  WorkloadByOwner,
} from "@/features/os/dashboard/ProductionDashboardComponents";
import { buildProductionOverview, localDateKey } from "@/features/os/dashboard/production-dashboard";
import { buildManagementCharts } from "@/features/os/dashboard/management-charts.data";
import { CycleHealthChart, DeadlineTrendChart, PipelineChart, TeamWorkloadChart } from "@/features/os/dashboard/ManagementCharts";
import { useDashboardPageData } from "@/hooks/next-os/useNextOS";
import { ListToolbar } from "@/components/os/ListToolbar";
import { selectDashboardMonth, compactMonthLabel } from "@/features/os/dashboard/monthly-dashboard";
import { buildTimePerformance } from "@/features/os/dashboard/time-performance";
import { buildTeamPerformance } from "@/features/os/dashboard/team-performance";
import { useAuth } from "@/lib/AuthContext";
import { OPERATIONAL_WINDOW_KEY, dateInOperationalWindow } from "@/features/os/operational-window";

function useCurrentDateKey() {
  const [today, setToday] = useState(() => localDateKey());
  useEffect(() => {
    const timer = window.setInterval(() => setToday(localDateKey()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return today;
}

export default function OSDashboard() {
  const { isAdmin } = useAuth();
  const today = useCurrentDateKey();
  const [month, setMonth] = useState(OPERATIONAL_WINDOW_KEY);
  const {
    clientes,
    ciclos,
    projetos = [],
    tarefas,
    pecas,
    timeEntries = [],
    timeScope = { limit: 1000, potentiallyTruncated: false },
    timeError = null,
    responsibleDirectory = [],
    scope,
    isLoading,
    isFetching,
    error,
    partialError,
    partialLoading,
    refetchAll,
  } = useDashboardPageData(month);
  const monthData = useMemo(() => selectDashboardMonth({ ciclos, projetos, tarefas, pecas, month, today }), [ciclos, projetos, tarefas, pecas, month, today]);
  const overview = useMemo(() => buildProductionOverview({ clientes, ciclos: monthData.ciclos, tarefas: monthData.tarefas, pecas: monthData.pecas, responsibleDirectory, today }), [clientes, monthData, responsibleDirectory, today]);
  const charts = useMemo(() => buildManagementCharts({ overview, pecas: monthData.pecas, today, month }), [overview, monthData.pecas, today, month]);
  const scopedTimeEntries = useMemo(() => month === OPERATIONAL_WINDOW_KEY
    ? timeEntries.filter((entry) => dateInOperationalWindow(entry.inicio_em, today))
    : timeEntries, [timeEntries, month, today]);
  const timePerformance = useMemo(() => buildTimePerformance({ entries: scopedTimeEntries, tasks: monthData.tarefas, projects: projetos, responsibleDirectory }), [scopedTimeEntries, monthData.tarefas, projetos, responsibleDirectory]);
  const teamPerformance = useMemo(() => buildTeamPerformance({ tasks: monthData.tarefas, entries: scopedTimeEntries, responsibleDirectory, today }), [monthData.tarefas, scopedTimeEntries, responsibleDirectory, today]);
  const partialByEntity = {
    clientes: scope.truncated.includes("clientes"),
    ciclos: scope.truncated.includes("ciclos"),
    tarefas: scope.truncated.includes("tarefas"),
    pecas: scope.truncated.includes("pecas"),
    atrasos: scope.truncated.includes("tarefas") || scope.truncated.includes("pecas"),
  };
  const kpis = [
    { icon: RefreshCw, label: "Ciclos", value: overview.kpis.activeCycles, tone: "pink", to: "/os/ciclos", entity: "ciclos", help: "Operação mensal em curso" },
    { icon: AlertTriangle, label: "Atrasos", value: overview.kpis.overdueDeadlines, tone: "red", to: "/os/hoje", entity: "atrasos", help: "Tarefas e entregáveis pendentes com prazo vencido" },
    { icon: Film, label: "Produção", value: overview.kpis.piecesInProduction, tone: "purple", to: `/os/pecas?mes=${month}`, entity: "pecas", help: "Entregáveis em edição e revisão" },
    { icon: CheckCircle2, label: "Aprovações", value: overview.kpis.pendingApprovals, tone: "green", to: `/os/pecas?mes=${month}`, entity: "pecas", help: "Aguardando retorno do cliente" },
  ];
  const cycleItems = overview.cycleHealth.slice(0, 8);

  return (
    <div className="os-page os-month-dashboard space-y-3">
      <ListToolbar title="Visão Geral" actions={<>
        <select value={month} onChange={(event) => setMonth(event.target.value)} aria-label="Período da visão geral" className="h-10 rounded-lg border border-border bg-secondary px-2 text-xs font-semibold">
          {monthData.months.map((key) => <option key={key} value={key}>{key === OPERATIONAL_WINDOW_KEY ? "Últimos 30 dias" : compactMonthLabel(key)}</option>)}
        </select>
        <button type="button" aria-label="Atualizar visão geral" title="Atualizar" onClick={() => void refetchAll()} disabled={isFetching} className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-secondary disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} /></button>
      </>} />

      {isLoading ? <LoadingBlock heightClassName="h-64" /> : error ? (
        <ErrorBlock message="Não foi possível carregar o painel de gestão." onRetry={() => void refetchAll()} />
      ) : (
        <>
          <ProductionKpiGrid items={kpis} partialByEntity={partialByEntity} />
          <DataScopeNotice scope={scope} partialError={partialError} partialLoading={partialLoading} />
          <p className="text-[11px] text-muted-foreground">{month === OPERATIONAL_WINDOW_KEY ? "Últimos 30 dias · itens ainda ativos continuam visíveis mesmo se começaram antes" : `Competência ${compactMonthLabel(month)} · status atual`}{monthData.undated ? ` · ${monthData.undated} registro(s) sem período fora do painel` : ""}</p>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <div className="xl:col-span-2">
              <DashboardSection title={month === OPERATIONAL_WINDOW_KEY ? "Prazos dos últimos 30 dias" : "Prazos do mês"}
                action={<Link to={`/os/pecas?mes=${month}`} className="text-xs font-semibold text-next-pink hover:text-foreground">Entregáveis →</Link>}>
                <DeadlineTrendChart items={charts.deadlines} hasData={charts.hasDeadlines} />
              </DashboardSection>
            </div>
            <DashboardSection title="Saúde dos ciclos">
              <CycleHealthChart items={charts.health} />
            </DashboardSection>
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <DashboardSection title="Entregáveis">
              <PipelineChart items={charts.pipeline} />
            </DashboardSection>
            <DashboardSection title="Equipe"
              action={<Link to="/os/tarefas" className="text-xs font-semibold text-next-pink hover:text-foreground">Tarefas →</Link>}>
              <TeamWorkloadChart items={charts.workload} />
            </DashboardSection>
          </div>

          <DashboardSection
            title="Horas reais × estimadas"
            description={month === OPERATIONAL_WINDOW_KEY ? "Tempo apontado nos últimos 30 dias, comparado com a estimativa das tarefas do período operacional." : "Tempo efetivamente apontado na competência, comparado com a estimativa das tarefas que já receberam horas."}
            action={<Link to="/os/tarefas" className="text-xs font-semibold text-next-pink hover:text-foreground">Registrar horas →</Link>}
          >
            {timeError ? (
              <div className="rounded-xl border border-yellow-500/20 bg-yellow-500/5 px-3 py-3 text-xs text-yellow-300">
                Não foi possível confirmar os apontamentos desta competência agora. Os demais indicadores do Dashboard continuam disponíveis.
              </div>
            ) : <TimePerformancePanel data={timePerformance} truncated={timeScope.potentiallyTruncated === true} />}
          </DashboardSection>

          {isAdmin ? <DashboardSection
            title="Desempenho da equipe"
            description="Ranking transparente por cumprimento de prazo, com volume concluído, atrasos e horas reais como contexto."
            action={<Link to="/os/tarefas" className="text-xs font-semibold text-next-pink hover:text-foreground">Abrir tarefas →</Link>}
          >
            <TeamPerformancePanel data={teamPerformance} timeUnavailable={Boolean(timeError)} />
          </DashboardSection> : null}

          <DashboardSection
            title="Saúde da operação"
            description="Ciclos que merecem atenção aparecem primeiro."
            action={<Link to="/os/ciclos" className="text-xs font-semibold text-next-pink hover:text-foreground">Ver todos →</Link>}
          >
            <CycleHealthList items={cycleItems} />
            {overview.cycleHealth.length > 8 ? <p className="mt-3 text-xs text-muted-foreground">Mais {overview.cycleHealth.length - 8} ciclo(s) ativos.</p> : null}
          </DashboardSection>

          <details className="rounded-xl border border-border bg-card p-3">
            <summary className="cursor-pointer text-sm font-semibold">Detalhes</summary>
            <div className="mt-3 space-y-3">
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            <DashboardSection
              title="Capacidade da equipe"
              description="Carga aberta por responsável para redistribuir trabalho quando necessário."
              action={<Link to="/os/tarefas" className="text-xs font-semibold text-next-pink hover:text-foreground">Abrir tarefas →</Link>}
            >
              <WorkloadByOwner items={overview.workload.slice(0, 6)} />
              {overview.workload.length > 6 ? <p className="mt-3 text-xs text-muted-foreground">Mais {overview.workload.length - 6} responsável(is).</p> : null}
            </DashboardSection>

            {[OPERATIONAL_WINDOW_KEY, today.slice(0, 7)].includes(month) ? <DashboardSection
              title="Entregas da semana"
              description="O que estava previsto, o que foi concluído e o que precisa de atenção."
              action={<Link to={`/os/pecas?mes=${month}`} className="text-xs font-semibold text-next-pink hover:text-foreground">Abrir entregáveis →</Link>}
            >
              <WeeklyDeliveries data={overview.weeklyDeliveries} />
            </DashboardSection> : null}
          </div>

          <DashboardSection
            title="Pontos de atenção"
            description="Somente gargalos que podem exigir uma decisão ou redistribuição."
          >
            <OperationalAlerts data={overview.bottlenecks} />
          </DashboardSection>

          <DashboardSection
            title="Fluxo dos entregáveis"
            description="Visão secundária de onde os entregáveis estão no processo."
            action={<Link to={`/os/pecas?mes=${month}`} className="text-xs font-semibold text-next-pink hover:text-foreground">Abrir board →</Link>}
          >
            <PiecePipeline stages={overview.pipeline} cancelled={overview.cancelledPieces} />
          </DashboardSection>
            </div>
          </details>
        </>
      )}
    </div>
  );
}
