import { normalizeBase44FunctionError, unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

const backendAuditedRecords = new WeakSet();

export function wasAuditedByBackend(record) {
  return Boolean(record && typeof record === "object" && backendAuditedRecords.has(record));
}

async function invoke(functionName, payload) {
  try {
    return unwrapBase44FunctionResponse(await invokeNextOSBackendFunction(functionName, payload));
  } catch (error) {
    throw normalizeBase44FunctionError(error);
  }
}

export const accessService = {
  resolveCurrentAccess() {
    return invoke("manageNextOSAccess", { operation: "resolve_current_access" });
  },
  listProfiles() {
    return invoke("manageNextOSAccess", { operation: "list_access_profiles" });
  },
  async listResponsibleDirectory(resource) {
    const result = await invoke("manageNextOSAccess", { operation: "list_responsible_directory", resource });
    return result?.profiles || [];
  },
  createProfile(payload) {
    return invoke("manageNextOSAccess", { operation: "create_access_profile", ...payload });
  },
  updateProfile(id, payload) {
    return invoke("manageNextOSAccess", { operation: "update_access_profile", id, ...payload });
  },
  changeStatus(operation, id) {
    return invoke("manageNextOSAccess", { operation, id });
  },
  inviteNativeUser(id) {
    return invoke("manageNextOSAccess", { operation: "invite_native_user", id });
  },
  retryNativeInvite(id) {
    return invoke("manageNextOSAccess", { operation: "retry_native_invite", id });
  },
  removeNativeUser(id, confirmation) {
    return invoke("manageNextOSAccess", { operation: "remove_native_user", id, confirmation });
  },
};

export const authorizedDataService = {
  async listResources(resources, sort = {}) {
    const result = await invoke("nextosAuthorizedData", { operation: "list_resources", resources, sort });
    return result?.resources || {};
  },
  async listResource(resource, sort = "-created_date") {
    const result = await this.listResources([resource], { [resource]: sort });
    return result[resource] || [];
  },
  async listRelatedRecords(resource, field, value, sort = "-created_date") {
    const result = await invoke("nextosAuthorizedData", {
      operation: "list_related_records", resource, field, value, sort,
    });
    return result?.records || [];
  },
  async getProposalCompanyIdentity() {
    const result = await invoke("nextosAuthorizedData", { operation: "get_proposal_company_identity" });
    return result?.companyIdentity || {};
  },
  async getRecord(resource, id) {
    const result = await invoke("nextosAuthorizedData", { operation: "get_record", resource, id });
    return result?.record;
  },
  async command(resource, action, options = {}) {
    const result = await invoke("nextosAuthorizedData", {
      operation: "command", resource, action,
      ...(options.id ? { id: options.id } : {}),
      ...(options.data ? { data: options.data } : {}),
      ...(options.reason ? { reason: options.reason } : {}),
    });
    const record = result?.record;
    if (record && typeof record === "object" && result?.auditRecorded === true) backendAuditedRecords.add(record);
    return record;
  },
};
