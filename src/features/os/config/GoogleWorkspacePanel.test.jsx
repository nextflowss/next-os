import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GoogleWorkspacePanel } from "./GoogleWorkspacePanel";

const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  listOptions: vi.fn(),
  isAdmin: true,
  isPlatformAdmin: true,
}));

vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({ isAdmin: mocks.isAdmin, isPlatformAdmin: mocks.isPlatformAdmin }),
}));
vi.mock("@/services/google/google-workspace.service", () => ({
  googleWorkspaceService: {
    status: mocks.status,
    listOptions: mocks.listOptions,
    startConnection: vi.fn(),
    disconnect: vi.fn(),
    updateSettings: vi.fn(),
  },
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.isAdmin = true;
  mocks.isPlatformAdmin = true;
  mocks.listOptions.mockResolvedValue({ calendars: [] });
});
afterEach(() => cleanup());

describe("configuração Google multiempresa", () => {
  it("na plataforma exibe conta expirada, URL exata e configuração Google Cloud", async () => {
    mocks.status.mockResolvedValue({
      googleAppConfigured: true,
      oauthRedirectUri: "https://nextflowss.com/oauth/google/callback",
      oauthClientId: "public-test-client.apps.googleusercontent.com",
      connection: { status: "expired", email: "conta-next@example.test" },
    });
    render(<GoogleWorkspacePanel />);
    expect(await screen.findByText("Reconexão necessária")).toBeTruthy();
    expect(screen.getByText("conta-next@example.test")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reconectar Google" })).toBeTruthy();
    expect(screen.getByLabelText("URI de retorno Google OAuth").value)
      .toBe("https://nextflowss.com/oauth/google/callback");
    expect(screen.getByText(/Cliente OAuth Web:/)).toBeTruthy();
  });

  it("admin da empresa assinante vê sua própria conta, sem configurações técnicas da plataforma", async () => {
    mocks.isPlatformAdmin = false;
    mocks.status.mockResolvedValue({
      googleAppConfigured: true,
      oauthRedirectUri: "https://nextflowss.com/oauth/google/callback",
      connection: { status: "active", email: "cliente@example.test", driveEnabled: true },
    });
    render(<GoogleWorkspacePanel />);
    await waitFor(() => expect(screen.getAllByText("cliente@example.test").length).toBeGreaterThan(0));
    expect(screen.getByRole("button", { name: "Trocar conta Google" })).toBeTruthy();
    expect(screen.queryByText(/Cliente OAuth Web:/)).toBeNull();
    expect(screen.queryByLabelText("URI de retorno Google OAuth")).toBeNull();
  });

  it("equipe de produção não precisa nem pode reconectar a conta da empresa", async () => {
    mocks.isAdmin = false;
    mocks.isPlatformAdmin = false;
    mocks.status.mockResolvedValue({
      googleAppConfigured: true,
      connection: { status: "expired", email: "cliente@example.test" },
    });
    render(<GoogleWorkspacePanel />);
    await waitFor(() => expect(screen.getByText("Reconexão necessária")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Reconectar Google" })).toBeNull();
    expect(screen.getByText(/Somente o administrador da empresa/)).toBeTruthy();
  });
});
