import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

async function invoke(payload) {
  return invokeNextOSBackendFunction("manageNextOSBilling", payload);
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
