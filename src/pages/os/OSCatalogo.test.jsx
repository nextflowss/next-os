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

describe("ordem das ações do Catálogo", () => {
  it("mantém arquivados em terceiro, inclusive após alternar a visualização", () => {
    render(<OSCatalogo />);
    openActions();
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Atualizar catálogo", "Sincronizar catálogo", "Ver arquivados",
    ]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Ver arquivados" }));
    openActions();
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Atualizar catálogo", "Sincronizar catálogo", "Ocultar arquivados",
    ]);
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("preserva a atualização e a confirmação obrigatória antes da sincronização", () => {
    render(<OSCatalogo />);
    openActions();
    fireEvent.click(screen.getByRole("menuitem", { name: "Atualizar catálogo" }));
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    openActions();
    fireEvent.click(screen.getByRole("menuitem", { name: "Sincronizar catálogo" }));
    expect(screen.getByRole("button", { name: "Confirmar sincronização" })).toBeTruthy();
    expect(mocks.sync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(mocks.sync).not.toHaveBeenCalled();
  });
});
