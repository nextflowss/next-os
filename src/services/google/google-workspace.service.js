import { base44 } from "@/api/base44Client";
import { normalizeBase44FunctionError, unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";

async function invoke(payload) {
  try {
    return unwrapBase44FunctionResponse(await base44.functions.invoke("manageGoogleWorkspace", payload));
  } catch (error) {
    throw normalizeBase44FunctionError(error);
  }
}

export const googleWorkspaceService = {
  status() { return invoke({ operation: "status" }); },
  startConnection(redirectUri) { return invoke({ operation: "start_connection", redirectUri }); },
  completeConnection({ code, state, redirectUri }) { return invoke({ operation: "complete_connection", code, state, redirectUri }); },
  listOptions() { return invoke({ operation: "list_options" }); },
  updateSettings(settings) { return invoke({ operation: "update_settings", ...settings }); },
  disconnect() { return invoke({ operation: "disconnect" }); },
  async syncTask(taskId) {
    try {
      return unwrapBase44FunctionResponse(await base44.functions.invoke("syncGoogleTask", { taskId }));
    } catch (error) {
      throw normalizeBase44FunctionError(error);
    }
  },
};
