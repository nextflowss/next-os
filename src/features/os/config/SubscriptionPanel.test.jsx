import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  getSubscription: vi.fn(),
  createPortalSession: vi.fn(),
  refreshAccess: vi.fn(),
  authState: { billingRecoveryOnly: false },
}));

vi.mock("@/services/billing/billing.service", () => ({
  billingService: {
    getSubscription: mocks.getSubscription,
    createPortalSession: mocks.createPortalSession,
  },
}));
vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({
    billingRecoveryOnly: mocks.authState.billingRecoveryOnly,
    refreshAccess: mocks.refreshAccess,
  }),
}));

const { getSubscription, createPortalSession } = mocks;

import { SubscriptionPanel } from "./SubscriptionPanel";

function renderPanel() {
  return render(<MemoryRouter><SubscriptionPanel /></MemoryRouter>);
}

describe("SubscriptionPanel", () => {
  beforeEach(() => {
    getSubscription.mockReset();
    createPortalSession.mockReset();
    mocks.refreshAccess.mockReset();
    mocks.authState.billingRecoveryOnly = false;
  });

  it("mostra plano Stripe e libera gerenciamento quando cobranca esta vinculada", async () => {
    getSubscription.mockResolvedValue({
      empresaNome: "Empresa Teste",
      plano: "business",
      status: "ativa",
      valorMensalCentavos: 29700,
      currentPeriodEnd: "2026-11-30T00:00:00.000Z",
      cancelAtPeriodEnd: false,
      billingAvailable: true,
      billingSource: "stripe",
    });

    renderPanel();

    await waitFor(() => expect(screen.getByText("Business")).toBeTruthy());
    expect(screen.getByText((content) => content.includes("297,00") && content.includes("/ mês"))).toBeTruthy();
    expect(screen.getByRole("button", { name: "Gerenciar no Stripe" })).toBeTruthy();
    expect(screen.getByText("Ativa")).toBeTruthy();
  });

  it("inadimplencia mostra prazo e regularizacao sem bloquear o painel", async () => {
    getSubscription.mockResolvedValue({
      empresaNome: "Empresa Teste",
      plano: "business",
      status: "inadimplente",
      valorMensalCentavos: 29700,
      currentPeriodEnd: "2026-11-30T00:00:00.000Z",
      delinquentSince: new Date(Date.now() - 2 * 86400000).toISOString(),
      graceEndsAt: new Date(Date.now() + 5 * 86400000).toISOString(),
      recoveryStage: "d0",
      hostedInvoiceUrl: "https://invoice.stripe.com/i/test",
      billingAvailable: true,
      billingSource: "stripe",
    });

    renderPanel();

    expect(await screen.findByRole("heading", { name: "Pagamento pendente" })).toBeTruthy();
    expect(screen.getByText(/Restam 5 dia\(s\)/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Regularizar agora" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Verificar pagamento" })).toBeTruthy();
  });

  it("modo de recuperacao mostra somente cobranca e revalida quando pagamento volta a ativo", async () => {
    mocks.authState.billingRecoveryOnly = true;
    getSubscription.mockResolvedValue({
      empresaNome: "Empresa Teste",
      plano: "business",
      status: "ativa",
      billingRecoveryOnly: false,
      valorMensalCentavos: 29700,
      billingAvailable: true,
      billingSource: "stripe",
    });

    renderPanel();

    await waitFor(() => expect(mocks.refreshAccess).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Configurações")).toBeNull();
  });

  it("workspace manual nao inventa cobranca nem mostra botao Stripe", async () => {
    getSubscription.mockResolvedValue({
      empresaNome: "Empresa Manual",
      plano: "start",
      status: "nao_vinculada",
      valorMensalCentavos: 0,
      currentPeriodEnd: "",
      cancelAtPeriodEnd: false,
      billingAvailable: false,
      billingSource: "manual",
    });

    renderPanel();

    await waitFor(() => expect(screen.getByText("Start")).toBeTruthy());
    expect(screen.getByText("Valor não vinculado ao Stripe")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Gerenciar no Stripe" })).toBeNull();
  });
});
