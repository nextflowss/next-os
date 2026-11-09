import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router-dom";
const layoutAuthState = vi.hoisted(() => ({ isPlatformAdmin: false, getCompanyBranding: vi.fn() }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { full_name: "Pessoa Teste", role: "admin" }, canAccessModule: () => true, isPlatformAdmin: layoutAuthState.isPlatformAdmin, empresaId: "empresa-teste", empresaNome: "Empresa Teste" }) }));
vi.mock("@/services/access/access.service", () => ({ authorizedDataService: { getCompanyBranding: layoutAuthState.getCompanyBranding } }));
vi.mock("@/api/base44Client", () => ({ base44: { auth: { logout: vi.fn() } } }));
vi.mock("../NextLogo", () => ({ default: () => <span>Next OS</span> }));
vi.mock("../ThemeToggle", () => ({ default: () => <button type="button">Tema</button> }));
import OSLayout, { PRIMARY_FLOW_NAV_ITEMS, PRODUCTION_NAV_ITEMS } from "./OSLayout";

const baseRoutes = ["/os/clientes", "/os/propostas", "/os/contratos", "/os/financeiro/caixa", "/os/ciclos", "/os/tarefas", "/os/pecas"];
const productionRoutes = ["/os/ciclos", "/os/tarefas", "/os/pecas"];
function Probe() { const { pathname } = useLocation(); return <output data-testid="pathname">{pathname}</output>; }
function setup(path = "/os/tarefas") { return render(<MemoryRouter initialEntries={[path]}><Probe/><OSLayout/></MemoryRouter>); }
afterEach(() => { layoutAuthState.isPlatformAdmin = false; layoutAuthState.getCompanyBranding.mockReset().mockResolvedValue({}); cleanup(); });
describe("menu de navegacao compacto", () => {
  it("usa o logotipo cadastrado da empresa no shell", async () => {
    layoutAuthState.getCompanyBranding.mockResolvedValue({ nome_fantasia: "Empresa Teste", logo_url: "https://cdn.test/logo.png" });
    setup();
    expect((await screen.findAllByAltText("Logo Empresa Teste")).length).toBeGreaterThan(0);
  });
  it("preserva as rotas centrais do fluxo", () => {
    expect(PRIMARY_FLOW_NAV_ITEMS.map(item => item.to)).toEqual(baseRoutes);
    expect(PRODUCTION_NAV_ITEMS.map(item => item.to)).toEqual(productionRoutes);
  });
  it("mantem o trabalho diario visivel e os grupos fechados inicialmente", () => {
    const { container } = setup();
    const nav = within(container.querySelector("aside")).getByRole("navigation");
    for (const name of ["Hoje", "Tarefas", "Clientes", "Nex"]) expect(within(nav).getByRole("link", {name})).toBeTruthy();
    expect(within(nav).queryByRole("link", {name:"Visão Geral"})).toBeNull();
    expect(within(nav).getAllByRole("button")).toHaveLength(4);
    for (const name of ["Comercial","Produção","Financeiro","Mais"]) expect(within(nav).getByRole("button",{name}).getAttribute("aria-expanded")).toBe("false");
    expect(within(nav).queryByRole("link",{name:"Roteiros IA"})).toBeNull();
  });
  it("mostra o atalho SaaS somente para Super Admin da plataforma", () => {
    let view = setup("/os");
    let nav = within(view.container.querySelector("aside")).getByRole("navigation");
    expect(within(nav).queryByRole("link", { name: "SaaS" })).toBeNull();
    cleanup();

    layoutAuthState.isPlatformAdmin = true;
    view = setup("/os/saas");
    nav = within(view.container.querySelector("aside")).getByRole("navigation");
    const saas = within(nav).getByRole("link", { name: "SaaS" });
    expect(saas.getAttribute("href")).toBe("/os/saas");
    expect(saas.getAttribute("aria-current")).toBe("page");
  });

  it("abre Producao e mostra Roteiros IA, fechando a categoria anterior", () => {
    const {container} = setup();
    const nav = within(container.querySelector("aside")).getByRole("navigation");
    fireEvent.click(within(nav).getByRole("button",{name:"Comercial"}));
    expect(within(nav).getByRole("link",{name:"Propostas"}).getAttribute("href")).toBe("/os/propostas");
    fireEvent.click(within(nav).getByRole("button",{name:"Produção"}));
    expect(within(nav).queryByRole("link",{name:"Propostas"})).toBeNull();
    expect(within(nav).getByRole("link",{name:"Roteiros IA"}).getAttribute("href")).toBe("/os/roteiros");
    expect(within(nav).getByRole("link",{name:"Tarefas"}).getAttribute("aria-current")).toBe("page");
    fireEvent.click(within(nav).getByRole("button",{name:"Produção"}));
    expect(within(nav).queryByRole("link",{name:"Roteiros IA"})).toBeNull();
  });
  it("restaura a fonte e as setas alinhadas a direita, com rolagem discreta", () => {
    const {container} = setup();
    const desktop = within(container.querySelector("aside")).getByRole("navigation");
    expect(desktop.className).toContain("os-sidebar-nav");
    expect(desktop.className).toContain("overflow-y-auto");
    for (const name of ["Comercial", "Produção", "Financeiro", "Mais"]) {
      const button = within(desktop).getByRole("button", {name});
      expect(button.className).toContain("text-sm");
      expect(button.className).toContain("justify-between");
      expect(button.className).not.toContain("text-base");
      expect(button.lastElementChild.getAttribute("class")).not.toContain("ml-1");
    }
    fireEvent.click(screen.getByRole("button", {name:"Abrir menu"}));
    const mobile = within(container.querySelectorAll("aside")[1]).getByRole("navigation");
    expect(mobile.className).toContain("os-sidebar-nav");
    const finance = within(mobile).getByRole("button", {name:"Financeiro"});
    expect(finance.className).toContain("text-sm");
    expect(finance.lastElementChild.getAttribute("class")).not.toContain("ml-1");
    fireEvent.click(finance);
    expect(within(mobile).getByRole("link",{name:"Simulador"})).toBeTruthy();
  });

  it("empacota recursos eventuais em Mais sem mudar as rotas", () => {
    const {container} = setup("/os/config/usuarios");
    const nav = within(container.querySelector("aside")).getByRole("navigation");
    fireEvent.click(within(nav).getByRole("button",{name:"Mais"}));
    expect(within(nav).getByRole("link",{name:"Visão Geral"}).getAttribute("href")).toBe("/os");
    expect(within(nav).getByRole("link",{name:"Catálogo"}).getAttribute("href")).toBe("/os/catalogo");
    const urls = within(nav).getAllByRole("link")
      .filter((link) => ["/os/config/usuarios","/os/docs","/os/config"].includes(link.getAttribute("href")))
      .map((link) => ({name:link.textContent.trim(),url:link.getAttribute("href")}));
    expect(urls).toEqual([
      {name:"Usuários",url:"/os/config/usuarios"},
      {name:"Manual",url:"/os/docs"},
      {name:"Configurações",url:"/os/config"},
    ]);
    expect(within(nav).getByRole("link",{name:"Usuários"}).getAttribute("aria-current")).toBe("page");
    expect(within(nav).queryByRole("link",{name:"Usuários e acessos"})).toBeNull();
  });

  it("abre Mais com Simulador preservando a URL", () => {
    const {container} = setup("/os/financeiro/simulador");
    const nav = within(container.querySelector("aside")).getByRole("navigation");
    fireEvent.click(within(nav).getByRole("button",{name:"Mais"}));
    expect(within(nav).getByRole("link",{name:"Simulador"}).getAttribute("href")).toBe("/os/financeiro/simulador");
    expect(within(nav).getByRole("link",{name:"Simulador"}).getAttribute("aria-current")).toBe("page");
    expect(within(nav).queryByRole("link",{name:"Simulador de divisão"})).toBeNull();
  });

  it("abre modulo no mobile com rota preservada", () => {
    const {container} = setup("/os/ciclos");
    fireEvent.click(screen.getByRole("button",{name:"Abrir menu"}));
    const mobile = within(container.querySelectorAll("aside")[1]).getByRole("navigation");
    fireEvent.click(within(mobile).getByRole("button",{name:"Produção"}));
    fireEvent.click(within(mobile).getByRole("link",{name:"Entregas"}));
    expect(screen.getByTestId("pathname").textContent).toBe("/os/pecas");
  });
  it("reduz a faixa lateral direita sem mover o rodapé e preserva a rolagem do menu", () => {
    const { container } = setup();
    const desktopSidebar = container.querySelector("aside");
    const desktopNav = within(desktopSidebar).getByRole("navigation");
    expect(desktopSidebar.className).toContain("w-56");
    expect(desktopNav.className).toContain("flex-1");
    expect(desktopNav.className).toContain("overflow-y-auto");
    expect(desktopNav.parentElement.className).toContain("h-full");

    fireEvent.click(screen.getByRole("button",{name:"Abrir menu"}));
    const drawer = container.querySelector(".os-mobile-drawer");
    const mobileSidebar = drawer.querySelector("aside");
    const mobileNav = within(mobileSidebar).getByRole("navigation");
    expect(mobileSidebar.className).toContain("w-56");
    expect(mobileSidebar.className).toContain("max-w-[calc(100vw-2rem)]");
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
    fireEvent.click(within(sidebar).getByRole("button",{name:"Produção"}));
    expect(sidebar.className).toContain("w-56");
    expect(within(sidebar).getByRole("link",{name:"Roteiros IA"})).toBeTruthy();
  });
});
