import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "./App";

const authState = vi.hoisted(() => ({
  allowedModules: new Set(),
  accessResolutionStatus: "allowed",
  accessProfile: { status: "ativo" },
  accessReason: "",
  user: { email: "operador@exemplo.test" },
  refreshAccess: vi.fn(),
  logout: vi.fn(),
  isAdmin: false,
  isPlatformAdmin: false,
  onboardingStatus: "",
  billingRecoveryOnly: false,
}));

vi.mock("@/lib/AuthContext", () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => ({
    isLoadingAuth: false,
    authChecked: true,
    authError: null,
    isAuthenticated: true,
    accessProfile: authState.accessProfile,
    accessReason: authState.accessReason,
    user: authState.user,
    accessResolutionStatus: authState.accessResolutionStatus,
    refreshAccess: authState.refreshAccess,
    logout: authState.logout,
    isAdmin: authState.isAdmin,
    isPlatformAdmin: authState.isPlatformAdmin,
    onboardingStatus: authState.onboardingStatus,
    billingRecoveryOnly: authState.billingRecoveryOnly,
    canAccessModule: (module) => authState.allowedModules.has(module),
  }),
}));
vi.mock("@/components/ThemeProvider", () => ({
  SiteThemeProvider: ({ children }) => children,
  OSLoginThemeProvider: ({ children }) => children,
  OSUserThemeProvider: ({ children }) => children,
}));
vi.mock("@tanstack/react-query", () => ({ QueryClientProvider: ({ children }) => children }));
vi.mock("@/lib/query-client", () => ({ queryClientInstance: {} }));
vi.mock("sonner", () => ({ Toaster: () => null }));
vi.mock("./components/SiteLayout", async () => {
  const { Outlet } = await import("react-router-dom");
  return { default: () => <Outlet /> };
});
vi.mock("./components/os/OSLayout", async () => {
  const { Outlet } = await import("react-router-dom");
  return { default: () => <Outlet /> };
});

vi.mock("./lib/PageNotFound", () => ({ default: () => <div>PAGINA_NAO_ENCONTRADA</div> }));
vi.mock("./pages/Home", () => ({ default: () => null }));
vi.mock("./pages/Sobre", () => ({ default: () => null }));
vi.mock("./pages/Clientes", () => ({ default: () => null }));
vi.mock("./pages/Trabalhos", () => ({ default: () => null }));
vi.mock("./pages/Produtos", () => ({ default: () => null }));
vi.mock("./pages/Contato", () => ({ default: () => null }));
vi.mock("./pages/Quiz", () => ({ default: () => null }));
vi.mock("./pages/EntrarOS", () => ({ default: () => null }));
vi.mock("./pages/CycleClientView", () => ({ default: () => <div>PORTAL_CLIENTE_PUBLICO</div> }));
vi.mock("./pages/OAuthConsent", () => ({ default: () => <div>OAUTH_CONSENT</div> }));
vi.mock("./pages/os/OSDashboard", () => ({ default: () => <div>VISAO_GERAL</div> }));
vi.mock("./pages/os/OSSaaSDashboard", () => ({ default: () => <div>SAAS_DASHBOARD</div> }));
vi.mock("./pages/os/OSClientes", () => ({ default: () => <div>CLIENTES</div> }));
vi.mock("./pages/os/OSCatalogo", () => ({ default: () => <div>CATALOGO</div> }));
vi.mock("./pages/os/OSCiclos", () => ({ default: () => <div>CICLOS</div> }));
vi.mock("./pages/os/OSTarefas", () => ({ default: () => <div>TAREFAS</div> }));
vi.mock("./pages/os/OSFinanceiro", () => ({ default: () => <div>FINANCEIRO</div> }));
vi.mock("./pages/os/OSContratos", () => ({ default: () => <div>CONTRATOS</div> }));
vi.mock("./pages/os/OSPecas", () => ({ default: () => <div>PECAS</div> }));
vi.mock("./pages/os/OSHoje", () => ({ default: () => <div>HOJE</div> }));
vi.mock("./pages/os/OSRoteiros", () => ({ default: () => <div>ROTEIROS</div> }));
vi.mock("./pages/os/OSTrabalhos", () => ({ default: () => <div>TRABALHOS</div> }));
vi.mock("./pages/os/OSCentralIA", () => ({ default: () => <div>CENTRAL_IA</div> }));
vi.mock("./pages/os/OSPropostas", () => ({ default: () => <div>PROPOSTAS</div> }));
vi.mock("./pages/os/OSProjetos", () => ({ default: () => <div>PROJETOS</div> }));
vi.mock("./pages/os/OSDocs", () => ({ default: () => <div>DOCUMENTACAO</div> }));
vi.mock("./pages/os/OSConfig", () => ({ default: ({ initialSection }) => <div>CONFIG_{initialSection || "GERAL"}</div> }));
vi.mock("./pages/os/OSOnboarding", () => ({ default: () => <div>ONBOARDING_SAAS</div> }));

