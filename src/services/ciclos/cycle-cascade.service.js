import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";
import { ServiceError } from "@/services/core/service-error";

function backendPayload(response) {
  return response?.data ?? response;
}

export function normalizeCycleCascadeError(caught, operation) {
  const data = caught?.response?.data || caught?.data || {};
  const message = data.error || caught?.message || "Não foi possível concluir a operação de cascata.";
  return Object.assign(new ServiceError({
    code: data.code || caught?.code || "CYCLE_CASCADE_FAILED",
    message,
    entity: "CicloMensal",
    operation,
    cause: caught,
  }), {
    partial: data.partial === true,
    details: {
      completedStages: data.completedStages || [],
      failedStage: data.failedStage || "",
      errorCode: data.errorCode || data.code || "",
      cascadeBatchId: data.cascadeBatchId || "",
    },
  });
}

async function invoke(operation, payload) {
  try {
    const data = backendPayload(await invokeNextOSBackendFunction("cycleCascade", { operation, ...payload }));
    if (data?.error) throw normalizeCycleCascadeError({ data }, operation);
    return data;
  } catch (caught) {
    if (caught instanceof ServiceError) throw caught;
    throw normalizeCycleCascadeError(caught, operation);
  }
}

export const cycleCascadeService = {
  preview(cycleId) {
    return invoke("preview", { cycleId });
  },
  archive(cycleId, reason = "") {
    return invoke("archive", { cycleId, ...(reason ? { reason } : {}) });
  },
  restore(cycleId) {
    return invoke("restore", { cycleId });
  },
  purge(cycleId, { confirmation, previewToken }) {
    return invoke("purge", { cycleId, confirmation, previewToken });
  },
};
