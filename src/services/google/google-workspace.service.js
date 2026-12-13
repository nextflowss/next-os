import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

async function invoke(payload) {
  return invokeNextOSBackendFunction("manageGoogleWorkspace", payload);
}

export const googleWorkspaceService = {
  status() { return invoke({ operation: "status" }); },
  startConnection(redirectUri) { return invoke({ operation: "start_connection", redirectUri }); },
  completeConnection({ code, state, redirectUri }) { return invoke({ operation: "complete_connection", code, state, redirectUri }); },
  listOptions() { return invoke({ operation: "list_options" }); },
  updateSettings(settings) { return invoke({ operation: "update_settings", ...settings }); },
  disconnect() { return invoke({ operation: "disconnect" }); },
  listPublicDriveContexts() { return invokeNextOSBackendFunction("createClientDriveFolder", { operation:"sync_public_permissions", phase:"list" }); },
  syncPublicDriveContext(empresaId, kind, contextId, preview=false) { return invokeNextOSBackendFunction("createClientDriveFolder", { operation:"sync_public_permissions", phase:preview?"preview":"apply", empresaId, kind, contextId, ...(!preview?{confirmed:true}:{}) }); },
};
