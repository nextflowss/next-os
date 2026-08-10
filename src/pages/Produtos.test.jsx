// @ts-nocheck
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Produtos from "./Produtos";

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock("@/api/base44Client", () => ({
  base44: { functions: { invoke: mocks.invoke } },
}));

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter><Produtos /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Produtos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("IntersectionObserver", class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
  });

  it("carrega os planos pelo backend público", async () => {
    mocks.invoke.mockResolvedValue({
      data: {
        products: [{
          id: "plan-1",
          nome_produto: "Plano Authority",
          linha: "Assinatura",
          tipo_contrato: "recorrencia",
          preco: 1500,
          preco_tipo: "fixo",
          resumo_comercial: "Presença digital completa.",
          servicos_incluidos: [],
          entregaveis: [],
          visivel_no_site: true,
          status: "ativo",
          ordem_exibicao_site: 1,
        }],
      },
    });

    renderPage();

    expect(await screen.findByText("Plano Authority")).toBeTruthy();
    expect(mocks.invoke).toHaveBeenCalledWith("publicPortfolio", { operation: "catalog" });
    expect(screen.queryByText(/Não foi possível carregar/)).toBeNull();
  });
});
