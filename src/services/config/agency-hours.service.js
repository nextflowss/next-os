import { normalizeBase44FunctionError, unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";
import { getSelectedNextOSEmpresaId } from "@/security/access-session";

async function invoke(payload) {
  try {
    const empresaId = payload.empresaId || getSelectedNextOSEmpresaId();
    return unwrapBase44FunctionResponse(await invokeNextOSBackendFunction("manageAgencyHours", {
      ...payload,
      ...(empresaId ? { empresaId } : {}),
    }));
  } catch (error) {
    throw normalizeBase44FunctionError(error);
  }
}

export const agencyHoursService = {
  get(empresaId) { return invoke({ operation: "get", empresaId }).then((result) => result.hours); },
  save(hours, empresaId) { return invoke({ operation: "save", hours, empresaId }).then((result) => result.hours); },
};
