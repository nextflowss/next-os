import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router-dom";
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { full_name: "Pessoa Teste", role: "admin" }, canAccessModule: () => true }) }));
vi.mock("@/api/base44Client", () => ({ base44: { auth: { logout: vi.fn() } } }));
vi.mock("../NextLogo", () => ({ default: () => <span>Next OS</span> }));
vi.mock("../ThemeToggle", () => ({ default: () => <button type="button">Tema</button> }));
import OSLayout, { PRIMARY_FLOW_NAV_ITEMS, PRODUCTION_NAV_ITEMS } from "./OSLayout";

const baseRoutes = ["/os/clientes", "/os/propostas", "/os/contratos", "/os/financeiro/caixa", "/os/ciclos", "/os/tarefas", "/os/pecas"];
const productionRoutes = ["/os/ciclos", "/os/tarefas", "/os/pecas"];
function Probe() { const { pathname } = useLocation(); return <output data-testid="pathname">{pathname}</output>; }
function setup(path = "/os/tarefas") { return render(<MemoryRouter initialEntries={[path]}><Probe/><OSLayout/></MemoryRouter>); }
afterEach(cleanup);
describe("menu de navegacao compacto", () => {
  it("preserva as rotas centrais do fluxo", () => {
    expect(PRIMARY_FLOW_NAV_ITEMS.map(item => item.to)).toEqual(baseRoutes);
    expect(PRODUCTION_NAV_ITEMS.map(item => item.to)).toEqual(productionRoutes);
  });
  it("exibe inicio e grupos fechados inicialmente", () => {
    const { container } = setup();
    const nav = within(container.querySelector("aside")).getByRole("navigation");
    expect(within(nav).getByRole("link", {name:"Hoje"})).toBeTruthy();
    expect(within(nav).getByRole("link", {name:"Visão Geral"})).toBeTruthy();
    expect(within(nav).getByRole("link", {name:"Central IA"})).toBeTruthy();
    expect(within(nav).getAllByRole("button")).toHaveLength(4);
    for (const name of ["Comercial","Operação","Financeiro","Sistema"]) expect(within(nav).getByRole("button",{name}).getAttribute("aria-expanded")).toBe("false");
    expect(within(nav).queryByRole("link",{name:"Roteiros IA"})).toBeNull();
  });
  it("abre Operacao e mostra Roteiros IA, fechando a categoria anterior", () => {
    const {container} = setup();
    const nav = within(container.querySelector("aside")).getByRole("navigation");
    fireEvent.click(within(nav).getByRole("button",{name:"Comercial"}));
    expect(within(nav).getByRole("link",{name:"CRM"}).getAttribute("href")).toBe("/os/clientes");
    fireEvent.click(within(nav).getByRole("button",{name:"Operação"}));
    expect(within(nav).queryByRole("link",{name:"CRM"})).toBeNull();
    expect(within(nav).getByRole("link",{name:"Roteiros IA"}).getAttribute("href")).toBe("/os/roteiros");
    expect(within(nav).getByRole("link",{name:"Tarefas"}).getAttribute("aria-current")).toBe("page");
    fireEvent.click(within(nav).getByRole("button",{name:"Operação"}));
    expect(within(nav).queryByRole("link",{name:"Tarefas"})).toBeNull();
  });
  it("abre modulo no mobile com rota preservada", () => {
    const {container} = setup("/os/ciclos");
    fireEvent.click(screen.getByRole("button",{name:"Abrir menu"}));
    const mobile = within(container.querySelectorAll("aside")[1]).getByRole("navigation");
    fireEvent.click(within(mobile).getByRole("button",{name:"Operação"}));
    fireEvent.click(within(mobile).getByRole("link",{name:"Entregáveis"}));
    expect(screen.getByTestId("pathname").textContent).toBe("/os/pecas");
  });
  it("reduz a faixa lateral direita sem mover o rodapé e preserva a rolagem do menu", () => {
    const { container } = setup();
    const desktopSidebar = container.querySelector("aside");
    const desktopNav = within(desktopSidebar).getByRole("navigation");
    expect(desktopSidebar.className).toContain("w-60");
    expect(desktopNav.className).toContain("flex-1");
    expect(desktopNav.className).toContain("overflow-y-auto");
    expect(desktopNav.parentElement.className).toContain("h-full");

    fireEvent.click(screen.getByRole("button",{name:"Abrir menu"}));
    const drawer = container.querySelector(".os-mobile-drawer");
    const mobileSidebar = drawer.querySelector("aside");
    const mobileNav = within(mobileSidebar).getByRole("navigation");
    expect(mobileSidebar.className).toContain("w-[calc(100vw-3.5rem)]");
    expect(mobileSidebar.className).toContain("max-w-[32rem]");
    expect(mobileNav.parentElement.className).toContain("h-full");
    expect(mobileNav.className).toContain("flex-1");
    expect(mobileNav.className).toContain("overflow-y-auto");
    expect(mobileNav.nextElementSibling.textContent).toContain("Sair");
    fireEvent.click(within(mobileNav).getByRole("button",{name:"Operação"}));
    expect(within(mobileNav).getByRole("link",{name:"Roteiros IA"})).toBeTruthy();
  });

  it("desktop estreito conserva acesso as categorias", () => {
    const {container} = setup();
    const sidebar = container.querySelector("aside");
    fireEvent.click(within(sidebar).getByRole("button",{name:"Recolher menu lateral"}));
    expect(sidebar.className).toContain("w-16");
    fireEvent.click(within(sidebar).getByRole("button",{name:"Operação"}));
    expect(sidebar.className).toContain("w-60");
    expect(within(sidebar).getByRole("link",{name:"Tarefas"})).toBeTruthy();
  });
});
