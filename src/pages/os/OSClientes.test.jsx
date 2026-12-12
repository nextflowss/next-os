import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({ canCreate: true, openClient: null }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ canPerform: () => state.canCreate, canAccessModule: () => state.canCreate }) }));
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
    const { container } = render(<MemoryRouter><OSClientes /></MemoryRouter>);
    expect(/** @type {HTMLSelectElement} */ (screen.getByRole("combobox", { name: "Filtrar clientes" })).value).toBe("ativo");
    expect(screen.getByText("Cliente ativo")).toBeTruthy();
    expect(screen.queryByText("Contato lead")).toBeNull();
    expect(screen.queryByText("Cliente pausado")).toBeNull();
    expect(container.querySelector(".os-segment-strip")).toBeNull();
    expect(screen.queryByRole("button", { name: "Todos" })).toBeNull();
  });
  it("permite consultar leads e todos sem apagar registros nem alterar os dados", () => {
    render(<MemoryRouter><OSClientes /></MemoryRouter>);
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
  it("abre cliente específico mesmo fora do filtro padrão e cria atalhos contextualizados", () => {
    render(<MemoryRouter initialEntries={["/os/clientes?cliente=l"]}><OSClientes /></MemoryRouter>);
    expect(screen.getByText("Contato lead")).toBeTruthy();
    expect(screen.queryByText("Cliente ativo")).toBeNull();
    expect(screen.getByRole("link", {name:"Nova proposta para Contato lead"}).getAttribute("href")).toBe("/os/propostas?cliente=l");
    expect(screen.getByRole("link", {name:"Novo contrato para Contato lead"}).getAttribute("href")).toBe("/os/contratos?novo=1&cliente=l");
    fireEvent.click(screen.getByRole("button",{name:"Ver todos os clientes"}));
    expect(screen.getByText("Cliente ativo")).toBeTruthy();
  });
  it("abre a ficha por uma ação semântica acessível ao teclado", () => {
    render(<MemoryRouter><OSClientes /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button",{name:"Abrir cliente Cliente ativo"}));
    expect(screen.getByRole("dialog").textContent).toContain("Cliente ativo");
  });
  it("preserva permissao de cadastro", () => {
    state.canCreate = false;
    render(<MemoryRouter><OSClientes /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: "Novo cliente" })).toBeNull();
  });
});