afterEach(() => {
  cleanup();
  authState.allowedModules = new Set();
  authState.accessResolutionStatus = "allowed";
  authState.accessProfile = { status: "ativo" };
  authState.accessReason = "";
  authState.isAdmin = false;
  authState.isPlatformAdmin = false;
  authState.onboardingStatus = "";
  authState.billingRecoveryOnly = false;
  authState.refreshAccess.mockClear();
  authState.logout.mockClear();
});

function renderDirectUrl(path, modules) {
  authState.allowedModules = new Set(modules);
  window.history.pushState({}, "", path);
  return render(<App />);
}

async function expectDenied(path, modules) {
  renderDirectUrl(path, modules);
  expect(await screen.findByRole("heading", { name: /acesso negado/i })).toBeTruthy();
  cleanup();
}

describe("rota pública de OAuth", () => {
  it("abre o link permanente do Portal mesmo sem perfil administrativo", async () => {
    authState.accessResolutionStatus = "denied";
    authState.accessProfile = null;
    const link = "/acompanhar/" + "a".repeat(64);
    renderDirectUrl(link, []);
    expect(await screen.findByText("PORTAL_CLIENTE_PUBLICO")).toBeTruthy();
    expect(window.location.pathname).toBe(link);
    expect(screen.queryByRole("heading", { name: /acesso negado/i })).toBeNull();
  });

  it("mantém o consentimento fora da proteção de módulos", async () => {
    authState.accessResolutionStatus = "denied";
    authState.accessProfile = null;
    renderDirectUrl("/oauth/consent?ctx=test-handle", []);
    expect(await screen.findByText("OAUTH_CONSENT")).toBeTruthy();
  });
});

describe("protecoes de URL direta por papel", () => {
  it("PRODUCAO recebe Acesso negado em financeiro, configuracoes e todos os demais modulos fora do papel", async () => {
    const modules = ["hoje", "visao_geral", "projetos", "ciclos", "tarefas", "pecas", "roteiros_ia", "central_ia_producao"];
    for (const path of [
      "/os/financeiro", "/os/config", "/os/config/usuarios", "/os/clientes", "/os/contratos",
      "/os/catalogo", "/os/trabalhos", "/os/propostas", "/os/docs",
    ]) await expectDenied(path, modules);
    renderDirectUrl("/os/projetos", modules);
    expect(await screen.findByText("PROJETOS")).toBeTruthy();
    cleanup();
  });

  it("COMERCIAL acessa clientes, propostas, contratos e catalogo, mas nao producao, financeiro ou configuracoes", async () => {
    const modules = ["clientes", "propostas_ia", "contratos", "catalogo", "central_ia_comercial"];
    for (const path of [
      "/os/hoje", "/os/ciclos", "/os/tarefas", "/os/pecas", "/os/roteiros", "/os/financeiro",
      "/os/config", "/os/config/usuarios",
    ]) await expectDenied(path, modules);
    renderDirectUrl("/os/contratos", modules);
    expect(await screen.findByText("CONTRATOS")).toBeTruthy();
    cleanup();
    renderDirectUrl("/os/catalogo", modules);
    expect(await screen.findByText("CATALOGO")).toBeTruthy();
    cleanup();
  });

  it("FINANCEIRO abre somente o módulo financeiro no recorte principal", async () => {
    renderDirectUrl("/os/financeiro", ["financeiro"]);
    expect(await screen.findByText("FINANCEIRO")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /acesso negado/i })).toBeNull();
    cleanup();
    for (const path of ["/os/clientes", "/os/propostas", "/os/contratos", "/os/projetos", "/os/ciclos", "/os/tarefas", "/os/pecas"]) {
      await expectDenied(path, ["financeiro"]);
    }
  });

  it("somente ADMIN consegue abrir diretamente Usuarios e Acessos", async () => {
    renderDirectUrl("/os/config/usuarios", ["usuarios"]);
    expect(await screen.findByText("CONFIG_usuarios")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /acesso negado/i })).toBeNull();
  });

  it("dashboard SaaS e exclusivo do Super Admin da plataforma", async () => {
    authState.isAdmin = true;
    authState.isPlatformAdmin = false;
    renderDirectUrl("/os/saas", ["visao_geral", "configuracoes"]);
    expect(await screen.findByRole("heading", { name: /acesso negado/i })).toBeTruthy();
    expect(screen.queryByText("SAAS_DASHBOARD")).toBeNull();
    cleanup();

    authState.isAdmin = true;
    authState.isPlatformAdmin = true;
    renderDirectUrl("/os/saas", ["visao_geral", "configuracoes"]);
    expect(await screen.findByText("SAAS_DASHBOARD")).toBeTruthy();
    expect(window.location.pathname).toBe("/os/saas");
  });
});

