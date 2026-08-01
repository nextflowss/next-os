import { base44 } from "@/api/base44Client";
import { normalizeBase44FunctionError, unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";

async function invoke(functionName, payload) {
  try {
    return unwrapBase44FunctionResponse(await base44.functions.invoke(functionName, payload));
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
  createProfile(payload) {
    return invoke("manageNextOSAccess", { operation: "create_access_profile", ...payload });
  },
  updateProfile(id, payload) {
    return invoke("manageNextOSAccess", { operation: "update_access_profile", id, ...payload });
  },
  changeStatus(operation, id) {
    return invoke("manageNextOSAccess", { operation, id });
  },
  recordNativeInvite(id) {
    return invoke("manageNextOSAccess", { operation: "record_native_invite", id });
  },
  inviteNativeUser(email) {
    return base44.auth.inviteUser(String(email || "").trim().toLowerCase(), "user");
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
    return result?.record;
  },
};
