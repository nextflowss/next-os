import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router-dom";

const layoutAuthState = vi.hoisted(() => ({
  isPlatformAdmin: false,
  empresaIsPlataforma: false,
  allowedModules: null,
  billingRecoveryOnly: false,
  getCompanyBranding: vi.fn(),
}));

vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({
    user: { full_name: "Pessoa Teste", role: "admin" },
    canAccessModule: (module) => !layoutAuthState.allowedModules || layoutAuthState.allowedModules.includes(module),
    billingRecoveryOnly: layoutAuthState.billingRecoveryOnly,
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
  layoutAuthState.allowedModules = null;
  layoutAuthState.billingRecoveryOnly = false;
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

  it("agrupa módulos por finalidade sem esconder a rota ativa", () => {
    const { container } = setup();
    const nav = within(container.querySelector("aside")).getByRole("navigation");
    for (const name of ["Hoje", "Visão Geral", "Nex"]) expect(within(nav).getByRole("link", { name })).toBeTruthy();
    expect(within(nav).getAllByRole("button")).toHaveLength(4);
    for (const name of ["Comercial", "Financeiro", "Mais"]) expect(within(nav).getByRole("button", { name }).getAttribute("aria-expanded")).toBe("false");
    expect(within(nav).getByRole("button", { name: "Operação" }).getAttribute("aria-expanded")).toBe("true");
    expect(within(nav).getByRole("link", { name: "Tarefas" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link", { name: "Entregáveis" }).getAttribute("href")).toBe("/os/pecas");
    expect(within(nav).getByRole("link", { name: "Roteiros IA" }).getAttribute("href")).toBe("/os/roteiros");
    fireEvent.click(within(nav).getByRole("button", { name: "Comercial" }));
    expect(within(nav).getByRole("link", { name: "Clientes" }).getAttribute("href")).toBe("/os/clientes");
    expect(within(nav).getByRole("button", { name: "Operação" }).getAttribute("aria-expanded")).toBe("false");
  });

  it("preserva o acesso a Visão Geral, Mensuração e catálogo sem expor administração", () => {
    const { container } = setup("/os");
    const nav = within(container.querySelector("aside")).getByRole("navigation");
    expect(within(nav).getByRole("link", { name: "Visão Geral" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("button", { name: "Mais" }).getAttribute("aria-expanded")).toBe("false");
    expect(within(nav).getByRole("button", { name: "Operação" }).getAttribute("aria-expanded")).toBe("true");
    expect(within(nav).queryByRole("link", { name: "Serviços" })).toBeNull();
    fireEvent.click(within(nav).getByRole("button", { name: "Mais" }));
    for (const name of ["Serviços", "Produtos", "Mensuração", "Configurações"]) expect(within(nav).getByRole("link", { name })).toBeTruthy();
    expect(within(nav).getAllByRole("link", { name: "Visão Geral" })).toHaveLength(1);
    expect(within(nav).queryByRole("link", { name: "Portfólio" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "SaaS" })).toBeNull();
  });

  it("mostra SaaS e Portfólio apenas ao administrador da plataforma", () => {
    layoutAuthState.isPlatformAdmin = true;
    const { container } = setup("/os/saas");
    const nav = within(container.querySelector("aside")).getByRole("navigation");
    expect(within(nav).getByRole("button", { name: "Mais" }).getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(within(nav).getByRole("button", { name: "Mais" }));
    expect(within(nav).getByRole("link", { name: "SaaS" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link", { name: "Portfólio" }).getAttribute("href")).toBe("/os/trabalhos");
  });

  it("não oferece módulos não autorizados", () => {
    layoutAuthState.allowedModules = ["hoje", "tarefas"];
    const { container } = setup("/os/tarefas");
    const nav = within(container.querySelector("aside")).getByRole("navigation");
    expect(within(nav).getByRole("link", { name: "Tarefas" })).toBeTruthy();
    expect(within(nav).queryByRole("link", { name: "Entregáveis" })).toBeNull();
    expect(within(nav).queryByRole("button", { name: "Financeiro" })).toBeNull();
    expect(within(nav).queryByRole("button", { name: "Mais" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "Nex" })).toBeNull();
  });

  it("mantém recuperação de assinatura sem atalhos operacionais", () => {
    layoutAuthState.billingRecoveryOnly = true;
    const { container } = setup("/os/config/assinatura");
    const nav = within(container.querySelector("aside")).getByRole("navigation");
    expect(within(nav).getByRole("link", { name: "Minha assinatura" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getAllByRole("link")).toHaveLength(1);
    expect(within(nav).queryByRole("button", { name: "Financeiro" })).toBeNull();
  });

  it("abre Financeiro apenas manualmente e conserva acesso mobile", () => {
    const { container } = setup("/os/financeiro/simulador");
    const nav = within(container.querySelector("aside")).getByRole("navigation");
    expect(within(nav).getByRole("button", { name: "Financeiro" }).getAttribute("aria-expanded")).toBe("false");
    expect(within(nav).getByRole("button", { name: "Operação" }).getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(within(nav).getByRole("button", { name: "Financeiro" }));
    expect(within(nav).getByRole("link", { name: "Simulador" }).getAttribute("aria-current")).toBe("page");
    fireEvent.click(screen.getByRole("button", { name: "Abrir menu" }));
    const mobile = within(container.querySelectorAll("aside")[1]).getByRole("navigation");
    expect(mobile.className).toContain("overflow-y-auto");
    fireEvent.click(within(mobile).getByRole("button", { name: "Operação" }));
    fireEvent.click(within(mobile).getByRole("link", { name: "Entregáveis" }));
    expect(screen.getByTestId("pathname").textContent).toBe("/os/pecas");
  });

  it.each(["/os", "/os/hoje", "/os/clientes", "/os/mensuracao", "/os/financeiro/caixa"])("inicia somente Operação expandida na rota %s", (path) => {
    const { container } = setup(path);
    const nav = within(container.querySelector("aside")).getByRole("navigation");
    expect(within(nav).getByRole("button", { name: "Operação" }).getAttribute("aria-expanded")).toBe("true");
    for (const name of ["Comercial", "Financeiro", "Mais"]) expect(within(nav).getByRole("button", { name }).getAttribute("aria-expanded")).toBe("false");
    const links = within(nav).getAllByRole("link").map((link) => link.textContent.trim());
    expect(links.slice(0, 3)).toEqual(["Hoje", "Visão Geral", "Nex"]);
  });

  it("mantém Mais aberto após clique manual, e volta a Operação ao escolher Hoje", () => {
    const { container } = setup("/os");
    const nav = within(container.querySelector("aside")).getByRole("navigation");
    fireEvent.click(within(nav).getByRole("button", { name: "Mais" }));
    fireEvent.click(within(nav).getByRole("link", { name: "Mensuração" }));
    expect(screen.getByTestId("pathname").textContent).toBe("/os/mensuracao");
    expect(within(nav).getByRole("button", { name: "Mais" }).getAttribute("aria-expanded")).toBe("true");
    expect(within(nav).getByRole("button", { name: "Operação" }).getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(within(nav).getByRole("link", { name: "Hoje" }));
    expect(within(nav).getByRole("button", { name: "Mais" }).getAttribute("aria-expanded")).toBe("false");
    expect(within(nav).getByRole("button", { name: "Operação" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("desktop recolhido conserva acesso às categorias", () => {
    const { container } = setup();
    const sidebar = container.querySelector("aside");
    fireEvent.click(within(sidebar).getByRole("button", { name: "Recolher menu lateral" }));
    expect(sidebar.className).toContain("w-16");
    fireEvent.click(within(sidebar).getByRole("button", { name: "Operação" }));
    expect(sidebar.className).toContain("w-56");
    expect(within(sidebar).getByRole("link", { name: "Roteiros IA" })).toBeTruthy();
  });
});
