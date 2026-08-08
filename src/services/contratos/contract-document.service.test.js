import { beforeEach, describe, expect, it, vi } from "vitest";
import { Base44FunctionError } from "@/services/ai/aiResponse";
import { contractDocumentService } from "@/services/contratos/contract-document.service";

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock("@/services/base44/function-gateway", () => ({
  invokeNextOSBackendFunction: (...args) => mocks.invoke(...args),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("contractDocumentService", () => {
  it("encaminha todos os contratos existentes pela Function lógica", async () => {
    mocks.invoke
      .mockResolvedValueOnce({ settings: { razao_social: "Empresa Teste" } })
      .mockResolvedValueOnce({ settings: { razao_social: "Empresa Atualizada" } })
      .mockResolvedValueOnce({ snapshot: { document_hash: "preview-hash" } })
      .mockResolvedValueOnce({ document: { id: "document-1" }, emissionCompleted: true })
      .mockResolvedValueOnce({ documents: [{ id: "document-1" }] })
      .mockResolvedValueOnce({ document: { id: "document-1", document_hash: "issued-hash" } })
      .mockResolvedValueOnce({ auditRecorded: true });

    await expect(contractDocumentService.getCompanySettings()).resolves.toEqual({ razao_social: "Empresa Teste" });
    await expect(contractDocumentService.updateCompanySettings({ razao_social: "Empresa Atualizada" }))
      .resolves.toEqual({ settings: { razao_social: "Empresa Atualizada" } });
    await expect(contractDocumentService.preview("contract-1")).resolves.toMatchObject({ snapshot: { document_hash: "preview-hash" } });
    await expect(contractDocumentService.issue("contract-1", "attempt-contract-1")).resolves.toMatchObject({ emissionCompleted: true });
    await expect(contractDocumentService.listVersions("contract-1")).resolves.toEqual([{ id: "document-1" }]);
    await expect(contractDocumentService.getVersion("contract-1", "document-1"))
      .resolves.toEqual({ id: "document-1", document_hash: "issued-hash" });
    await expect(contractDocumentService.recordDownload("contract-1", "document-1"))
      .resolves.toEqual({ auditRecorded: true });

    expect(mocks.invoke.mock.calls).toEqual([
      ["manageContractDocument", { operation: "get_company_settings" }],
      ["manageContractDocument", { operation: "update_company_settings", data: { razao_social: "Empresa Atualizada" } }],
      ["manageContractDocument", { operation: "preview", contractId: "contract-1" }],
      ["manageContractDocument", { operation: "issue", contractId: "contract-1", idempotencyKey: "attempt-contract-1" }],
      ["manageContractDocument", { operation: "list_versions", contractId: "contract-1" }],
      ["manageContractDocument", { operation: "get_version", contractId: "contract-1", documentId: "document-1" }],
      ["manageContractDocument", { operation: "record_download", contractId: "contract-1", documentId: "document-1" }],
    ]);
  });

  it("preserva status, código e campos faltantes do gateway", async () => {
    mocks.invoke.mockRejectedValueOnce(new Base44FunctionError(
      "Não é possível gerar o contrato ainda.",
      {
        status: 422,
        code: "CONTRACT_DATA_INCOMPLETE",
        details: { missingFields: ["Contrato: condições de pagamento não definidas"] },
      },
    ));

    await expect(contractDocumentService.preview("contract-1")).rejects.toMatchObject({
      status: 422,
      code: "CONTRACT_DATA_INCOMPLETE",
      details: { missingFields: ["Contrato: condições de pagamento não definidas"] },
    });
  });
});
