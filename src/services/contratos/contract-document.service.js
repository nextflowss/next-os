import { base44 } from "@/api/base44Client";
import { normalizeBase44FunctionError, unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

async function invoke(payload) {
  try {
    return unwrapBase44FunctionResponse(await invokeNextOSBackendFunction("manageContractDocument", payload));
  } catch (error) {
    throw normalizeBase44FunctionError(error);
  }
}

export const contractDocumentService = {
  async listNativeOverview(empresaId, contractId) {
    try {
      const payload = { operation: "list_versions", empresaId, contractId };
      const data = unwrapBase44FunctionResponse(await base44.functions.invoke("manageContractDocument", payload));
      if (data?.metadataOnly !== true || !Array.isArray(data.documents)) throw new Error("Versões indisponíveis.");
      return data.documents;
    } catch (error) {
      throw normalizeBase44FunctionError(error);
    }
  },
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
  previewConsolidated(contractIds) {
    return invoke({ operation: "preview_consolidated", contractIds });
  },
  issueConsolidated(contractIds, idempotencyKey) {
    return invoke({ operation: "issue_consolidated", contractIds, idempotencyKey });
  },
  listVersions(contractId) {
    return invoke({ operation: "list_versions", contractId }).then((result) => result?.documents || []);
  },
  getVersion(contractId, documentId) {
    return invoke({ operation: "get_version", contractId, documentId }).then((result) => result?.document);
  },
  getVersionDetails(contractId, documentId) {
    return invoke({ operation: "get_version", contractId, documentId });
  },
  recordDownload(contractId, documentId) {
    return invoke({ operation: "record_download", contractId, documentId });
  },
};
