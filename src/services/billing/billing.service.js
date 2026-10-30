import { base44 } from "@/api/base44Client";
import { normalizeBase44FunctionError, unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";

async function invoke(payload) {
  try {
    return unwrapBase44FunctionResponse(await base44.functions.invoke("manageNextOSBilling", payload));
  } catch (error) {
    throw normalizeBase44FunctionError(error);
  }
}

export const billingService = {
  async getSubscription() {
    const result = await invoke({ operation: "get_subscription" });
    return result?.subscription || null;
  },
  async createPortalSession() {
    return invoke({ operation: "create_portal_session" });
  },
};
