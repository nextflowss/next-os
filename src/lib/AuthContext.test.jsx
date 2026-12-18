import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "@/lib/AuthContext";

const mocks = vi.hoisted(() => ({
  me: vi.fn(),
  appParams: { token: "session-token", nativeSession: false },
  logout: vi.fn(),
  redirectToLogin: vi.fn(),
  resolveCurrentAccess: vi.fn(),
  listMyWorkspaces: vi.fn(async () => [{ empresaId: "empresa-teste", nome: "Empresa Teste" }]),
  nativeProfileCreate: vi.fn(),
}));

vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: {
      me: (...args) => mocks.me(...args),
      logout: (...args) => mocks.logout(...args),
      redirectToLogin: (...args) => mocks.redirectToLogin(...args),
    },
    entities: { UsuarioAcesso: { create: (...args) => mocks.nativeProfileCreate(...args) } },
  },
}));
vi.mock("@/lib/app-params", () => ({ appParams: mocks.appParams }));
vi.mock("@/services/access/access.service", () => ({
  accessService: { resolveCurrentAccess: (...args) => mocks.resolveCurrentAccess(...args), listMyWorkspaces: (...args) => mocks.listMyWorkspaces(...args) },
}));

const user = { id: "user-1", email: "admin@next.test", role: "admin" };
const activeProfile = {
  id: "access-1",
  status: "ativo",
  papel: "admin",
  isAdmin: true,
  effectiveModules: ["visao_geral"],
  permissions: { Cliente: ["read"] },
};

function resolved(profile = activeProfile, overrides = {}) {
  return {
    allowed: profile?.status === "ativo",
    reason: profile?.status === "ativo" ? "active" : profile?.status || "profile_missing",
    accessProfile: profile,
    nativeAdmin: true,
    ...overrides,
  };
}

function Harness() {
  const auth = useAuth();
  return (
    <div>
      <span data-testid="status">{auth.accessResolutionStatus}</span>
      <span data-testid="authenticated">{String(auth.isAuthenticated)}</span>
      <span data-testid="user">{auth.user?.email || ""}</span>
      <span data-testid="profile">{auth.accessProfile?.status || ""}</span>
      <span data-testid="module">{String(auth.canAccessModule("visao_geral"))}</span>
      <span data-testid="config-module">{String(auth.canAccessModule("configuracoes"))}</span>
      <span data-testid="billing-recovery">{String(auth.billingRecoveryOnly)}</span>
      <span data-testid="auth-error">{auth.authError?.type || ""}</span>
      <span data-testid="access-error">{auth.accessResolutionError?.type || ""}</span>
      <button type="button" onClick={() => void auth.refreshAccess()}>retry</button>
      <button type="button" onClick={() => auth.logout(true)}>logout</button>
    </div>
  );
}

function renderAuth() {
  return render(<AuthProvider><Harness /></AuthProvider>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mocks.appParams.nativeSession = false;
});

