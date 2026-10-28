import { base44 } from "@/api/base44Client";
import { unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";

async function invoke(operation, extra = {}) {
  return unwrapBase44FunctionResponse(await base44.functions.invoke("sendNextOSWhatsApp", { operation, ...extra }));
}

export const whatsappIntegrationService = {
  status: () => invoke("status"),
  configureWebhook: () => invoke("configure_webhook"),
  sendTest: (phone) => invoke("test", { phone }),
};
