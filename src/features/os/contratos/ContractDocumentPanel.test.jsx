import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
const toast = vi.hoisted(() => ({ error: vi.fn(), warning: vi.fn(), success: vi.fn() }));

vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({
    isAdmin: auth.isAdmin,
    canPerform: (action, resource) => resource === "ContratoDocumento"
      && (action === "read" ? auth.canRead : action === "create" && auth.canCreate),
  }),
}));
vi.mock("@/services/contratos/contract-document.service", () => ({ contractDocumentService: service }));
vi.mock("@/features/os/contratos/contractPdfTemplate", () => ({ previewContractDocument: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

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
  service.preview.mockReset();
  service.issue.mockReset();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ContractDocumentPanel", () => {
  it("LEITURA vê histórico sem ações de prévia ou emissão", async () => {
    render(<ContractDocumentPanel contractId="contract-1" />);
    expect(await screen.findByText("Abrir versão emitida")).toBeTruthy();
    expect(screen.queryByText("Prévia atual")).toBeNull();
    expect(screen.queryByText("Emitir contrato")).toBeNull();
    expect(screen.queryByText("Gerar nova versão")).toBeNull();
  });

  it("não consulta nem mostra o painel sem permissão de leitura", () => {
    auth.canRead = false;
    const { container } = render(<ContractDocumentPanel contractId="contract-1" />);
    expect(container.innerHTML).toBe("");
    expect(service.listVersions).not.toHaveBeenCalled();
  });

  it("mostra a validação estruturada e todos os campos faltantes", async () => {
    auth.isAdmin = true;
    auth.canCreate = true;
    service.preview.mockRejectedValueOnce(Object.assign(new Error("Não é possível gerar o contrato ainda."), {
      status: 422,
      code: "CONTRACT_DATA_INCOMPLETE",
      details: {
        missingFields: [
          "Contrato: natureza do valor não definida",
          "Contrato: forma de pagamento não definida",
          "Contrato: condições de pagamento não definidas",
        ],
      },
    }));
    render(<ContractDocumentPanel contractId="contract-1" />);

    fireEvent.click(await screen.findByText("Prévia atual"));

    expect((await screen.findByRole("alert")).textContent).toContain("Não é possível gerar o contrato ainda.");
    expect(screen.getByText("Contrato: natureza do valor não definida")).toBeTruthy();
    expect(screen.getByText("Contrato: forma de pagamento não definida")).toBeTruthy();
    expect(screen.getByText("Contrato: condições de pagamento não definidas")).toBeTruthy();
    expect(toast.error).toHaveBeenCalledWith("Não é possível gerar o contrato ainda.");
  });

  it("diferencia permissão negada de contrato incompleto", async () => {
    auth.isAdmin = true;
    auth.canCreate = true;
    service.preview.mockRejectedValueOnce(Object.assign(new Error("detalhe não exibido"), {
      status: 403,
      code: "FORBIDDEN",
    }));
    render(<ContractDocumentPanel contractId="contract-1" />);

    fireEvent.click(await screen.findByText("Prévia atual"));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Acesso negado."));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("traduz indisponibilidade da Function para mensagem técnica amigável", async () => {
    auth.isAdmin = true;
    auth.canCreate = true;
    service.preview.mockRejectedValueOnce(Object.assign(new Error("Function registry internal detail"), {
      status: 503,
      code: "FUNCTION_UNAVAILABLE",
    }));
    render(<ContractDocumentPanel contractId="contract-1" />);

    fireEvent.click(await screen.findByText("Prévia atual"));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(
      "A geração do contrato está temporariamente indisponível. Tente novamente em instantes.",
    ));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("salva alterações pendentes antes de pedir a prévia ao backend", async () => {
    auth.isAdmin = true;
    auth.canCreate = true;
    const beforeDocumentAction = vi.fn().mockResolvedValue(true);
    service.preview.mockResolvedValueOnce({ snapshot: { id: "snapshot-atualizado" }, warnings: [] });

    render(
      <ContractDocumentPanel
        contractId="contract-1"
        hasUnsavedChanges
        beforeDocumentAction={beforeDocumentAction}
      />,
    );

    expect(await screen.findByText("Salvar e gerar nova versão")).toBeTruthy();
    fireEvent.click(screen.getByText("Prévia atual"));

    await waitFor(() => expect(beforeDocumentAction).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(service.preview).toHaveBeenCalledWith("contract-1"));
    expect(beforeDocumentAction.mock.invocationCallOrder[0]).toBeLessThan(service.preview.mock.invocationCallOrder[0]);
  });

  it("interrompe a geração quando o salvamento prévio falha", async () => {
    auth.isAdmin = true;
    auth.canCreate = true;
    const beforeDocumentAction = vi.fn().mockResolvedValue(false);

    render(
      <ContractDocumentPanel
        contractId="contract-1"
        hasUnsavedChanges
        beforeDocumentAction={beforeDocumentAction}
      />,
    );

    fireEvent.click(await screen.findByText("Prévia atual"));

    await waitFor(() => expect(beforeDocumentAction).toHaveBeenCalledTimes(1));
    expect(service.preview).not.toHaveBeenCalled();
  });
});
