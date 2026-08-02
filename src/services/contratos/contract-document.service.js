import { base44 } from "@/api/base44Client";
import { normalizeBase44FunctionError, unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";

async function invoke(payload) {
  try {
    return unwrapBase44FunctionResponse(await base44.functions.invoke("manageContractDocument", payload));
  } catch (error) {
    throw normalizeBase44FunctionError(error);
  }
}

export const contractDocumentService = {
  getCompanySettings() {
    return invoke({ operation: "get_company_settings" }).then((result) => result?.settings || {});
  },
  updateCompanySettings(data) {
    return invoke({ operation: "update_company_settings", data });
  },
  preview(contractId) {
    return invoke({ operation: "preview", contractId });
  },
  issue(contractId, idempotencyKey) {
    return invoke({ operation: "issue", contractId, idempotencyKey });
  },
  listVersions(contractId) {
    return invoke({ operation: "list_versions", contractId }).then((result) => result?.documents || []);
  },
  getVersion(contractId, documentId) {
    return invoke({ operation: "get_version", contractId, documentId }).then((result) => result?.document);
  },
  recordDownload(contractId, documentId) {
    return invoke({ operation: "record_download", contractId, documentId });
  },
};
