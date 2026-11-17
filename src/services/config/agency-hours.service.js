import { normalizeBase44FunctionError, unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";
import { getSelectedNextOSEmpresaId } from "@/security/access-session";

async function invoke(payload) {
  try {
    const empresaId = getSelectedNextOSEmpresaId();
    return unwrapBase44FunctionResponse(await invokeNextOSBackendFunction("manageAgencyHours", {
      ...payload,
      ...(empresaId ? { empresaId } : {}),
    }));
  } catch (error) {
    throw normalizeBase44FunctionError(error);
  }
}

export const agencyHoursService = {
  get() { return invoke({ operation: "get" }).then((result) => result.hours); },
  save(hours) { return invoke({ operation: "save", hours }).then((result) => result.hours); },
};
