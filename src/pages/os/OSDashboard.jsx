// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Film,
  LockKeyhole,
  PlayCircle,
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
  const partialByEntity = {
    clientes: scope.truncated.includes("clientes"),
    ciclos: scope.truncated.includes("ciclos"),
    tarefas: scope.truncated.includes("tarefas"),
    pecas: scope.truncated.includes("pecas"),
  };
  const kpis = [
    { icon: RefreshCw, label: "Ciclos ativos", value: overview.kpis.activeCycles, tone: "pink", to: "/os/ciclos", entity: "ciclos", help: "Planejamento até aprovação" },
    { icon: PlayCircle, label: "Tarefas em andamento", value: overview.kpis.tasksInProgress, tone: "cyan", to: "/os/tarefas", entity: "tarefas" },
    { icon: AlertTriangle, label: "Tarefas atrasadas", value: overview.kpis.overdueTasks, tone: "red", to: "/os/tarefas", entity: "tarefas" },
    { icon: LockKeyhole, label: "Tarefas bloqueadas", value: overview.kpis.blockedTasks, tone: "yellow", to: "/os/tarefas", entity: "tarefas" },
    { icon: Film, label: "Peças em produção", value: overview.kpis.piecesInProduction, tone: "purple", to: "/os/pecas", entity: "pecas", help: "Produção e revisão interna" },
    { icon: CheckCircle2, label: "Aprovações pendentes", value: overview.kpis.pendingApprovals, tone: "green", to: "/os/pecas", entity: "pecas" },
  ];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-foreground sm:text-3xl">Visão Geral</h1>
          <p className="mt-1 text-sm text-muted-foreground">Como está a operação da agência · saúde, capacidade e gargalos</p>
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

          <DashboardSection
            title="Saúde dos ciclos ativos"
            description="Saúde derivada das tarefas e peças; o status canônico permanece separado."
            action={<Link to="/os/ciclos" className="text-xs font-semibold text-next-pink hover:text-foreground">Abrir ciclos →</Link>}
          >
            <CycleHealthList items={overview.cycleHealth.slice(0, 12)} />
            {overview.cycleHealth.length > 12 ? <p className="mt-3 text-xs text-muted-foreground">Mais {overview.cycleHealth.length - 12} ciclo(s) no conjunto carregado.</p> : null}
          </DashboardSection>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <DashboardSection
              title="Carga por responsável"
              description="Distribuição operacional para apoiar capacidade, sem ranking de desempenho."
              action={<Link to="/os/tarefas" className="text-xs font-semibold text-next-pink hover:text-foreground">Abrir tarefas →</Link>}
            >
              <WorkloadByOwner items={overview.workload.slice(0, 12)} />
              {overview.workload.length > 12 ? <p className="mt-3 text-xs text-muted-foreground">Mais {overview.workload.length - 12} responsável(is) no conjunto carregado.</p> : null}
            </DashboardSection>

            <DashboardSection
              title="Entregas da semana"
              description="Peças e tarefas avulsas de publicação, sem duplicar tarefas vinculadas a peças."
              action={<Link to="/os/pecas" className="text-xs font-semibold text-next-pink hover:text-foreground">Abrir peças →</Link>}
            >
              <WeeklyDeliveries data={overview.weeklyDeliveries} />
            </DashboardSection>
          </div>

          <DashboardSection
            title="Funil operacional das peças"
            description="Distribuição pelos estados canônicos atuais; nenhuma etapa nova é persistida."
            action={<Link to="/os/pecas" className="text-xs font-semibold text-next-pink hover:text-foreground">Abrir board →</Link>}
          >
            <PiecePipeline stages={overview.pipeline} cancelled={overview.cancelledPieces} />
          </DashboardSection>

          <DashboardSection
            title="Atrasos e gargalos"
            description="Resumo agregado. O detalhe operacional permanece em Hoje, Tarefas, Ciclos e Peças."
          >
            <OperationalAlerts data={overview.bottlenecks} />
          </DashboardSection>
        </>
      )}
    </div>
  );
}
