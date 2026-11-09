import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router-dom";

const layoutAuthState = vi.hoisted(() => ({
  isPlatformAdmin: false,
  empresaIsPlataforma: false,
  getCompanyBranding: vi.fn(),
}));

vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({
    user: { full_name: "Pessoa Teste", role: "admin" },
    canAccessModule: () => true,
    isPlatformAdmin: layoutAuthState.isPlatformAdmin,
    empresaIsPlataforma: layoutAuthState.empresaIsPlataforma,
    empresaId: "empresa-teste",
    empresaNome: "Empresa Teste",
  }),
}));
vi.mock("@/services/access/access.service", () => ({ authorizedDataService: { getCompanyBranding: layoutAuthState.getCompanyBranding } }));
vi.mock("@/api/base44Client", () => ({ base44: { auth: { logout: vi.fn() } } }));
vi.mock("../NextLogo", () => ({ default: () => <span>Next Logo</span> }));
vi.mock("../ThemeToggle", () => ({ default: () => <button type="button">Tema</button> }));
import OSLayout, { PRIMARY_FLOW_NAV_ITEMS, PRODUCTION_NAV_ITEMS } from "./OSLayout";

const baseRoutes = ["/os/clientes", "/os/propostas", "/os/contratos", "/os/financeiro/caixa", "/os/ciclos", "/os/tarefas", "/os/pecas"];
const productionRoutes = ["/os/ciclos", "/os/tarefas", "/os/pecas"];
function Probe() { const { pathname } = useLocation(); return <output data-testid="pathname">{pathname}</output>; }
function setup(path = "/os/tarefas") { return render(<MemoryRouter initialEntries={[path]}><Probe/><OSLayout/></MemoryRouter>); }

afterEach(() => {
  layoutAuthState.isPlatformAdmin = false;
  layoutAuthState.empresaIsPlataforma = false;
  layoutAuthState.getCompanyBranding.mockReset().mockResolvedValue({});
  cleanup();
});

describe("menu de navegacao compacto", () => {
  it("usa o logotipo cadastrado da empresa no shell", async () => {
    layoutAuthState.getCompanyBranding.mockResolvedValue({ nome_fantasia: "Empresa Teste", logo_url: "https://cdn.test/logo.png" });
    setup();
    expect((await screen.findAllByAltText("Logo Empresa Teste")).length).toBeGreaterThan(0);
  });

  it("restaura o NextLogo quando a empresa da plataforma nao tem logo customizado", async () => {
    layoutAuthState.empresaIsPlataforma = true;
    layoutAuthState.getCompanyBranding.mockResolvedValue({});
    setup();
    expect((await screen.findAllByText("Next Logo")).length).toBeGreaterThan(0);
  });

  it("preserva as rotas centrais do fluxo", () => {
    expect(PRIMARY_FLOW_NAV_ITEMS.map(item => item.to)).toEqual(baseRoutes);
    expect(PRODUCTION_NAV_ITEMS.map(item => item.to)).toEqual(productionRoutes);
  });

  it("mantem tarefas e entregaveis no trabalho diario", () => {
    const { container } = setup();
    const nav = within(container.querySelector("aside")).getByRole("navigation");
    for (const name of ["Hoje", "Tarefas", "Entregáveis", "Clientes", "Nex"]) expect(within(nav).getByRole("link", {name})).toBeTruthy();
    expect(within(nav).getAllByRole("button")).toHaveLength(5);
    for (const name of ["Comercial","Produção","Financeiro","Catálogos","Sistema"]) expect(within(nav).getByRole("button",{name}).getAttribute("aria-expanded")).toBe("false");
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

  it("abre Producao e mostra Roteiros e Mensuracao", () => {
    const {container} = setup();
    const nav = within(container.querySelector("aside")).getByRole("navigation");
    fireEvent.click(within(nav).getByRole("button",{name:"Produção"}));
    expect(within(nav).getByRole("link",{name:"Roteiros IA"}).getAttribute("href")).toBe("/os/roteiros");
    expect(within(nav).getByRole("link",{name:"Mensuração"}).getAttribute("href")).toBe("/os/mensuracao");
    expect(within(nav).getByRole("link",{name:"Tarefas"}).getAttribute("aria-current")).toBe("page");
  });

  it("mantem grupos compactos e rolagem no desktop e mobile", () => {
    const {container} = setup();
    const desktop = within(container.querySelector("aside")).getByRole("navigation");
    expect(desktop.className).toContain("overflow-y-auto");
    for (const name of ["Comercial", "Produção", "Financeiro", "Catálogos", "Sistema"]) {
      const button = within(desktop).getByRole("button", {name});
      expect(button.className).toContain("text-sm");
      expect(button.className).toContain("justify-between");
    }
    fireEvent.click(screen.getByRole("button", {name:"Abrir menu"}));
    const mobile = within(container.querySelectorAll("aside")[1]).getByRole("navigation");
    expect(mobile.className).toContain("overflow-y-auto");
    fireEvent.click(within(mobile).getByRole("button", {name:"Financeiro"}));
    expect(within(mobile).getByRole("link",{name:"Relatório financeiro"})).toBeTruthy();
  });

  it("separa servicos e produtos e restringe portfolio ao Super Admin", () => {
    let view = setup("/os/catalogo/servicos");
    let nav = within(view.container.querySelector("aside")).getByRole("navigation");
    fireEvent.click(within(nav).getByRole("button",{name:"Catálogos"}));
    expect(within(nav).getByRole("link",{name:"Serviços"}).getAttribute("href")).toBe("/os/catalogo/servicos");
    expect(within(nav).getByRole("link",{name:"Produtos"}).getAttribute("href")).toBe("/os/catalogo/produtos");
    fireEvent.click(within(nav).getByRole("button",{name:"Sistema"}));
    expect(within(nav).queryByRole("link",{name:"Portfólio"})).toBeNull();
    cleanup();

    layoutAuthState.isPlatformAdmin = true;
    view = setup("/os/trabalhos");
    nav = within(view.container.querySelector("aside")).getByRole("navigation");
    fireEvent.click(within(nav).getByRole("button",{name:"Sistema"}));
    expect(within(nav).getByRole("link",{name:"Portfólio"}).getAttribute("href")).toBe("/os/trabalhos");
  });

  it("mantem Simulador dentro de Financeiro", () => {
    const {container} = setup("/os/financeiro/simulador");
    const nav = within(container.querySelector("aside")).getByRole("navigation");
    fireEvent.click(within(nav).getByRole("button",{name:"Financeiro"}));
    expect(within(nav).getByRole("link",{name:"Simulador"}).getAttribute("href")).toBe("/os/financeiro/simulador");
    expect(within(nav).getByRole("link",{name:"Simulador"}).getAttribute("aria-current")).toBe("page");
  });

  it("abre Entregaveis diretamente no mobile", () => {
    const {container} = setup("/os/tarefas");
    fireEvent.click(screen.getByRole("button",{name:"Abrir menu"}));
    const mobile = within(container.querySelectorAll("aside")[1]).getByRole("navigation");
    fireEvent.click(within(mobile).getByRole("link",{name:"Entregáveis"}));
    expect(screen.getByTestId("pathname").textContent).toBe("/os/pecas");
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
