import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  state: {},
  iniciarTarefa: vi.fn(),
  concluirTarefa: vi.fn(),
}));

vi.mock("@/hooks/next-os/useNextOS", () => ({ useDashboardPageData: () => mocks.state }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { email: "ana@next.com", full_name: "Ana Next" }, canPerform: () => true }) }));
vi.mock("@/commands/producao/tarefa.commands", () => ({
  iniciarTarefa: mocks.iniciarTarefa,
  concluirTarefa: mocks.concluirTarefa,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

import OSHoje from "./OSHoje";

const currentDate = new Date();
const today = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, "0")}-${String(currentDate.getDate()).padStart(2, "0")}`;
const yesterdayDate = new Date(currentDate.getFullYear(), currentDate.getMonth(), currentDate.getDate() - 1);
const yesterday = `${yesterdayDate.getFullYear()}-${String(yesterdayDate.getMonth() + 1).padStart(2, "0")}-${String(yesterdayDate.getDate()).padStart(2, "0")}`;

function baseState(overrides = {}) {
  return {
    clientes: [{ id: "client-1", nome: "Cliente Um" }, { id: "client-2", nome: "Cliente Dois" }],
    ciclos: [{ id: "cycle-1", nome_ciclo: "Agosto", cliente_id: "client-1" }],
    tarefas: [
      { id: "late", titulo: "Tarefa atrasada", status: "pendente", prioridade: "normal", prazo: yesterday, cliente_id: "client-1", ciclo_mensal_id: "cycle-1", responsavel: "bia@next.com" },
      { id: "today", titulo: "Gravação principal", status: "pendente", prioridade: "alta", prazo: today, tipo: "gravacao", cliente_id: "client-1", ciclo_mensal_id: "cycle-1", responsavel: "ana@next.com" },
      { id: "blocked", titulo: "Tarefa bloqueada", status: "bloqueada", prioridade: "urgente", prazo: today, cliente_id: "client-2", ciclo_mensal_id: "cycle-1", responsavel: "" },
    ],
    pecas: [{ id: "piece-1", nome_peca: "Peça para aprovar", status_da_peca: "aguardando_aprovacao", prazo: today, cliente_id: "client-1", ciclo_mensal_id: "cycle-1", responsavel: "ana@next.com" }],
    agenda: [{ id: "agenda-1", titulo: "Gravação Cliente Um", data: today, hora_inicio: "10:00", status: "agendado", cliente_id: "client-1" }],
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

function renderPage() {
  return render(<MemoryRouter><OSHoje /></MemoryRouter>);
}

beforeEach(() => {
  mocks.state = baseState();
  mocks.iniciarTarefa.mockReset().mockResolvedValue({ success: true, data: {}, meta: { warnings: [] } });
  mocks.concluirTarefa.mockReset().mockResolvedValue({ success: true, data: {}, meta: { warnings: [] } });
});

afterEach(cleanup);

describe("OSHoje", () => {
  it("mostra resumo acionável, agenda e prioridades ordenadas", () => {
    const { container } = renderPage();
    expect(screen.getAllByText("Hoje").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Aprovações").length).toBeGreaterThan(0);
    expect(screen.getByText("Agenda de hoje")).toBeTruthy();
    expect(screen.getByText("Gravação Cliente Um")).toBeTruthy();
    expect(screen.getByText("10:00")).toBeTruthy();
    expect(screen.getAllByText("Sem responsável").length).toBeGreaterThan(0);
    expect(Array.from(container.querySelectorAll("article h3")).map((node) => node.textContent)).toEqual(["Tarefa atrasada", "Tarefa bloqueada", "Gravação principal"]);
    expect(screen.getByText("Gravações de hoje")).toBeTruthy();
    expect(screen.getByText("Peça para aprovar")).toBeTruthy();
  });

  it("abre o registro específico da fila e da agenda", () => {
    renderPage();
    expect(screen.getAllByRole("link", { name: "Abrir" }).some(link => link.getAttribute("href") === "/os/tarefas?tarefa=late")).toBe(true);
    expect(screen.getAllByRole("link", { name: "Abrir ciclo" })[0].getAttribute("href")).toBe("/os/ciclos?ciclo=cycle-1");
    expect(screen.getByRole("link", { name: /Gravação Cliente Um/ }).getAttribute("href")).toBe("/os/tarefas?view=agenda&agenda=agenda-1");
    expect(screen.getAllByRole("link", { name: /Peça para aprovar/ }).some(link => link.getAttribute("href") === "/os/pecas?peca=piece-1")).toBe(true);
  });

  it("abre o projeto associado à tarefa sem depender de ciclo", () => {
    mocks.state = baseState({ projetos: [{id:"project-1",nome_projeto:"Site"}], tarefas:[{id:"project-task",titulo:"Validar site",status:"pendente",prazo:today,cliente_id:"client-1",projeto_id:"project-1"}] });
    renderPage();
    expect(screen.getByRole("link",{name:"Abrir projeto"}).getAttribute("href")).toBe("/os/projetos?projeto=project-1");
    expect(screen.queryByRole("link",{name:"Abrir ciclo"})).toBeNull();
  });

  it("não declara tudo em dia com dados incompletos", () => {
    mocks.state = baseState({ tarefas: [], pecas: [], agenda: [], partialError: true });
    renderPage();
    expect(screen.queryByText("Tudo em dia")).toBeNull();
  });

  it("filtra minhas tarefas, cliente e usa os KPIs como atalhos de foco", () => {
    const { container } = renderPage();
    expect(screen.getByRole("combobox", { name: "Exibir tarefas" })).toBeTruthy();
    expect(container.querySelector("article .flex-col").className).toContain("lg:flex-row");
    fireEvent.change(screen.getByRole("combobox", { name: "Exibir tarefas" }), { target: { value: "mine" } });
    expect(screen.getAllByText("Gravação principal").length).toBeGreaterThan(0);
    expect(screen.queryByRole("heading", { name: "Tarefa atrasada" })).toBeNull();
    expect(screen.queryByLabelText("Filtrar por responsável")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Bloqueadas/ }));
    expect(screen.getByRole("heading", { name: "Tarefa bloqueada" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Filtros/ }));
    fireEvent.change(screen.getByLabelText("Filtrar por cliente"), { target: { value: "client-1" } });
    expect(screen.getByText("Nenhuma tarefa corresponde aos filtros atuais.")).toBeTruthy();
  });

  it("não mostra Tudo em dia quando há entregável vencido sem tarefa vencida", () => {
    mocks.state = baseState({
      tarefas: [{ id: "done", titulo: "Concluída", status: "concluida", prazo: "2000-01-01", cliente_id: "client-1", ciclo_mensal_id: "cycle-1" }],
      pecas: [{ id: "late-piece", nome_peca: "Vídeo atrasado", status_da_peca: "producao", prazo: "2000-01-01", cliente_id: "client-1", ciclo_mensal_id: "cycle-1", responsavel: "ana@next.com" }],
      agenda: [],
    });
    renderPage();
    expect(screen.queryByText("Tudo em dia")).toBeNull();
    expect(screen.getByRole("button", { name: /Atrasos/ }).textContent).toContain("1");
    expect(screen.getByText("Entregáveis atrasados")).toBeTruthy();
    expect(screen.getByText("Vídeo atrasado")).toBeTruthy();
    expect(screen.queryByText("Prioridades de hoje")).toBeNull();
  });

  it("executa ações rápidas somente pelo command existente e atualiza os dados", async () => {
    renderPage();
    fireEvent.click(screen.getAllByRole("button", { name: "Iniciar" })[0]);
    await waitFor(() => expect(mocks.iniciarTarefa).toHaveBeenCalledWith("late"));
    await waitFor(() => expect(mocks.state.refetchAll).toHaveBeenCalled());
  });

  it("distingue loading, erro total e erro parcial sem exibir zero enganoso", () => {
    mocks.state = baseState({ isLoading: true, tarefas: [], pecas: [] });
    const { rerender } = renderPage();
    expect(document.querySelector(".animate-spin")).toBeTruthy();

    mocks.state = baseState({ error: new Error("offline"), tarefas: [], pecas: [] });
    rerender(<MemoryRouter><OSHoje /></MemoryRouter>);
    expect(screen.getByText("Não foi possível carregar a fila operacional.")).toBeTruthy();

    mocks.state = baseState({ partialError: true });
    rerender(<MemoryRouter><OSHoje /></MemoryRouter>);
    expect(screen.getByText(/Parte dos dados não pôde ser atualizada/)).toBeTruthy();

    mocks.state = baseState({ partialLoading: true });
    rerender(<MemoryRouter><OSHoje /></MemoryRouter>);
    expect(screen.getByText(/Carregamento parcial em andamento/)).toBeTruthy();
  });
});
