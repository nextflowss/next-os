import { base44 } from "@/api/base44Client";
import { ServiceError } from "@/services/core/service-error";
import { invalidateProductionCaches } from "@/services/access/operational-cache";

function backendPayload(response) {
  return response?.data ?? response;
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
  try {
    const data = backendPayload(await base44.functions.invoke("syncProductionState", {
      operation,
      requestId: requestId(),
      ...payload,
    }));
    if (data?.error) throw normalizeProductionStateError({ data }, operation);
    if (operation !== "preview_recalculation") {
      void invalidateProductionCaches().catch(() => undefined);
    }
    return data;
  } catch (caught) {
    if (caught instanceof ServiceError) throw caught;
    throw normalizeProductionStateError(caught, operation);
  }
}

export const productionStateService = {
  recalculateFromTask(taskId, options = {}) {
    return invoke("recalculate_from_task", { taskId, ...options });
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
