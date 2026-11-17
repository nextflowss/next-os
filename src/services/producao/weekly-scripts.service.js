import { normalizeBase44FunctionError, unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";
import { getSelectedNextOSEmpresaId } from "@/security/access-session";

async function invoke(operation, cycleId, extras = {}) {
  try {
    const empresaId = getSelectedNextOSEmpresaId();
    return unwrapBase44FunctionResponse(await invokeNextOSBackendFunction("manageWeeklyScripts", {
      operation, cycleId, ...(empresaId ? { empresaId } : {}), ...extras,
    }));
  } catch (error) {
    throw normalizeBase44FunctionError(error);
  }
}

export const weeklyScriptsService = {
  list(cycleId) { return invoke("list", cycleId); },
  confirmGenerated(cycleId, index) { return invoke("confirm_generated", cycleId, { index }); },
  release(cycleId, index) { return invoke("release", cycleId, { index }); },
};
