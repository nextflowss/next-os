import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  listRequests: vi.fn(),
  createRequest: vi.fn(),
  buildExport: vi.fn(),
  downloadExport: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
}));

vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({ isAdmin: true, empresaId: "empresa-1", empresaNome: "Agência Cliente" }),
}));
vi.mock("@/services/saas/workspace-saas.service", () => ({
  workspaceSaaSService: {
    listRequests: (...args) => mocks.listRequests(...args),
    createRequest: (...args) => mocks.createRequest(...args),
  },
  buildWorkspaceExport: (...args) => mocks.buildExport(...args),
  downloadWorkspaceExport: (...args) => mocks.downloadExport(...args),
}));
vi.mock("sonner", () => ({ toast: { success: (...args) => mocks.success(...args), error: (...args) => mocks.error(...args), warning: (...args) => mocks.warning(...args) } }));

import WorkspaceDataSupportPanel from "./WorkspaceDataSupportPanel";

describe("WorkspaceDataSupportPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listRequests.mockResolvedValue([]);
    mocks.createRequest.mockResolvedValue({ request: { id: "req-1", protocolo: "NX-20261031-ABC12345" }, alreadyOpen: false });
    mocks.buildExport.mockResolvedValue({ scope: { complete: true, potentiallyTruncated: [] }, resources: {} });
  });

  it("abre suporte e atualiza os protocolos", async () => {
    render(<WorkspaceDataSupportPanel />);
    await waitFor(() => expect(mocks.listRequests).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText("Assunto do suporte"), { target: { value: "Integração" } });
    fireEvent.change(screen.getByLabelText("Descrição do suporte"), { target: { value: "Preciso de ajuda com a conexão." } });
    fireEvent.click(screen.getByRole("button", { name: "Abrir chamado" }));

    await waitFor(() => expect(mocks.createRequest).toHaveBeenCalledWith({
      tipo: "suporte",
      assunto: "Integração",
      mensagem: "Preciso de ajuda com a conexão.",
    }));
    expect(mocks.success).toHaveBeenCalledWith("Chamado NX-20261031-ABC12345 aberto.");
  });

  it("exige a frase exata antes de habilitar encerramento", async () => {
    render(<WorkspaceDataSupportPanel />);
    await waitFor(() => expect(mocks.listRequests).toHaveBeenCalled());

    const button = screen.getByRole("button", { name: "Solicitar encerramento" });
    expect(button.hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText("Confirmação de encerramento"), { target: { value: "ENCERRAR Agência Cliente" } });
    expect(button.hasAttribute("disabled")).toBe(false);
    fireEvent.click(button);

    await waitFor(() => expect(mocks.createRequest).toHaveBeenCalledWith(expect.objectContaining({
      tipo: "encerramento_workspace",
      confirmation: "ENCERRAR Agência Cliente",
    })));
  });

  it("abre protocolo de exportação integral quando o limite self-service é atingido", async () => {
    mocks.buildExport.mockResolvedValue({
      scope: { complete: false, potentiallyTruncated: ["Tarefa"] },
      resources: { Tarefa: Array.from({ length: 500 }, (_, index) => ({ id: String(index) })) },
    });
    mocks.createRequest.mockResolvedValue({
      request: { id: "req-export", protocolo: "NX-20261031-EXPORT01" },
      alreadyOpen: false,
    });
    render(<WorkspaceDataSupportPanel />);
    await waitFor(() => expect(mocks.listRequests).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Baixar exportação" }));

    await waitFor(() => expect(mocks.createRequest).toHaveBeenCalledWith(expect.objectContaining({
      tipo: "exportacao_dados",
    })));
    expect(mocks.warning).toHaveBeenCalledWith(expect.stringContaining("NX-20261031-EXPORT01"));
  });

  it("gera exportação usando o workspace ativo", async () => {
    render(<WorkspaceDataSupportPanel />);
    await waitFor(() => expect(mocks.listRequests).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Baixar exportação" }));

    await waitFor(() => expect(mocks.buildExport).toHaveBeenCalledWith({ empresaId: "empresa-1", empresaNome: "Agência Cliente" }));
    expect(mocks.downloadExport).toHaveBeenCalled();
  });
});
