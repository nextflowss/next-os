import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  getSubscription: vi.fn(),
  createPortalSession: vi.fn(),
}));

vi.mock("@/services/billing/billing.service", () => ({
  billingService: {
    getSubscription: mocks.getSubscription,
    createPortalSession: mocks.createPortalSession,
  },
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
