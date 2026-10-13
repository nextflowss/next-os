import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listResource: vi.fn(),
}));

vi.mock("@/services/access/access.service", () => ({
  authorizedDataService: { listResource: mocks.listResource },
  accessService: { listResponsibleDirectory: vi.fn().mockResolvedValue([]) },
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/api/base44Client", () => ({ base44: { entities: {}, functions: {} } }));
vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({ canPerform: () => true }),
}));

import { usePecasPageData } from "./useNextOS";

const published = Array.from({ length: 23 }, (_, index) => ({
  id: "piece-" + index, nome_peca: "Reel " + index, tipo_de_peca: "reels",
  status_da_peca: "publicado", arquivado: false,
}));
const pieces = [
  ...published,
  { id: "piece-24", nome_peca: "Reel 24", tipo_de_peca: "reels", status_da_peca: "aprovado", arquivado: false },
  { id: "piece-arquivada", status_da_peca: "producao", arquivado: true },
];

function setup() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  const wrapper = ({ children }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(() => usePecasPageData(), { wrapper });
}

describe("usePecasPageData - Entregáveis", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listResource.mockImplementation(async (resource) => resource === "PecaConteudo" ? pieces : []);
  });

  it("carrega 24 entregáveis e 23 publicados sem consultar o histórico de ConversaIA", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.stats.total).toBe(24));
    expect(result.current.stats.publicadas).toBe(23);
    expect(result.current.error).toBe(null);
    expect(result.current.isLoading).toBe(false);
    expect(mocks.listResource.mock.calls.map(call => call[0])).not.toContain("ConversaIA");
    expect(mocks.listResource.mock.calls.map(call => call[0])).toContain("PecaConteudo");
  });

  it("uma consulta de Clientes negada não esconde entregáveis autorizados", async () => {
    mocks.listResource.mockImplementation(async (resource) => {
      if (resource === "Clientes" || resource === "Cliente") {
        throw Object.assign(new Error("Acesso negado"), { status: 403 });
      }
      return resource === "PecaConteudo" ? pieces : [];
    });
    const { result } = setup();
    await waitFor(() => expect(result.current.partialErrors).toContain("Clientes"));
    expect(result.current.stats.total).toBe(24);
    expect(result.current.error).toBe(null);
    expect(result.current.isLoading).toBe(false);
  });

  it("não apresenta entregáveis de terceiros quando a leitura principal é proibida", async () => {
    mocks.listResource.mockImplementation(async (resource) => {
      if (resource === "PecaConteudo") throw Object.assign(new Error("Permissão negada"), { status: 403 });
      return [];
    });
    const { result } = setup();
    await waitFor(() => expect(result.current.error?.status).toBe(403));
    expect(result.current.pecas).toEqual([]);
    expect(result.current.isLoading).toBe(false);
  });
});
