import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  getStatus: vi.fn(),
  complete: vi.fn(),
  skip: vi.fn(),
  refreshAccess: vi.fn(),
}));

vi.mock("@/services/onboarding/onboarding.service", () => ({
  onboardingService: {
    getStatus: mocks.getStatus,
    complete: mocks.complete,
    skip: mocks.skip,
  },
}));

vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({
    isAdmin: true,
    empresaNome: "Empresa Teste",
    refreshAccess: mocks.refreshAccess,
  }),
}));

import OSOnboarding from "./OSOnboarding";

function state(overrides = {}) {
  return {
    status: "pendente",
    tracked: true,
    company: { id: "empresa-1", name: "Empresa Teste", plan: "business" },
    steps: [
      { id: "empresa", title: "Dados da empresa", description: "Dados", href: "/os/config", required: true, completed: true },
      { id: "catalogo", title: "Catálogo de serviços", description: "Catálogo", href: "/os/catalogo", required: true, completed: true },
      { id: "equipe", title: "Equipe e acessos", description: "Equipe", href: "/os/config/usuarios", required: false, completed: false },
      { id: "google", title: "Google Drive e Agenda", description: "Google", href: "/os/config", required: false, completed: false },
      { id: "whatsapp", title: "WhatsApp", description: "WhatsApp", href: "/os/config", required: false, completed: false },
      { id: "meta", title: "Facebook e Instagram", description: "Meta", href: "/os/config", required: false, completed: false },
      { id: "cliente", title: "Primeiro cliente", description: "Cliente", href: "/os/clientes", required: true, completed: false },
    ],
    summary: { total: 7, completed: 2, requiredTotal: 3, requiredCompleted: 2, canComplete: false, percent: 29 },
    ...overrides,
  };
}

function renderPage() {
  return render(<MemoryRouter><OSOnboarding /></MemoryRouter>);
}

describe("OSOnboarding", () => {
  beforeEach(() => {
    mocks.getStatus.mockReset();
    mocks.complete.mockReset();
    mocks.skip.mockReset();
    mocks.refreshAccess.mockReset();
  });

  it("mostra progresso real e bloqueia conclusão quando falta etapa essencial", async () => {
    mocks.getStatus.mockResolvedValue(state());
    renderPage();

    expect(await screen.findByText("29%")).toBeTruthy();
    expect(screen.getByText(/falta:/i).textContent).toContain("Primeiro cliente");
    expect(screen.getByRole("button", { name: /concluir onboarding/i }).hasAttribute("disabled")).toBe(true);
    expect(screen.getAllByText("Recomendado").length).toBe(4);
  });

  it("etapas recomendadas nao bloqueiam a conclusao", async () => {
    const ready = state({
      steps: state().steps.map((step) => step.id === "cliente" ? { ...step, completed: true } : step),
      summary: { total: 7, completed: 3, requiredTotal: 3, requiredCompleted: 3, canComplete: true, percent: 43 },
    });
    mocks.getStatus.mockResolvedValue(ready);
    mocks.complete.mockResolvedValue({ ...ready, status: "concluido" });

    renderPage();
    const button = await screen.findByRole("button", { name: /concluir onboarding/i });
    expect(button.hasAttribute("disabled")).toBe(false);
    fireEvent.click(button);

    await waitFor(() => expect(mocks.complete).toHaveBeenCalledTimes(1));
    expect(mocks.refreshAccess).toHaveBeenCalledTimes(1);
  });
});