describe("estados de resolução de acesso", () => {
  it("perfil permitido entra em /os", async () => {
    renderDirectUrl("/os", ["visao_geral"]);
    expect(await screen.findByText("VISAO_GERAL")).toBeTruthy();
  });

  it("admin com onboarding pendente entra direto na configuração inicial", async () => {
    authState.isAdmin = true;
    authState.onboardingStatus = "pendente";
    renderDirectUrl("/os", ["visao_geral", "configuracoes"]);
    expect(await screen.findByText("ONBOARDING_SAAS")).toBeTruthy();
    expect(window.location.pathname).toBe("/os/onboarding");
  });

  it("modo de recuperacao por inadimplencia permite somente Minha assinatura", async () => {
    authState.isAdmin = true;
    authState.billingRecoveryOnly = true;
    renderDirectUrl("/os/clientes", ["configuracoes"]);
    expect(await screen.findByText("CONFIG_assinatura")).toBeTruthy();
    expect(window.location.pathname).toBe("/os/config/assinatura");
    expect(screen.queryByText("CLIENTES")).toBeNull();
    cleanup();

    authState.billingRecoveryOnly = true;
    renderDirectUrl("/os", ["configuracoes"]);
    expect(await screen.findByText("CONFIG_assinatura")).toBeTruthy();
    expect(window.location.pathname).toBe("/os/config/assinatura");
  });

  it("backend indisponível não redireciona para login e oferece retry e logout", async () => {
    authState.accessResolutionStatus = "backend_error";
    authState.accessProfile = null;
    renderDirectUrl("/os", []);

    expect(await screen.findByRole("heading", { name: /não foi possível validar seu acesso/i })).toBeTruthy();
    expect(window.location.pathname).toBe("/os");
    fireEvent.click(screen.getByRole("button", { name: /tentar novamente/i }));
    fireEvent.click(screen.getByRole("button", { name: /sair/i }));
    expect(authState.refreshAccess).toHaveBeenCalledTimes(1);
    expect(authState.logout).toHaveBeenCalledWith(true);
  });

  it("perfil realmente ausente mostra e-mail conectado e permite nova validação", async () => {
    authState.accessResolutionStatus = "denied";
    authState.accessProfile = null;
    authState.accessReason = "profile_missing";
    renderDirectUrl("/os/pecas", ["pecas"]);

    expect(await screen.findByRole("heading", { name: /acesso ao next os não está liberado/i })).toBeTruthy();
    expect(screen.getByText("operador@exemplo.test")).toBeTruthy();
    expect(screen.queryByText("PECAS")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /verificar novamente/i }));
    expect(authState.refreshAccess).toHaveBeenCalledTimes(1);
  });

  it("perfil suspenso permanece em /os sem liberar módulos", async () => {
    authState.accessResolutionStatus = "denied";
    authState.accessProfile = { status: "suspenso" };
    renderDirectUrl("/os", ["visao_geral"]);

    expect(await screen.findByRole("heading", { name: /acesso ao next os não está liberado/i })).toBeTruthy();
    expect(window.location.pathname).toBe("/os");
    expect(screen.queryByText("VISAO_GERAL")).toBeNull();
  });
});