describe("resolução de acesso após autenticação Base44", () => {
  it("auth.me 200 e perfil ativo libera o Next OS", async () => {
    mocks.me.mockResolvedValue(user);
    mocks.resolveCurrentAccess.mockResolvedValue(resolved());
    renderAuth();

    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("allowed"));
    expect(screen.getByTestId("authenticated").textContent).toBe("true");
    expect(screen.getByTestId("module").textContent).toBe("true");
  });

  it("inadimplencia SaaS libera somente o contexto de recuperação no frontend", async () => {
    mocks.me.mockResolvedValue(user);
    mocks.resolveCurrentAccess.mockResolvedValue(resolved({
      ...activeProfile,
      effectiveModules: ["configuracoes"],
      empresa_billing_recovery_only: true,
    }, {
      allowed: false,
      reason: "billing_recovery",
    }));
    renderAuth();

    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("allowed"));
    expect(screen.getByTestId("authenticated").textContent).toBe("true");
    expect(screen.getByTestId("billing-recovery").textContent).toBe("true");
    expect(screen.getByTestId("module").textContent).toBe("false");
    expect(screen.getByTestId("config-module").textContent).toBe("true");
  });

  it.each(["suspenso", "revogado"])("perfil %s permanece autenticado e negado", async (status) => {
    mocks.me.mockResolvedValue(user);
    mocks.resolveCurrentAccess.mockResolvedValue(resolved({ ...activeProfile, status }, { allowed: false, reason: status }));
    renderAuth();

    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("denied"));
    expect(screen.getByTestId("authenticated").textContent).toBe("true");
    expect(screen.getByTestId("profile").textContent).toBe(status);
    expect(screen.getByTestId("module").textContent).toBe("false");
  });

  it.each([404, 500])("erro %s da Function preserva a sessão e bloqueia módulos", async (status) => {
    mocks.me.mockResolvedValue(user);
    mocks.resolveCurrentAccess.mockRejectedValue(Object.assign(new Error("backend detail"), { status }));
    renderAuth();

    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("backend_error"), { timeout: 4500 });
    expect(screen.getByTestId("authenticated").textContent).toBe("true");
    expect(screen.getByTestId("user").textContent).toBe(user.email);
    expect(screen.getByTestId("module").textContent).toBe("false");
    expect(screen.getByTestId("access-error").textContent).toBe("backend_unavailable");
  });

  it("403 de transporte não é tratado como revogação e permite revalidar com segurança", async () => {
    mocks.me.mockResolvedValue(user);
    const transient403 = Object.assign(new Error("temporary forbidden"), { status: 403 });
    mocks.resolveCurrentAccess.mockRejectedValue(transient403);
    renderAuth();

    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("backend_error"), { timeout: 4500 });
    expect(screen.getByTestId("authenticated").textContent).toBe("true");
    expect(screen.getByTestId("module").textContent).toBe("false");
    expect(screen.getByTestId("access-error").textContent).toBe("backend_unavailable");

    mocks.resolveCurrentAccess.mockResolvedValue(resolved());
    fireEvent.click(screen.getByRole("button", { name: "retry" }));
    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("allowed"));
    expect(screen.getByTestId("module").textContent).toBe("true");
  });

  it("revalida em retorno de conexão após 500 sem exigir novo login nem liberar antecipadamente", async () => {
    mocks.me.mockResolvedValue(user);
    mocks.resolveCurrentAccess.mockRejectedValue(Object.assign(new Error("backend unavailable"), { status: 503 }));
    renderAuth();
    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("backend_error"), { timeout: 4500 });
    expect(screen.getByTestId("module").textContent).toBe("false");
    expect(mocks.me).toHaveBeenCalledTimes(1);
    mocks.resolveCurrentAccess.mockResolvedValue(resolved());
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("allowed"));
    expect(screen.getByTestId("module").textContent).toBe("true");
    expect(mocks.me).toHaveBeenCalledTimes(1);
  });

  it("acesso explicitamente revogado não é revalidado automaticamente por evento online", async () => {
    mocks.me.mockResolvedValue(user);
    mocks.resolveCurrentAccess.mockResolvedValue(resolved({ ...activeProfile, status: "revogado" }, { allowed: false, reason: "revogado" }));
    renderAuth();
    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("denied"));
    window.dispatchEvent(new Event("online"));
    expect(mocks.resolveCurrentAccess).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("module").textContent).toBe("false");
  });

  it("nega de verdade quando a Function confirma allowed=false para um perfil ausente", async () => {
    mocks.me.mockResolvedValue(user);
    mocks.resolveCurrentAccess.mockResolvedValue({ allowed: false, reason: "profile_missing", accessProfile: null });
    renderAuth();

    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("denied"));
    expect(screen.getByTestId("module").textContent).toBe("false");
    expect(screen.getByTestId("authenticated").textContent).toBe("true");
  });

  it("auth.me 401 limpa a sessão e pede autenticação", async () => {
    mocks.me.mockRejectedValue(Object.assign(new Error("expired"), { status: 401 }));
    renderAuth();

    await waitFor(() => expect(screen.getByTestId("auth-error").textContent).toBe("auth_required"));
    expect(screen.getByTestId("authenticated").textContent).toBe("false");
    expect(screen.getByTestId("status").textContent).toBe("idle");
  });

  it("retry após backend_error libera o perfil quando o backend volta", async () => {
    mocks.me.mockResolvedValue(user);
    mocks.resolveCurrentAccess.mockRejectedValue(Object.assign(new Error("offline"), { status: 500 }));
    renderAuth();

    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("backend_error"), { timeout: 4500 });
    mocks.resolveCurrentAccess.mockResolvedValue(resolved());
    fireEvent.click(screen.getByRole("button", { name: "retry" }));
    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("allowed"));
    expect(mocks.me).toHaveBeenCalledTimes(1);
    expect(mocks.resolveCurrentAccess).toHaveBeenCalledTimes(4);
  });

  it("revalida um perfil ativo sem recolocar as rotas no estado de loading", async () => {
    let finishRefresh;
    const pendingRefresh = new Promise((resolve) => { finishRefresh = resolve; });
    mocks.me.mockResolvedValue(user);
    mocks.resolveCurrentAccess
      .mockResolvedValueOnce(resolved())
      .mockReturnValueOnce(pendingRefresh);
    renderAuth();

    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("allowed"));
    fireEvent.click(screen.getByRole("button", { name: "retry" }));

    expect(screen.getByTestId("status").textContent).toBe("allowed");
    await act(async () => finishRefresh(resolved()));
    await waitFor(() => expect(mocks.resolveCurrentAccess).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("status").textContent).toBe("allowed");
  });

  it("não restaura acesso com resposta de revalidação recebida depois do logout", async () => {
    let finish;
    mocks.me.mockResolvedValue(user);
    mocks.resolveCurrentAccess.mockResolvedValueOnce(resolved()).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    renderAuth();
    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("allowed"));
    fireEvent.click(screen.getByRole("button", { name: "retry" }));
    fireEvent.click(screen.getByRole("button", { name: "logout" }));
    await act(async () => finish(resolved()));
    expect(screen.getByTestId("authenticated").textContent).toBe("false");
    expect(screen.getByTestId("status").textContent).toBe("idle");
    expect(screen.getByTestId("module").textContent).toBe("false");
  });

  it("revalida perfil ativo ao retornar à aplicação e bloqueia acesso revogado", async () => {
    mocks.me.mockResolvedValue(user);
    mocks.resolveCurrentAccess.mockResolvedValueOnce(resolved()).mockResolvedValueOnce(resolved({ ...activeProfile, status: "revogado" }, { allowed: false, reason: "revogado" }));
    renderAuth();
    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("allowed"));
    fireEvent(window, new Event("pageshow"));
    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("denied"));
    expect(screen.getByTestId("module").textContent).toBe("false");
  });

  it("bloqueia módulos se a revalidação de um perfil ativo não puder ser confirmada", async () => {
    mocks.me.mockResolvedValue(user);
    mocks.resolveCurrentAccess.mockResolvedValueOnce(resolved()).mockRejectedValueOnce(Object.assign(new Error("offline"), { status: 503, retryHandled: true }));
    renderAuth();
    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("allowed"));
    fireEvent.click(screen.getByRole("button", { name: "retry" }));
    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("backend_error"));
    expect(screen.getByTestId("module").textContent).toBe("false");
  });

  it("logout em backend_error limpa a sessão corretamente", async () => {
    mocks.me.mockResolvedValue(user);
    mocks.resolveCurrentAccess.mockRejectedValue(Object.assign(new Error("offline"), { status: 500 }));
    renderAuth();

    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("backend_error"), { timeout: 4500 });
    fireEvent.click(screen.getByRole("button", { name: "logout" }));
    expect(screen.getByTestId("authenticated").textContent).toBe("false");
    expect(screen.getByTestId("user").textContent).toBe("");
    expect(mocks.logout).toHaveBeenCalledWith("/entrar");
  });

  it("admin nativo sem perfil delega o bootstrap somente ao backend", async () => {
    mocks.me.mockResolvedValue(user);
    mocks.resolveCurrentAccess.mockResolvedValue(resolved());
    renderAuth();

    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("allowed"));
    expect(mocks.resolveCurrentAccess).toHaveBeenCalledTimes(1);
    expect(mocks.nativeProfileCreate).not.toHaveBeenCalled();
  });
});

describe("saída da sessão nativa", () => {
  it("não volta a renderizar o painel nem o login SPA enquanto aguarda a revogação", async () => {
    mocks.appParams.nativeSession = true;
    mocks.me.mockResolvedValue(user);
    mocks.resolveCurrentAccess.mockResolvedValue(resolved());
    let finish;
    mocks.logout.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    renderAuth();
    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("allowed"));
    fireEvent.click(screen.getByRole("button", { name: "logout" }));
    expect(screen.queryByTestId("user")).toBeNull();
    await waitFor(() => expect(mocks.logout).toHaveBeenCalledTimes(1));
    await act(async () => finish());
    expect(screen.queryByTestId("user")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("mostra somente a opção de tentar de novo quando o servidor não confirma a saída", async () => {
    mocks.appParams.nativeSession = true;
    mocks.me.mockResolvedValue(user);
    mocks.resolveCurrentAccess.mockResolvedValue(resolved());
    mocks.logout.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(undefined);
    renderAuth();
    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("allowed"));
    fireEvent.click(screen.getByRole("button", { name: "logout" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Não foi possível confirmar a saída.");
    expect(screen.queryByTestId("user")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await waitFor(() => expect(mocks.logout).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
