import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ canCreate: true, openClient: null }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ canPerform: () => state.canCreate }) }));
vi.mock("@/features/os/clientes/ClienteModal", () => ({ ClienteModal: ({ open, cliente }) => open ? <div role="dialog">{cliente?.nome || "Novo cliente"}</div> : null }));
vi.mock("@/hooks/next-os/useNextOS", () => ({ useClientesPageData: () => ({
  clientes: [
    { id: "a", nome: "Cliente ativo", status: "ativo" },
    { id: "l", nome: "Contato lead", status: "lead" },
    { id: "p", nome: "Cliente pausado", status: "pausado" },
  ], stats: { total: 3, ativos: 1, leads: 1, pausados: 1, encerrados: 0, comContratos: 1 },
  isLoading: false, isFetching: false, error: null, refetchAll: vi.fn(), getContractCount: () => 1,
}) }));
import OSClientes from "./OSClientes";

beforeEach(() => { state.canCreate = true; });
afterEach(cleanup);

describe("CRM compacto com ativos por padrao", () => {
  it("inicia em ativos sem duplicar filtros em botoes", () => {
    const { container } = render(<OSClientes />);
    expect(/** @type {HTMLSelectElement} */ (screen.getByRole("combobox", { name: "Filtrar clientes" })).value).toBe("ativo");
    expect(screen.getByText("Cliente ativo")).toBeTruthy();
    expect(screen.queryByText("Contato lead")).toBeNull();
    expect(screen.queryByText("Cliente pausado")).toBeNull();
    expect(container.querySelector(".os-segment-strip")).toBeNull();
    expect(screen.queryByRole("button", { name: "Todos" })).toBeNull();
  });
  it("permite consultar leads e todos sem apagar registros nem alterar os dados", () => {
    render(<OSClientes />);
    const select = screen.getByRole("combobox", { name: "Filtrar clientes" });
    fireEvent.change(select, { target: { value: "lead" } });
    expect(screen.getByText("Contato lead")).toBeTruthy();
    expect(screen.queryByText("Cliente ativo")).toBeNull();
    fireEvent.change(select, { target: { value: "todos" } });
    expect(screen.getByText("Cliente ativo")).toBeTruthy();
    expect(screen.getByText("Cliente pausado")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "pausado" } });
    expect(screen.getByText("Cliente pausado")).toBeTruthy();
    expect(screen.queryByText("Contato lead")).toBeNull();
  });
  it("preserva permissao de cadastro", () => {
    state.canCreate = false;
    render(<OSClientes />);
    expect(screen.queryByRole("button", { name: "Novo cliente" })).toBeNull();
  });
});
