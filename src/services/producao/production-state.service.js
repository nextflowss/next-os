import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";
import { ServiceError } from "@/services/core/service-error";
import { invalidateProductionCaches, getOperationalAccessScope } from "@/services/access/operational-cache";
import { queryClientInstance } from "@/lib/query-client";
import { recordPerformanceMetric } from "@/services/diagnostics/performance-metrics.service";

function backendPayload(response) {
  return response?.data ?? response;
}

const PENDING_TASK_SYNC_KEY = "nextos:production-task-retry:v1";
const MAX_PENDING_TASKS = 12;
const TASK_SYNC_TTL_MS = 24 * 60 * 60 * 1000;
let resumingPendingTasks = false;

function pendingTaskSyncs() {
  try {
    const rows = JSON.parse(sessionStorage.getItem(PENDING_TASK_SYNC_KEY) || "[]");
    return Array.isArray(rows)
      ? rows.filter((item) => typeof item?.taskId === "string" && item.taskId
        && Date.now() - Number(item.queuedAt || 0) < TASK_SYNC_TTL_MS).slice(-MAX_PENDING_TASKS)
      : [];
  } catch {
    return [];
  }
}

function persistPendingTaskSyncs(rows) {
  try {
    if (rows.length) sessionStorage.setItem(PENDING_TASK_SYNC_KEY, JSON.stringify(rows.slice(-MAX_PENDING_TASKS)));
    else sessionStorage.removeItem(PENDING_TASK_SYNC_KEY);
  } catch {
    // Privacidade/armazenamento bloqueado nao impede o salvamento operacional.
  }
}

function rememberPendingTaskSync(taskId) {
  if (!taskId || typeof sessionStorage === "undefined") return;
  const rows = pendingTaskSyncs().filter((item) => item.taskId !== taskId);
  rows.push({ taskId, queuedAt: Date.now() });
  persistPendingTaskSyncs(rows);
}

function forgetPendingTaskSync(taskId) {
  if (typeof sessionStorage === "undefined") return;
  persistPendingTaskSyncs(pendingTaskSyncs().filter((item) => item.taskId !== taskId));
}

/** Retoma recálculos que foram interrompidos ao sair do Safari/PWA. */
function backgroundTaskSyncPaused() {
  return document.visibilityState !== "visible" || navigator.onLine === false;
}

export async function resumePendingProductionTaskSync() {
  if (resumingPendingTasks || typeof document === "undefined"
    || document.visibilityState !== "visible" || navigator.onLine === false) return;
  resumingPendingTasks = true;
  try {
    for (const { taskId } of pendingTaskSyncs()) {
      if (backgroundTaskSyncPaused()) break;
      try {
        await productionStateService.recalculateFromTask(taskId, { reason: "resume_mobile_background" });
      } catch (error) {
        if ([401, 403, 404].includes(Number(error?.status || error?.cause?.response?.status))) {
          forgetPendingTaskSync(taskId);
        }
      }
    }
  } finally {
    resumingPendingTasks = false;
  }
}

function requestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `production-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function normalizeProductionStateError(caught, operation) {
  const data = caught?.response?.data || caught?.data || {};
  return Object.assign(new ServiceError({
    code: data.code || caught?.code || "PRODUCTION_STATE_FAILED",
    message: data.error || caught?.message || "Não foi possível recalcular o status de produção.",
    entity: "ProductionState",
    operation,
    cause: caught,
  }), {
    partial: data.partial === true,
    details: {
      affected: data.affected || {},
      changedPieceIds: data.changedPieceIds || [],
      errorCode: data.errorCode || data.code || "",
    },
  });
}

async function invoke(operation, payload = {}) {
  const started = performance.now();
  const writeAccessScope = getOperationalAccessScope();
  try {
    const data = backendPayload(await invokeNextOSBackendFunction("syncProductionState", {
      operation,
      requestId: requestId(),
      ...payload,
    }));
    if (data?.error) throw normalizeProductionStateError({ data }, operation);
    if (operation !== "preview_recalculation") {
      recordPerformanceMetric({ kind: "sync", operation: `producao.${operation}`, elapsedMs: performance.now() - started });
    }
    if (operation !== "preview_recalculation" && writeAccessScope === getOperationalAccessScope()) {
      // Usar os IDs efetivamente afetados retornados pela Function;
      // sem nova consulta automatica das quatro colecoes globais.
      void invalidateProductionCaches(queryClientInstance, data?.affected || {}, writeAccessScope).catch(() => undefined);
    }
    return data;
  } catch (caught) {
    if (operation !== "preview_recalculation") {
      recordPerformanceMetric({ kind: "sync", operation: `producao.${operation}`, elapsedMs: performance.now() - started,
        status: Number(caught?.response?.status || caught?.status || 0), failed: true });
    }
    if (caught instanceof ServiceError) throw caught;
    throw normalizeProductionStateError(caught, operation);
  }
}

export const productionStateService = {
  recalculateFromTask(taskId, options = {}) {
    rememberPendingTaskSync(taskId);
    return invoke("recalculate_from_task", { taskId, ...options }).then((result) => {
      forgetPendingTaskSync(taskId);
      return result;
    });
  },
  recalculatePiece(pieceId, options = {}) {
    return invoke("recalculate_piece", { pieceId, ...options });
  },
  recalculateCycle(cycleId, options = {}) {
    return invoke("recalculate_cycle", { cycleId, ...options });
  },
  recalculateCycleGraph(cycleId, options = {}) {
    return invoke("recalculate_cycle_graph", { cycleId, ...options });
  },
  resumeAutomaticStatus(entity, id, options = {}) {
    return invoke("resume_automatic_status", { entity, id, ...options });
  },
  preview(entity, id) {
    return invoke("preview_recalculation", { entity, id });
  },
};

export async function attachProductionRecalculation(result, target) {
  if (!result?.success || !target) return result;
  try {
    let production;
    const options = {
      reason: target.reason || "business_mutation_completed",
      correlationId: result.meta?.correlation_id || "",
    };
    if (target.taskId) production = await productionStateService.recalculateFromTask(target.taskId, options);
    else if (target.pieceId) production = await productionStateService.recalculatePiece(target.pieceId, options);
    else if (target.cycleGraphId) production = await productionStateService.recalculateCycleGraph(target.cycleGraphId, options);
    else if (target.cycleId) production = await productionStateService.recalculateCycle(target.cycleId, options);
    return {
      ...result,
      meta: {
        ...result.meta,
        production_status: "synchronized",
        production_result: production,
        warnings: [...(result.meta?.warnings || []), ...(production?.warnings || [])],
      },
    };
  } catch (error) {
    const warning = error?.partial
      ? "A alteração principal foi salva, mas o status de produção ficou parcialmente recalculado. Use Recalcular status."
      : "A alteração principal foi salva, mas o status automático não pôde ser recalculado. Use Recalcular status.";
    return {
      ...result,
      meta: {
        ...result.meta,
        production_status: error?.partial ? "partial" : "failed",
        production_error_code: error?.code || "PRODUCTION_STATE_FAILED",
        production_retryable: true,
        warnings: [...(result.meta?.warnings || []), warning],
      },
    };
  }
}
