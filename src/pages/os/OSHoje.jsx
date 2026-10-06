// @ts-nocheck
import { useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { queryClientInstance } from "@/lib/query-client";

import { concluirTarefa, iniciarTarefa } from "@/commands/producao/tarefa.commands";
import { ErrorBlock, LoadingBlock } from "@/components/shared/PageState";
import { DataScopeNotice } from "@/features/os/dashboard/ProductionDashboardComponents";
import {
  TodayAgenda,
  TodayFilters,
  TodayOperationalGrid,
  TodaySummary,
  TodayTaskQueue,
} from "@/features/os/dashboard/TodayTaskQueue";
import {
  buildTodayOperations,
  filterTodayQueue,
  localDateKey,
} from "@/features/os/dashboard/production-dashboard";
import { useDashboardPageData } from "@/hooks/next-os/useNextOS";
import { useAuth } from "@/lib/AuthContext";
import { unwrapCommandResult } from "@/services/core/command-result";
import { responsibleIdentity } from "@/lib/responsible-users";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";

function useCurrentDateKey() {
  const [today, setToday] = useState(() => localDateKey());
  useEffect(() => {
    const timer = window.setInterval(() => setToday(localDateKey()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return today;
}

export default function OSHoje() {
  const { user, accessProfile, canPerform } = useAuth();
  const today = useCurrentDateKey();
  const {
    clientes,
    ciclos,
    tarefas,
    pecas,
    agenda = [],
    responsibleDirectory = [],
    scope,
    isLoading,
    isFetching,
    error,
    partialError,
    partialLoading,
    refetchAll,
  } = useDashboardPageData();
  const [filters, setFilters] = useState({ focus: "all", owner: "all", client: "all" });
  const taskSyncingRef = useRef(new Set());
  const queryClient = queryClientInstance;

  const operations = useMemo(() => buildTodayOperations({ tarefas, pecas, today }), [tarefas, pecas, today]);
  const identityValues = useMemo(() => [accessProfile?.id, user?.id, user?.email, user?.full_name].filter(Boolean), [accessProfile?.id, user?.id, user?.email, user?.full_name]);
  const filteredQueue = useMemo(() => filterTodayQueue(operations.queue, filters, identityValues), [operations.queue, filters, identityValues]);
  const clientsById = useMemo(() => new Map(clientes.map((client) => [client.id, client])), [clientes]);
  const cyclesById = useMemo(() => new Map(ciclos.map((cycle) => [cycle.id, cycle])), [ciclos]);
  const piecesById = useMemo(() => new Map(pecas.map((piece) => [piece.id, piece])), [pecas]);
  const owners = useMemo(() => [...new Map(tarefas.map((task) => {
    const identity = responsibleIdentity(task, responsibleDirectory);
    const value = String(task.responsavel_id || task.responsavel || "").trim();
    return [value.toLocaleLowerCase("pt-BR"), { value, label: identity.name }];
  }).filter(([value]) => value)).values()].sort((a, b) => a.label.localeCompare(b.label, "pt-BR")), [tarefas, responsibleDirectory]);
  const firstName = String(user?.full_name || "").trim().split(/\s+/)[0];
  const partialTasks = scope.truncated.includes("tarefas");
  const partialPieces = scope.truncated.includes("pecas");
  const hasTodayAgenda = agenda.some((item) => item.data === today && item.status !== "cancelado" && item.arquivado !== true);
  const allClear = operations.summary.dueToday === 0
    && operations.summary.overdue === 0
    && operations.summary.blocked === 0
    && operations.summary.approvals === 0
    && !hasTodayAgenda;

  const runTaskAction = async (task, action) => {
    if (!task?.id || taskSyncingRef.current.has(task.id)) return;
    const queryKey = nextOsKeys.tarefas();
    const previous = queryClient.getQueryData(queryKey);
    taskSyncingRef.current.add(task.id);

    const optimisticPatch = action === "start"
      ? { status: "em_andamento", concluida: false }
      : { status: "concluida", concluida: true, data_conclusao: today };

    queryClient.setQueryData(queryKey, (current = []) => current.map((item) => (
      item.id === task.id ? { ...item, ...optimisticPatch } : item
    )));

    try {
      const result = action === "start" ? await iniciarTarefa(task.id) : await concluirTarefa(task.id);
      const updated = unwrapCommandResult(result);
      queryClient.setQueryData(queryKey, (current = []) => current.map((item) => (
        item.id === task.id ? { ...item, ...updated } : item
      )));
      for (const warning of result.meta?.warnings || []) toast.warning(warning);
      toast.success(action === "start" ? "Tarefa iniciada." : "Tarefa concluída.");
      void refetchAll();
      void queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: nextOsKeys.pecas() });
      void queryClient.invalidateQueries({ queryKey: nextOsKeys.ciclos() });
    } catch (caught) {
      if (previous) queryClient.setQueryData(queryKey, previous);
      toast.error(caught?.message || "Não foi possível atualizar a tarefa.");
    } finally {
      taskSyncingRef.current.delete(task.id);
    }
  };

  return (
    <div className="os-page space-y-6">
      <header className="os-page-header flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-foreground sm:text-3xl">{firstName ? `Olá, ${firstName}` : "Hoje"}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            O que precisa ser feito agora · {new Date(`${today}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}
          </p>
        </div>
        <button type="button" onClick={() => void refetchAll()} disabled={isFetching} className="inline-flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground transition hover:opacity-80 disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} /> Atualizar
        </button>
      </header>

      {isLoading ? <LoadingBlock heightClassName="h-64" /> : error ? (
        <ErrorBlock message="Não foi possível carregar a fila operacional." onRetry={() => void refetchAll()} />
      ) : (
        <>
          <TodaySummary
            summary={operations.summary}
            partialTasks={partialTasks}
            partialPieces={partialPieces}
            activeFocus={filters.focus}
            onFocus={(focus) => setFilters((current) => ({ ...current, focus }))}
          />
          <DataScopeNotice scope={scope} partialError={partialError} partialLoading={partialLoading} />
          <TodayAgenda agenda={agenda} today={today} clientsById={clientsById} />
          <TodayFilters filters={filters} onChange={setFilters} owners={owners} clients={clientes} canFilterMine={identityValues.length > 0} />
          {allClear ? (
            <div className="rounded-2xl border border-green-500/20 bg-green-500/5 px-4 py-4 text-sm text-green-400">
              <p className="font-semibold">Tudo em dia</p>
              <p className="mt-1 text-xs text-green-300/80">Nenhuma tarefa, entregável, compromisso ou aprovação exige sua atenção agora.</p>
            </div>
          ) : (
            <>
              {operations.queue.length ? <TodayTaskQueue
                items={filteredQueue}
                clientsById={clientsById}
                cyclesById={cyclesById}
                piecesById={piecesById}
                onStart={canPerform("update", "Tarefa") ? (task) => void runTaskAction(task, "start") : undefined}
                onComplete={canPerform("update", "Tarefa") ? (task) => void runTaskAction(task, "complete") : undefined}
                actionTaskId=""
                responsibleDirectory={responsibleDirectory}
              /> : null}
              <TodayOperationalGrid operations={operations} clientsById={clientsById} cyclesById={cyclesById} responsibleDirectory={responsibleDirectory} />
            </>
          )}
        </>
      )}
    </div>
  );
}
