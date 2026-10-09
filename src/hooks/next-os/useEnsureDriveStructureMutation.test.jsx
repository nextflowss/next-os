import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ ensure: vi.fn(), toastSuccess: vi.fn(), toastError: vi.fn() }));

vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError, warning: vi.fn() } }));
vi.mock("@/api/base44Client", () => ({ base44: { entities: {} } }));
vi.mock("@/services/drive/drive.service", () => ({ driveService: { ensureClientStructure: mocks.ensure } }));
vi.mock("@/commands/catalogo/catalogo.commands", () => ({ arquivarProdutoOferta: vi.fn(), atualizarProdutoOferta: vi.fn(), criarProdutoOferta: vi.fn(), restaurarProdutoOferta: vi.fn() }));
vi.mock("@/commands/clientes/cliente.commands", () => ({ arquivarCliente: vi.fn(), atualizarCliente: vi.fn(), criarCliente: vi.fn() }));
vi.mock("@/commands/contratos/contrato.commands", () => ({ arquivarContrato: vi.fn(), atualizarContrato: vi.fn(), criarContrato: vi.fn() }));
vi.mock("@/commands/producao/peca.commands", () => ({ alterarPublicacaoPeca: vi.fn(), arquivarPeca: vi.fn(), atualizarPeca: vi.fn(), criarPeca: vi.fn() }));
vi.mock("@/commands/producao/tarefa.commands", () => ({ gerarTarefasDaPeca: vi.fn() }));
vi.mock("@/lib/nextos", () => ({
  createCycleFlowFromContract: vi.fn(), getCurrentMonthRef: () => "2027-03", getLastDayOfMonth: vi.fn(),
  getNextContractCode: vi.fn(), humanMonthRef: vi.fn(), seedCatalogDefaults: vi.fn(), syncClientStatusById: vi.fn(),
}));

import { nextOsKeys } from "./queryKeys";
import { useEnsureDriveStructureMutation } from "./useNextOS";

describe("useEnsureDriveStructureMutation", () => {
  beforeEach(() => vi.resetAllMocks());

  it("atualiza o cache imediatamente e invalida clientes e ciclos", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    queryClient.setQueryData(nextOsKeys.clientes(), [{ id: "cliente-1", nome: "Cliente" }]);
    queryClient.setQueryData(nextOsKeys.ciclos(), [{ id: "ciclo-1", nome_ciclo: "Março" }]);
    const invalidate = vi.spyOn(queryClient, "invalidateQueries").mockResolvedValue(undefined);
    mocks.ensure.mockResolvedValue({
      alreadyExisted: true,
      cliente: { driveFolderId: "root", driveFolderUrl: "https://drive.test/root" },
      ciclo: { driveFolderId: "month", pasta_drive: "https://drive.test/month" },
    });
    const wrapper = ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useEnsureDriveStructureMutation(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ clienteId: "cliente-1", cicloId: "ciclo-1" });
    });

    expect(queryClient.getQueryData(nextOsKeys.clientes())[0]).toEqual(expect.objectContaining({ driveFolderId: "root" }));
    expect(queryClient.getQueryData(nextOsKeys.ciclos())[0]).toEqual(expect.objectContaining({ driveFolderId: "month" }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: nextOsKeys.clientes() });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: nextOsKeys.ciclos() });
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
  });

  it("não exibe toast de erro em sincronização automática, mas permite erro na tentativa manual", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const wrapper = ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useEnsureDriveStructureMutation(), { wrapper });
    mocks.ensure.mockRejectedValue(Object.assign(new Error("Google desconectado"), { code: "GOOGLE_NOT_CONNECTED" }));

    await act(async () => {
      await expect(result.current.mutateAsync({
        clienteId: "cliente-1", cicloId: "ciclo-1", silentError: true,
      })).rejects.toThrow("Google desconectado");
    });
    expect(mocks.toastError).not.toHaveBeenCalled();

    await act(async () => {
      await expect(result.current.mutateAsync({
        clienteId: "cliente-1", cicloId: "ciclo-1",
      })).rejects.toThrow("Google desconectado");
    });
    expect(mocks.toastError).toHaveBeenCalledTimes(1);
    expect(mocks.toastError).toHaveBeenCalledWith("Google desconectado");
  });

  it("a criação manual bem-sucedida mantém seu aviso de sucesso", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const wrapper = ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
    mocks.ensure.mockResolvedValue({ alreadyExisted: false, message: "Pastas criadas." });
    const { result } = renderHook(() => useEnsureDriveStructureMutation(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ clienteId: "cliente-1", cicloId: "ciclo-1" });
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Pastas criadas.");
  });
});
