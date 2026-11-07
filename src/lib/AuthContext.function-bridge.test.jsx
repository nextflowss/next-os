import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "@/lib/AuthContext";

const mocks = vi.hoisted(() => ({
  me: vi.fn(),
  invoke: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: {
      me: (...args) => mocks.me(...args),
      logout: vi.fn(),
      redirectToLogin: vi.fn(),
    },
    functions: {
      invoke: (...args) => mocks.invoke(...args),
      fetch: (...args) => mocks.fetch(...args),
    },
  },
}));
vi.mock("@/lib/app-params", () => ({ appParams: { token: "session-token" } }));

function Harness() {
  const auth = useAuth();
  return (
    <div>
      <span data-testid="status">{auth.accessResolutionStatus}</span>
      <span data-testid="authenticated">{String(auth.isAuthenticated)}</span>
      <span data-testid="module">{String(auth.canAccessModule("visao_geral"))}</span>
    </div>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("login pela ponte de compatibilidade", () => {
  it("mantém auth.me 200 e libera o perfil pelo host registrado", async () => {
    mocks.me.mockResolvedValue({ id: "user-1", email: "admin@next.test", role: "admin" });
    mocks.invoke.mockImplementation((_functionName, payload) => {
      if (payload?.operation === "list_my_workspaces") {
        return Promise.resolve({ data: { workspaces: [{ empresaId: "tenant-1", nome: "Next Teste" }] } });
      }
      if (payload?.operation === "resolve_current_access") {
        return Promise.reject(Object.assign(
          new Error("Function manageNextOSAccess not found in SDK. Make sure the function is deployed."),
          { response: { status: 404, data: { code: "FUNCTION_NOT_FOUND" } } },
        ));
      }
      return Promise.reject(new Error("Operação inesperada no teste."));
    });
    mocks.fetch.mockResolvedValueOnce(Response.json({
      allowed: true,
      reason: "active",
      accessProfile: {
        id: "access-1",
        empresa_id: "tenant-1",
        status: "ativo",
        papel: "admin",
        modulos_habilitados: ["visao_geral"],
        effectiveModules: ["visao_geral"],
        permissions: {},
      },
      nativeAdmin: true,
    }));

    render(<AuthProvider><Harness /></AuthProvider>);

    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("allowed"));
    expect(screen.getByTestId("authenticated").textContent).toBe("true");
    expect(screen.getByTestId("module").textContent).toBe("true");
    expect(mocks.invoke).toHaveBeenCalledWith("manageNextOSAccess", {
      operation: "resolve_current_access",
      empresaId: "tenant-1",
    });
    expect(mocks.fetch).toHaveBeenCalledWith(
      "createClientDriveFolder",
      expect.objectContaining({
        body: JSON.stringify({
          operation: "resolve_current_access",
          empresaId: "tenant-1",
          __nextos_function: "manageNextOSAccess",
        }),
      }),
    );
  });
});
