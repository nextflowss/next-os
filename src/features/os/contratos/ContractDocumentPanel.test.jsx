import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContractDocumentPanel } from "@/features/os/contratos/ContractDocumentPanel";

const auth = vi.hoisted(() => ({ isAdmin: false, canRead: true, canCreate: false }));
const service = vi.hoisted(() => ({
  listVersions: vi.fn(),
  getVersion: vi.fn(),
  recordDownload: vi.fn(),
  preview: vi.fn(),
  issue: vi.fn(),
}));

vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({
    isAdmin: auth.isAdmin,
    canPerform: (action, resource) => resource === "ContratoDocumento"
      && (action === "read" ? auth.canRead : action === "create" && auth.canCreate),
  }),
}));
vi.mock("@/services/contratos/contract-document.service", () => ({ contractDocumentService: service }));
vi.mock("@/features/os/contratos/contractPdfTemplate", () => ({ previewContractDocument: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } }));

beforeEach(() => {
  auth.isAdmin = false;
  auth.canRead = true;
  auth.canCreate = false;
  service.listVersions.mockResolvedValue([{
    id: "document-1",
    document_version: "issue-attempt-1",
    template_version: "next_contract_v1",
    generated_at: "2027-01-10T12:00:00Z",
    generated_by_name: "Pessoa Teste",
    status_documento: "emitido",
    integrity_status: "valid",
  }]);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ContractDocumentPanel", () => {
  it("LEITURA vê histórico sem ações de prévia ou emissão", async () => {
    render(<ContractDocumentPanel contractId="contract-1" />);
    expect(await screen.findByText("Visualizar contrato")).toBeTruthy();
    expect(screen.queryByText("Gerar prévia")).toBeNull();
    expect(screen.queryByText("Emitir contrato")).toBeNull();
    expect(screen.queryByText("Gerar nova versão")).toBeNull();
  });

  it("não consulta nem mostra o painel sem permissão de leitura", () => {
    auth.canRead = false;
    const { container } = render(<ContractDocumentPanel contractId="contract-1" />);
    expect(container.innerHTML).toBe("");
    expect(service.listVersions).not.toHaveBeenCalled();
  });
});
