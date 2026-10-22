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
  WeeklyDeliveries,
  WorkloadByOwner,
} from "@/features/os/dashboard/ProductionDashboardComponents";
import { buildProductionOverview, localDateKey } from "@/features/os/dashboard/production-dashboard";
import { buildManagementCharts } from "@/features/os/dashboard/management-charts.data";
import { CycleHealthChart, DeadlineTrendChart, PipelineChart, TeamWorkloadChart } from "@/features/os/dashboard/ManagementCharts";
import { useDashboardPageData } from "@/hooks/next-os/useNextOS";

function useCurrentDateKey() {
  const [today, setToday] = useState(() => localDateKey());
  useEffect(() => {
    const timer = window.setInterval(() => setToday(localDateKey()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return today;
}

export default function OSDashboard() {
  const today = useCurrentDateKey();
  const {
    clientes,
    ciclos,
    tarefas,
    pecas,
    responsibleDirectory = [],
    scope,
    isLoading,
    isFetching,
    error,
    partialError,
    partialLoading,
    refetchAll,
  } = useDashboardPageData();
  const overview = useMemo(() => buildProductionOverview({ clientes, ciclos, tarefas, pecas, responsibleDirectory, today }), [clientes, ciclos, tarefas, pecas, responsibleDirectory, today]);
  const charts = useMemo(() => buildManagementCharts({ overview, pecas, today }), [overview, pecas, today]);
  const partialByEntity = {
    clientes: scope.truncated.includes("clientes"),
    ciclos: scope.truncated.includes("ciclos"),
    tarefas: scope.truncated.includes("tarefas"),
    pecas: scope.truncated.includes("pecas"),
    atrasos: scope.truncated.includes("tarefas") || scope.truncated.includes("pecas"),
  };
  const kpis = [
    { icon: RefreshCw, label: "Ciclos ativos", value: overview.kpis.activeCycles, tone: "pink", to: "/os/ciclos", entity: "ciclos", help: "Operação mensal em curso" },
    { icon: AlertTriangle, label: "Prazos vencidos", value: overview.kpis.overdueDeadlines, tone: "red", to: "/os/hoje", entity: "atrasos", help: "Tarefas e entregáveis pendentes com prazo vencido" },
    { icon: Film, label: "Em produção", value: overview.kpis.piecesInProduction, tone: "purple", to: "/os/pecas", entity: "pecas", help: "Entregáveis em edição e revisão" },
    { icon: CheckCircle2, label: "Aprovações", value: overview.kpis.pendingApprovals, tone: "green", to: "/os/pecas", entity: "pecas", help: "Aguardando retorno do cliente" },
  ];
  const cycleItems = overview.cycleHealth.slice(0, 8);

  return (
    <div className="os-page space-y-6">
      <header className="os-page-header flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-foreground sm:text-3xl">Visão Geral</h1>
          <p className="mt-1 text-sm text-muted-foreground">Painel gerencial com indicadores e gráficos dos dados reais da operação</p>
        </div>
        <button type="button" onClick={() => void refetchAll()} disabled={isFetching} className="inline-flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground transition hover:opacity-80 disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} /> Atualizar
        </button>
      </header>

      {isLoading ? <LoadingBlock heightClassName="h-64" /> : error ? (
        <ErrorBlock message="Não foi possível carregar o painel de gestão." onRetry={() => void refetchAll()} />
      ) : (
        <>
          <ProductionKpiGrid items={kpis} partialByEntity={partialByEntity} />
          <DataScopeNotice scope={scope} partialError={partialError} partialLoading={partialLoading} />

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <div className="xl:col-span-2">
              <DashboardSection title="Prazos de entrega · 6 semanas" description="Volume previsto e status atual dos entregáveis agrupados pelo prazo."
                action={<Link to="/os/pecas" className="text-xs font-semibold text-next-pink hover:text-foreground">Entregáveis →</Link>}>
                <DeadlineTrendChart items={charts.deadlines} hasData={charts.hasDeadlines} />
              </DashboardSection>
            </div>
            <DashboardSection title="Saúde dos ciclos" description="Distribuição real dos ciclos ativos por nível de atenção.">
              <CycleHealthChart items={charts.health} />
            </DashboardSection>
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <DashboardSection title="Etapas dos entregáveis" description="Quantidade atual em cada etapa do fluxo; não é um gráfico de evolução histórica.">
              <PipelineChart items={charts.pipeline} />
            </DashboardSection>
            <DashboardSection title="Carga por responsável" description="Tarefas abertas e atrasadas de até seis responsáveis."
              action={<Link to="/os/tarefas" className="text-xs font-semibold text-next-pink hover:text-foreground">Tarefas →</Link>}>
              <TeamWorkloadChart items={charts.workload} />
            </DashboardSection>
          </div>

          <DashboardSection
            title="Saúde da operação"
            description="Ciclos que merecem atenção aparecem primeiro."
            action={<Link to="/os/ciclos" className="text-xs font-semibold text-next-pink hover:text-foreground">Ver todos →</Link>}
          >
            <CycleHealthList items={cycleItems} />
            {overview.cycleHealth.length > 8 ? <p className="mt-3 text-xs text-muted-foreground">Mais {overview.cycleHealth.length - 8} ciclo(s) ativos.</p> : null}
          </DashboardSection>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <DashboardSection
              title="Capacidade da equipe"
              description="Carga aberta por responsável para redistribuir trabalho quando necessário."
              action={<Link to="/os/tarefas" className="text-xs font-semibold text-next-pink hover:text-foreground">Abrir tarefas →</Link>}
            >
              <WorkloadByOwner items={overview.workload.slice(0, 6)} />
              {overview.workload.length > 6 ? <p className="mt-3 text-xs text-muted-foreground">Mais {overview.workload.length - 6} responsável(is).</p> : null}
            </DashboardSection>

            <DashboardSection
              title="Entregas da semana"
              description="O que estava previsto, o que foi concluído e o que precisa de atenção."
              action={<Link to="/os/pecas" className="text-xs font-semibold text-next-pink hover:text-foreground">Abrir entregáveis →</Link>}
            >
              <WeeklyDeliveries data={overview.weeklyDeliveries} />
            </DashboardSection>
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
            action={<Link to="/os/pecas" className="text-xs font-semibold text-next-pink hover:text-foreground">Abrir board →</Link>}
          >
            <PiecePipeline stages={overview.pipeline} cancelled={overview.cancelledPieces} />
          </DashboardSection>
        </>
      )}
    </div>
  );
}
