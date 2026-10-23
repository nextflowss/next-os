import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({ state: {} }));
vi.mock("@/hooks/next-os/useNextOS", () => ({ useDashboardPageData: () => mocks.state }));

vi.mock("@/features/os/dashboard/ManagementCharts", () => ({
  DeadlineTrendChart: () => <div data-testid="deadline-chart" />,
  CycleHealthChart: () => <div data-testid="health-chart" />,
  PipelineChart: () => <div data-testid="pipeline-chart" />,
  TeamWorkloadChart: () => <div data-testid="workload-chart" />,
}));
import OSDashboard from "./OSDashboard";

const currentDate = new Date();
const today = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, "0")}-${String(currentDate.getDate()).padStart(2, "0")}`;

function baseState(overrides = {}) {
  return {
    clientes: [{ id: "client-1", nome: "Cliente Um" }],
    ciclos: [{ id: "cycle-1", nome_ciclo: "Ciclo atual", cliente_id: "client-1", status_do_ciclo: "em_andamento", prazo_do_mes: today, responsavel_id: "ana@next.com" }],
    tarefas: [
      { id: "task-1", titulo: "Produzir", status: "em_andamento", prazo: today, cliente_id: "client-1", ciclo_mensal_id: "cycle-1", responsavel: "ana@next.com" },
      { id: "task-2", titulo: "Bloqueada", status: "bloqueada", prazo: today, cliente_id: "client-1", ciclo_mensal_id: "cycle-1", responsavel: "" },
    ],
    pecas: [
      { id: "piece-1", nome_peca: "Vídeo", status_da_peca: "producao", prazo: today, cliente_id: "client-1", ciclo_mensal_id: "cycle-1", responsavel: "ana@next.com", updated_date: `${today}T10:00:00Z` },
      { id: "piece-2", nome_peca: "Aprovação", status_da_peca: "aguardando_aprovacao", prazo: today, cliente_id: "client-1", ciclo_mensal_id: "cycle-1", responsavel: "", updated_date: `${today}T10:00:00Z` },
    ],
    scope: { limit: 500, potentiallyTruncated: false, truncated: [] },
    isLoading: false,
    isFetching: false,
    error: null,
    partialError: false,
    partialLoading: false,
    refetchAll: vi.fn(async () => []),
    ...overrides,
  };
}

beforeEach(() => { mocks.state = baseState(); });
afterEach(cleanup);

function renderPage() {
  return render(<MemoryRouter><OSDashboard /></MemoryRouter>);
}

describe("OSDashboard", () => {
  it("mostra resumo executivo, saúde, capacidade, entregas e pontos de atenção", () => {
    const { container } = renderPage();
    for (const label of ["Ciclos", "Atrasos", "Produção", "Aprovações"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.getByText("Saúde da operação")).toBeTruthy();
    expect(screen.getByTestId("deadline-chart")).toBeTruthy();
    expect(screen.getByTestId("health-chart")).toBeTruthy();
    expect(screen.getByTestId("pipeline-chart")).toBeTruthy();
    expect(screen.getByTestId("workload-chart")).toBeTruthy();
    const details = screen.getByText("Detalhes").closest("details");
    expect(details.open).toBe(false);
    fireEvent.click(screen.getByText("Detalhes"));
    expect(details.open).toBe(true);
    expect(screen.getByText("Capacidade da equipe")).toBeTruthy();
    expect(screen.getByText("Fluxo dos entregáveis")).toBeTruthy();
    expect(screen.getByText("Entregas da semana")).toBeTruthy();
    expect(screen.getByText("Pontos de atenção")).toBeTruthy();
    expect(screen.getAllByText("Sem responsável").length).toBeGreaterThan(0);
    expect(screen.queryByText(/Financeiro/i)).toBeNull();
    expect(screen.queryByText(/R\$/)).toBeNull();
    expect(container.querySelector(".os-dashboard-kpis.grid-cols-4")).toBeTruthy();
    expect(screen.getAllByText("Produção").length).toBeGreaterThan(0);
  });

  it("mantém status canônico separado da saúde derivada e expõe navegação existente", () => {
    renderPage();
    expect(screen.getByText(/Ciclo atual/)).toBeTruthy();
    expect(screen.getByText(/Ciclo atual.*Em andamento/)).toBeTruthy();
    expect(screen.getByText("Bloqueado")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Atrasos/ }).getAttribute("href")).toBe("/os/hoje");
    expect(screen.getAllByRole("link").some((link) => link.getAttribute("href") === "/os/ciclos")).toBe(true);
    expect(screen.getAllByRole("link").some((link) => link.getAttribute("href") === "/os/tarefas")).toBe(true);
    expect(screen.getAllByRole("link").some((link) => link.getAttribute("href") === `/os/pecas?mes=${today.slice(0, 7)}`)).toBe(true);
  });

  it("mostra quatro entregáveis vencidos sem somar novamente os dois ciclos-pai", () => {
    const lateDate = "2000-01-01";
    mocks.state = baseState({
      ciclos: [
        { id: "cycle-1", cliente_id: "client-1", status_do_ciclo: "em_andamento", mes_referencia: today.slice(0, 7), prazo_do_mes: lateDate },
        { id: "cycle-2", cliente_id: "client-1", status_do_ciclo: "em_andamento", mes_referencia: today.slice(0, 7), prazo_do_mes: lateDate },
      ],
      tarefas: [],
      pecas: Array.from({ length: 4 }, (_, index) => ({ id: `piece-${index}`, nome_peca: `Vídeo ${index}`, status_da_peca: "producao", prazo: lateDate, ciclo_mensal_id: index < 2 ? "cycle-1" : "cycle-2" })),
    });
    renderPage();
    expect(screen.getByRole("link", { name: /Atrasos: 4/ })).toBeTruthy();
  });

  it("sinaliza truncamento e não apresenta contagens como totais globais", () => {
    mocks.state = baseState({ scope: { limit: 500, potentiallyTruncated: true, truncated: ["tarefas"] } });
    renderPage();
    expect(screen.getByText(/Dados parciais/)).toBeTruthy();
    expect(screen.getAllByText(/^≥/).length).toBeGreaterThan(0);
  });

  it("cobre ausência de ciclos e erro de consulta", () => {
    mocks.state = baseState({ ciclos: [], tarefas: [], pecas: [] });
    const { rerender } = renderPage();
    expect(screen.getByText("Nenhum ciclo ativo no conjunto carregado.")).toBeTruthy();

    mocks.state = baseState({ error: new Error("offline"), ciclos: [], tarefas: [], pecas: [] });
    rerender(<MemoryRouter><OSDashboard /></MemoryRouter>);
    expect(screen.getByText("Não foi possível carregar o painel de gestão.")).toBeTruthy();
  });
});
