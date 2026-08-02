import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "./App";

const authState = vi.hoisted(() => ({ allowedModules: new Set() }));

vi.mock("@/lib/AuthContext", () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => ({
    isLoadingAuth: false,
    authChecked: true,
    authError: null,
    isAuthenticated: true,
    accessProfile: { status: "ativo" },
    canAccessModule: (module) => authState.allowedModules.has(module),
  }),
}));
vi.mock("@/components/ThemeProvider", () => ({ default: ({ children }) => children }));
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
vi.mock("./pages/os/OSDashboard", () => ({ default: () => <div>VISAO_GERAL</div> }));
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
vi.mock("./pages/os/OSRegistroIA", () => ({ default: () => <div>REGISTRO_IA</div> }));
vi.mock("./pages/os/OSDocs", () => ({ default: () => <div>DOCUMENTACAO</div> }));
vi.mock("./pages/os/OSConfig", () => ({ default: ({ initialSection }) => <div>CONFIG_{initialSection || "GERAL"}</div> }));

afterEach(() => {
  cleanup();
  authState.allowedModules = new Set();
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

describe("protecoes de URL direta por papel", () => {
  it("PRODUCAO recebe Acesso negado em financeiro, configuracoes e todos os demais modulos fora do papel", async () => {
    const modules = ["hoje", "visao_geral", "ciclos", "tarefas", "pecas", "roteiros_ia", "central_ia_producao"];
    for (const path of [
      "/os/financeiro", "/os/config", "/os/config/usuarios", "/os/clientes", "/os/contratos",
      "/os/catalogo", "/os/trabalhos", "/os/propostas", "/os/registro-ia", "/os/docs",
    ]) await expectDenied(path, modules);
  });

  it("COMERCIAL recebe Acesso negado nas URLs diretas de producao, financeiro e configuracoes", async () => {
    const modules = ["clientes", "propostas_ia", "central_ia_comercial"];
    for (const path of [
      "/os/hoje", "/os/ciclos", "/os/tarefas", "/os/pecas", "/os/roteiros", "/os/financeiro",
      "/os/contratos", "/os/config", "/os/config/usuarios",
    ]) await expectDenied(path, modules);
  });

  it("LEITURA com módulo contratos consegue abrir o histórico pela URL direta", async () => {
    renderDirectUrl("/os/contratos", ["contratos"]);
    expect(await screen.findByText("CONTRATOS")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /acesso negado/i })).toBeNull();
  });

  it("somente ADMIN consegue abrir diretamente Usuarios e Acessos", async () => {
    renderDirectUrl("/os/config/usuarios", ["usuarios"]);
    expect(await screen.findByText("CONFIG_usuarios")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /acesso negado/i })).toBeNull();
  });
});
