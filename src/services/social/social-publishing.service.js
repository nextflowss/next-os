import { base44 } from "@/api/base44Client";
import { normalizeBase44FunctionError, unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";

async function invoke(payload) {
  try {
    return unwrapBase44FunctionResponse(await base44.functions.invoke("manageSocialPublishing", payload));
  } catch (error) {
    throw normalizeBase44FunctionError(error);
  }
}

export const socialPublishingService = {
  status() {
    return invoke({ operation: "status" });
  },
  startConnection(redirectUri) {
    return invoke({ operation: "start_connection", redirectUri });
  },
  completeConnection({ code, state, redirectUri }) {
    return invoke({ operation: "complete_connection", code, state, redirectUri });
  },
  refreshChannels() {
    return invoke({ operation: "refresh_channels" });
  },
  disconnect() {
    return invoke({ operation: "disconnect" });
  },
  listChannels() {
    return invoke({ operation: "list_channels" });
  },
  linkChannel(channelId, clientId, isDefault = true) {
    return invoke({ operation: "link_channel", channelId, clientId, isDefault });
  },
  unlinkChannel(channelId) {
    return invoke({ operation: "unlink_channel", channelId });
  },
  hideChannel(channelId) {
    return invoke({ operation: "hide_channel", channelId });
  },
  restoreChannel(channelId) {
    return invoke({ operation: "restore_channel", channelId });
  },
  listPublications({ pieceId = "", clientId = "" } = {}) {
    return invoke({ operation: "list_publications", pieceId, clientId });
  },
  schedulePublication(payload) {
    return invoke({ operation: "schedule_publication", ...payload });
  },
  cancelPublication(publicationId) {
    return invoke({ operation: "cancel_publication", publicationId });
  },
};
