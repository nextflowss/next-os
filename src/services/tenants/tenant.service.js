import { base44 } from "@/api/base44Client";
import { normalizeBase44FunctionError, unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";

async function invoke(payload) {
  try {
    return unwrapBase44FunctionResponse(await base44.functions.invoke("manageNextOSTenants", payload));
  } catch (error) {
    throw normalizeBase44FunctionError(error);
  }
}

export const tenantService = {
  list() { return invoke({ operation: "list_companies" }); },
  dashboard(month) { return invoke({ operation: "platform_dashboard", month }); },
  create(data) { return invoke({ operation: "create_company", ...data }); },
  suspend(companyId) { return invoke({ operation: "suspend_company", companyId }); },
  reactivate(companyId) { return invoke({ operation: "reactivate_company", companyId }); },
  updatePlan(companyId, plano) { return invoke({ operation: "update_company_plan", companyId, plano }); },
};
