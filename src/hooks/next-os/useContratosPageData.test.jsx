import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ listResource: vi.fn() }));

vi.mock("@/services/access/access.service", () => ({
  authorizedDataService: { listResource: mocks.listResource },
  accessService: { listResponsibleDirectory: vi.fn().mockResolvedValue([]) },
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/api/base44Client", () => ({ base44: { entities: {}, functions: {} } }));
vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({ canPerform: () => true }),
}));

import { useContratosPageData } from "./useNextOS";

const contratosConfirmados = [
  { id: "contrato-1", nome_contrato: "Servico digital", cliente_id: "cliente-1", status_contrato: "ativo", valor_mensal: 1290 },
  { id: "contrato-2", nome_contrato: "Servico avulso", cliente_id: "cliente-2", status_contrato: "ativo", valor_mensal: 390 },
];

function setup() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 600_000 } },
  });
  const wrapper = ({ children }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(() => useContratosPageData(), { wrapper });
}

describe("Contratos: leitura principal preservada", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listResource.mockImplementation(async (resource) => resource === "Contrato" ? contratosConfirmados : []);
  });

  it("consulta Contrato antes dos dados auxiliares e confirma a lista", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.hasConfirmedContracts).toBe(true));
    expect(mocks.listResource.mock.calls[0][0]).toBe("Contrato");
    expect(result.current.contratos).toHaveLength(2);
    expect(result.current.stats.ativos).toBe(2);
    expect(result.current.error).toBeNull();
    await waitFor(() => expect(result.current.financialSummaryAvailable).toBe(true));
  });

  it("falha do Financeiro nao esconde contratos nem inventa ausencia de dados", async () => {
    mocks.listResource.mockImplementation(async (resource) => {
      if (resource === "Financeiro") throw Object.assign(new Error("Servidor indisponivel"), { status: 503 });
      return resource === "Contrato" ? contratosConfirmados : [];
    });
    const { result } = setup();
    await waitFor(() => expect(result.current.auxiliaryReadFailures).toContain("Financeiro"));
    expect(result.current.hasConfirmedContracts).toBe(true);
    expect(result.current.contratos).toHaveLength(2);
    expect(result.current.error).toBeNull();
    expect(result.current.financialSummaryAvailable).toBe(false);
    expect(result.current.stats.ativos).toBe(2);
  });

  it("recupera 429 automaticamente e preserva os contratos", async () => {
    let attempts = 0;
    mocks.listResource.mockImplementation(async (resource) => {
      if (resource !== "Contrato") return [];
      if (attempts++ === 0) throw Object.assign(new Error("Limite temporario"), { status: 429 });
      return contratosConfirmados;
    });
    const realSetTimeout = window.setTimeout.bind(window);
    let recovery = null;
    const timeoutSpy = vi.spyOn(window, "setTimeout").mockImplementation((callback, delay, ...args) => {
      if (delay === 5_000) { recovery = callback; return 99999; }
      return realSetTimeout(callback, delay, ...args);
    });
    try {
      const { result } = setup();
      await waitFor(() => expect(result.current.error?.status).toBe(429));
      expect(typeof recovery).toBe("function");
      await act(async () => { recovery(); });
      await waitFor(() => expect(result.current.hasConfirmedContracts).toBe(true));
      expect(result.current.contratos).toHaveLength(2);
      expect(result.current.error).toBeNull();
      expect(attempts).toBe(2);
    } finally { timeoutSpy.mockRestore(); }
  });

  it("429 na lista principal nao e tratado como zero contratos", async () => {
    mocks.listResource.mockImplementation(async (resource) => {
      if (resource === "Contrato") throw Object.assign(new Error("Limite temporario"), { status: 429 });
      return [];
    });
    const { result } = setup();
    await waitFor(() => expect(result.current.error?.status).toBe(429));
    expect(result.current.hasConfirmedContracts).toBe(false);
    expect(result.current.financialSummaryAvailable).toBe(false);
    expect(mocks.listResource).toHaveBeenCalledTimes(1);
  });
});
