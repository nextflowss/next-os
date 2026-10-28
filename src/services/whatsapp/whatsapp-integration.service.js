import { unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

async function invoke(operation, extra = {}) {
  return unwrapBase44FunctionResponse(await invokeNextOSBackendFunction("manageWhatsAppConnection", { operation, ...extra }));
}

async function invokeLegacy(operation, extra = {}) {
  return unwrapBase44FunctionResponse(await invokeNextOSBackendFunction("sendNextOSWhatsApp", { operation, ...extra }));
}

export const whatsappIntegrationService = {
  status: () => invoke("status"),
  provision: () => invoke("provision"),
  startQrConnection: () => invoke("start_connect", { mode: "qr" }),
  startPairingConnection: (phone) => invoke("start_connect", { mode: "pairing", phone }),
  refreshStatus: () => invoke("refresh_status"),
  disconnect: () => invoke("disconnect"),
  configureGlobalWebhook: () => invoke("configure_global_webhook"),
  updateSettings: (patch) => invoke("update_settings", patch),
  sendTest: (phone) => invokeLegacy("test", { phone }),
};
