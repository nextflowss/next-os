import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

async function invoke(payload) {
  return invokeNextOSBackendFunction("manageNextOSTenants", payload);
}

export const tenantService = {
  list() { return invoke({ operation: "list_companies" }); },
  dashboard(month) { return invoke({ operation: "platform_dashboard", month }); },
  listRequests(status = "") { return invoke({ operation: "list_saas_requests", ...(status ? { status } : {}) }); },
  updateRequest(id, status, resposta = "") { return invoke({ operation: "update_saas_request", id, status, resposta }); },
  create(data) { return invoke({ operation: "create_company", ...data }); },
  suspend(companyId) { return invoke({ operation: "suspend_company", companyId }); },
  reactivate(companyId) { return invoke({ operation: "reactivate_company", companyId }); },
  updatePlan(companyId, plano) { return invoke({ operation: "update_company_plan", companyId, plano }); },
};
