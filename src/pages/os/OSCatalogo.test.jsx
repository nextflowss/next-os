import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ refresh: vi.fn(), sync: vi.fn() }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ isPlatformAdmin: true }) }));
vi.mock("@/hooks/next-os/useNextOS", () => ({
  useCatalogoPageData: () => ({ items: [], stats: { total: 0, visiveis: 0, ativos: 0, emUso: 0 }, isLoading: false, isFetching: false, error: null, refetchAll: mocks.refresh }),
  useSeedCatalogoMutation: () => ({ isPending: false, mutateAsync: mocks.sync }),
  useToggleCatalogoVisibilityMutation: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));
vi.mock("@/features/os/catalogo/CatalogoModal", () => ({ CatalogoModal: () => null }));
vi.mock("@/features/os/catalogo/ProdutoCatalogoModal", () => ({ ProdutoCatalogoModal: () => null }));

import OSCatalogo from "./OSCatalogo";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.refresh.mockResolvedValue(undefined);
  mocks.sync.mockResolvedValue(undefined);
});
afterEach(cleanup);

function openActions() {
  fireEvent.pointerDown(screen.getByRole("button", { name: "Mais ações" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
}

describe("catalogos simplificados", () => {
  it("mantem as acoes de servicos em ordem simples", () => {
    render(<OSCatalogo mode="servicos" />);
    openActions();
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Atualizar", "Sincronizar serviços", "Ver arquivados",
    ]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Ver arquivados" }));
    openActions();
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Atualizar", "Sincronizar serviços", "Ocultar arquivados",
    ]);
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("preserva a confirmacao antes de sincronizar servicos", () => {
    render(<OSCatalogo mode="servicos" />);
    openActions();
    fireEvent.click(screen.getByRole("menuitem", { name: "Atualizar" }));
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    openActions();
    fireEvent.click(screen.getByRole("menuitem", { name: "Sincronizar serviços" }));
    expect(screen.getByRole("button", { name: "Confirmar sincronização" })).toBeTruthy();
    expect(mocks.sync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  });

  it("produtos nao expõem sincronizacao de servicos", () => {
    render(<OSCatalogo mode="produtos" />);
    expect(screen.getByRole("heading", { name: "Produtos" })).toBeTruthy();
    openActions();
    const labels = screen.getAllByRole("menuitem").map((item) => item.textContent);
    expect(labels).toEqual(["Atualizar", "Ver arquivados"]);
    expect(labels).not.toContain("Sincronizar serviços");
  });
});
