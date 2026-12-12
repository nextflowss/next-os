import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  dashboard: vi.fn(),
  listRequests: vi.fn(),
  updateRequest: vi.fn(),
  isPlatformAdmin: true,
}));

vi.mock("@/services/tenants/tenant.service", () => ({
  tenantService: {
    dashboard: mocks.dashboard,
    listRequests: mocks.listRequests,
    updateRequest: mocks.updateRequest,
  },
}));

vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({ isPlatformAdmin: mocks.isPlatformAdmin }),
}));

import OSSaaSDashboard from "./OSSaaSDashboard";

function fixture() {
  return {
    generatedAt: "2026-10-30T14:30:00.000Z",
    month: "2026-10",
    scopePartial: false,
    financial: {
      mrrActiveCents: 89700,
      arrProjectedCents: 1076400,
      mrrAtRiskCents: 12700,
      contractedMrrCents: 102400,
      setupProvisionedCents: 129000,
      lostMrrThisMonthCents: 29700,
      recoveredMrrCents: 29700,
    },
    subscriptions: {
      total: 4,
      active: 2,
      delinquent: 1,
      newThisMonth: 1,
      canceledThisMonth: 1,
      recoveredThisMonth: 1,
      churnRatePercent: 25,
      byStatus: [
        { status: "ativa", count: 2 },
        { status: "inadimplente", count: 1 },
        { status: "cancelada", count: 1 },
        { status: "checkout_criado", count: 0 },
        { status: "incompleta", count: 0 },
        { status: "erro", count: 0 },
      ],
    },
    workspaces: {
      total: 3,
      active: 2,
      suspended: 1,
      canceled: 0,
      suspendedBilling: 1,
      suspendedAdministrative: 0,
    },
    onboarding: { pending: 1, completed: 1, skipped: 1, legacy: 0 },
    planDistribution: [
      { plan: "start", active: 0, delinquent: 1, total: 1, mrrActiveCents: 0, mrrAtRiskCents: 12700 },
      { plan: "business", active: 1, delinquent: 0, total: 1, mrrActiveCents: 29700, mrrAtRiskCents: 0 },
      { plan: "pro", active: 1, delinquent: 0, total: 1, mrrActiveCents: 60000, mrrAtRiskCents: 0 },
    ],
    dunning: { d0: 0, d3: 1, d5: 0, d7: 0 },
    activity: [
      { month: "2026-05", newSubscriptions: 0, canceledSubscriptions: 0, recoveredSubscriptions: 0, setupProvisionedCents: 0 },
      { month: "2026-06", newSubscriptions: 0, canceledSubscriptions: 0, recoveredSubscriptions: 0, setupProvisionedCents: 0 },
      { month: "2026-07", newSubscriptions: 0, canceledSubscriptions: 0, recoveredSubscriptions: 0, setupProvisionedCents: 0 },
      { month: "2026-08", newSubscriptions: 1, canceledSubscriptions: 0, recoveredSubscriptions: 0, setupProvisionedCents: 0 },
      { month: "2026-09", newSubscriptions: 1, canceledSubscriptions: 0, recoveredSubscriptions: 0, setupProvisionedCents: 69000 },
      { month: "2026-10", newSubscriptions: 1, canceledSubscriptions: 1, recoveredSubscriptions: 1, setupProvisionedCents: 129000 },
    ],
    attention: [{
      key: "empresa-2",
      companyId: "empresa-2",
      companyName: "Loja Beta",
      plan: "start",
      companyStatus: "suspensa",
      subscriptionStatus: "inadimplente",
      onboardingStatus: "pendente",
      recoveryStage: "d3",
      delinquentSince: "2026-10-25T12:00:00.000Z",
      monthlyCents: 12700,
      reasons: ["Workspace suspenso por inadimplência", "Pagamento pendente", "Onboarding pendente"],
      priority: 100,
    }],
  };
}

function renderPage() {
  return render(<MemoryRouter><OSSaaSDashboard /></MemoryRouter>);
}

describe("OSSaaSDashboard", () => {
  beforeEach(() => {
    mocks.dashboard.mockReset();
    mocks.listRequests.mockReset();
    mocks.updateRequest.mockReset();
    mocks.listRequests.mockResolvedValue({ requests: [] });
    mocks.updateRequest.mockResolvedValue({ request: { id: "req-1", status: "resolvido" } });
    mocks.isPlatformAdmin = true;
  });

  it("mostra indicadores SaaS e empresas que exigem atenção", async () => {
    mocks.dashboard.mockResolvedValue({ dashboard: fixture() });
    renderPage();

    expect(await screen.findByRole("heading", { name: "Dashboard SaaS" })).toBeTruthy();
    expect(screen.getByText((content) => content.includes("897") && content.includes("R$"))).toBeTruthy();
    expect(screen.getAllByText((content) => content.includes("127") && content.includes("R$")).length).toBeGreaterThan(0);
    expect(screen.getByText("25%")).toBeTruthy();
    expect(screen.getByText("Loja Beta")).toBeTruthy();
    expect(screen.getByText("Workspace suspenso por inadimplência")).toBeTruthy();
    expect(screen.getAllByText("D3").length).toBeGreaterThan(0);
    expect(mocks.dashboard).toHaveBeenCalledTimes(1);
  });

  it("mostra protocolos SaaS do cliente na fila do Super Admin", async () => {
    mocks.dashboard.mockResolvedValue({ dashboard: fixture() });
    mocks.listRequests.mockResolvedValue({ requests: [{
      id: "req-1",
      empresaNome: "Agência Cliente",
      protocolo: "NX-20261031-ABC12345",
      tipo: "suporte",
      assunto: "Integração",
      mensagem: "Preciso de ajuda.",
      status: "aberto",
      solicitanteNome: "Admin Cliente",
      criadoEm: "2026-10-31T18:00:00.000Z",
    }] });
    renderPage();

    expect(await screen.findByText("NX-20261031-ABC12345")).toBeTruthy();
    expect(screen.getByText("Agência Cliente")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Resolver" }));
    await waitFor(() => expect(mocks.updateRequest).toHaveBeenCalledWith("req-1", "resolvido", ""));
  });

  it("troca a competência sem perder a proteção de Super Admin", async () => {
    mocks.dashboard.mockResolvedValue({ dashboard: fixture() });
    renderPage();

    const input = await screen.findByLabelText("Competência do dashboard SaaS");
    fireEvent.change(input, { target: { value: "2026-09" } });

    await waitFor(() => expect(mocks.dashboard).toHaveBeenCalledWith("2026-09"));
  });

  it("não exibe números parciais como indicadores confirmados", async () => {
    mocks.dashboard.mockResolvedValue({dashboard:{...fixture(),scopePartial:true}});
    renderPage();
    expect(await screen.findByText("A consulta está incompleta. Os indicadores não estão confirmados.")).toBeTruthy();
    expect(screen.queryByText("MRR ativo")).toBeNull();
  });
  it("não consulta métricas fora do workspace principal", () => {
    mocks.isPlatformAdmin = false;
    renderPage();

    expect(screen.getByText("Esta área é exclusiva do Super Admin da plataforma.")).toBeTruthy();
    expect(mocks.dashboard).not.toHaveBeenCalled();
  });
});
