import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";

const mocks = vi.hoisted(() => ({ read: vi.fn(), sync: vi.fn(), listeners: new Set() }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ canPerform: () => false }) }));
vi.mock("@/services/access/operational-cache", () => ({
  subscribeOperationalChanges: (callback) => {
    mocks.listeners.add(callback);
    return () => mocks.listeners.delete(callback);
  },
}));
vi.mock("@/hooks/next-os/useNextOS", () => ({
  useResponsibleDirectory: () => ({ data: [] }),
  useEnsureDriveStructureMutation: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/services/producao/production-state.service", () => ({
  productionStateService: {}, resumePendingProductionTaskSync: () => mocks.sync(),
}));
vi.mock("@/services/access/operational-reads", () => {
  const keys = {
    Tarefa: ["next-os", "tarefas"], Cliente: ["next-os", "clientes"],
    CicloMensal: ["next-os", "ciclos"], Contrato: ["next-os", "contratos"], Projeto: ["next-os", "projetos"],
    PecaConteudo: ["next-os", "pecas"], RoteiroGeracao: ["next-os", "roteiro-geracoes"],
    Agenda: ["next-os", "agenda"],
  };
  return {
    OPERATIONAL_STALE_MS: 600_000,
    operationalKey: (resource, { cycleId = "" } = {}) => cycleId && ["Tarefa", "PecaConteudo", "Agenda", "RoteiroGeracao"].includes(resource)
      ? ["next-os", "cycle-scope", cycleId, resource] : keys[resource],
    readOperationalResource: (client, resource, { force = false, cycleId = "" } = {}) => client.fetchQuery({
      queryKey: cycleId && ["Tarefa", "PecaConteudo", "Agenda", "RoteiroGeracao"].includes(resource)
        ? ["next-os", "cycle-scope", cycleId, resource] : keys[resource],
      queryFn: () => mocks.read(resource, cycleId), staleTime: force ? 0 : 600_000, retry: false,
    }),
  };
});
vi.mock("@/features/os/tarefas/TaskAgenda", () => ({
  AgendaTaskModal: () => null, WeeklyTaskAgenda: () => null, agendaSummary: () => ({}),
}));
vi.mock("@/features/os/tarefas/OperationalCycleTaskModal", () => ({
  OperationalCycleTaskModal: () => null, isOperationalCycleTask: () => false,
}));
vi.mock("@/components/os/ResponsibleUserSelect", () => ({ ResponsibleUserSelect: () => null }));

import OSTarefas from "./OSTarefas";

function page(client, route = "/") {
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[route]}><OSTarefas /></MemoryRouter></QueryClientProvider>);
}
function data() {
  return {
    Tarefa: [{ id: "task-1", titulo: "Tarefa de gravacao confirmada", tipo: "outro", status: "pendente", ciclo_mensal_id: "cycle-1", ordem: 99 }],
    Cliente: [{ id: "client-1", nome: "Cliente teste" }],
    CicloMensal: [{ id: "cycle-1", cliente_id: "client-1", contrato_id: "contract-1", nome_ciclo: "Ciclo confirmado", mes_referencia: "2026-10", prazo_do_mes: "2026-11-18" }],
    Contrato: [{ id: "contract-1", cliente_id: "client-1", data_inicio: "2026-10-19", data_fim: "2027-04-18", duracao_minima_meses: 6 }],
    Projeto: [], PecaConteudo: [], RoteiroGeracao: [], Agenda: [],
  };
}
beforeEach(() => {
  mocks.read.mockReset().mockImplementation(async (name) => data()[name]);
  mocks.sync.mockClear();
  mocks.listeners.clear();
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
});

describe("Tarefas compartilha e preserva cache entre navegacoes", () => {
  it("mostra dados em cache sem pedir sete novas consultas ao abrir e voltar do WhatsApp", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const keys = {
      Tarefa: nextOsKeys.tarefas(), Cliente: nextOsKeys.clientes(), CicloMensal: nextOsKeys.ciclos(),
      Contrato: nextOsKeys.contratos(), Projeto: nextOsKeys.projetos(), PecaConteudo: nextOsKeys.pecas(),
      RoteiroGeracao: nextOsKeys.roteiroGeracoes(), Agenda: nextOsKeys.agenda(),
    };
    for (const [resource, key] of Object.entries(keys)) client.setQueryData(key, data()[resource]);
    page(client);
    expect(screen.getAllByText(/19 out → 18 nov/).length).toBeGreaterThan(0);
    await act(async () => { window.dispatchEvent(new Event("pageshow")); });
    await waitFor(() => expect(mocks.read).not.toHaveBeenCalled());
  });

  it("revalida apenas tarefas e roteiros ao retornar do portal", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const keys = { Tarefa: nextOsKeys.tarefas(), Cliente: nextOsKeys.clientes(), CicloMensal: nextOsKeys.ciclos(),
      Contrato: nextOsKeys.contratos(), Projeto: nextOsKeys.projetos(), PecaConteudo: nextOsKeys.pecas(), RoteiroGeracao: nextOsKeys.roteiroGeracoes(), Agenda: nextOsKeys.agenda() };
    for (const [resource, key] of Object.entries(keys)) client.setQueryData(key, data()[resource]);
    page(client);
    await waitFor(() => expect(screen.getAllByText(/19 out → 18 nov/).length).toBeGreaterThan(0));
    mocks.read.mockImplementation(async (resource) => resource === "Tarefa"
      ? [{ ...data().Tarefa[0], status: "concluida", concluida: true, updated_date: "2026-10-16T12:38:04Z" }]
      : resource === "RoteiroGeracao"
        ? [{ id: "script-1", ciclo_mensal_id: "cycle-1", cliente_id: "client-1", drive_cliente_pdf_url: "pdf", aprovacao_cliente_status: "aprovado" }]
        : data()[resource]);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    await waitFor(() => expect(mocks.read).toHaveBeenCalledTimes(2));
    expect(mocks.read.mock.calls.map(([resource]) => resource).sort()).toEqual(["RoteiroGeracao", "Tarefa"]);
    expect(client.getQueryData(nextOsKeys.tarefas())[0].status).toBe("concluida");
  });

  it("mostra tarefas antes de Agenda, Projetos e Historico concluirem as leituras", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let finishSecondary;
    const secondaryPending = new Promise((resolve) => { finishSecondary = resolve; });
    mocks.read.mockImplementation(async (resource) => {
      if (["Projeto", "PecaConteudo", "RoteiroGeracao", "Agenda"].includes(resource)) {
        await secondaryPending;
      }
      return data()[resource];
    });
    page(client);
    await waitFor(() => expect(screen.getByText("Tarefa de gravacao confirmada")).toBeTruthy());
    expect(screen.getByText(/Sincronizando dados complementares/)).toBeTruthy();
    expect(mocks.read.mock.calls.slice(0, 3).map(([resource]) => resource)).toEqual(["Tarefa", "Cliente", "CicloMensal"]);
    await act(async () => { finishSecondary(); });
    await waitFor(() => expect(screen.queryByText(/Sincronizando dados complementares/)).toBeNull());
    expect(client.getQueryData(nextOsKeys.tarefas())).toHaveLength(1);
  });

  it("mantem a tarefa confirmada em cache se o backend responder 429", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(nextOsKeys.tarefas(), data().Tarefa, { updatedAt: Date.now() - 60_000 });
    client.setQueryData(nextOsKeys.clientes(), data().Cliente);
    client.setQueryData(nextOsKeys.ciclos(), data().CicloMensal);
    client.setQueryData(nextOsKeys.contratos(), data().Contrato);
    mocks.read.mockImplementation(async (resource) => {
      if (resource === "Tarefa") throw Object.assign(new Error("Muitas consultas simultâneas"), { status: 429 });
      return data()[resource];
    });
    page(client);
    await waitFor(() => expect(screen.getByText(/últimos dados confirmados foram mantidos/)).toBeTruthy());
    expect(screen.getAllByText(/19 out → 18 nov/).length).toBeGreaterThan(0);
    expect(client.getQueryData(nextOsKeys.tarefas())[0].id).toBe("task-1");
    expect(mocks.read.mock.calls.map(([resource]) => resource)).toEqual(["Tarefa"]);
  });

  it("consulta somente dados de um ciclo escolhido sem invalidar historico geral", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const original = [{ ...data().Tarefa[0], id: "task-outro", ciclo_mensal_id: "cycle-other" }];
    client.setQueryData(nextOsKeys.tarefas(), original);
    mocks.read.mockImplementation(async (resource, cycleId) =>
      resource === "Tarefa" && cycleId === "cycle-1" ? data().Tarefa : data()[resource]);
    page(client, "/?ciclo=cycle-1");
    await waitFor(() => expect(client.getQueryData(["next-os", "cycle-scope", "cycle-1", "Tarefa"])).toHaveLength(1));
    await waitFor(() => expect(mocks.read.mock.calls.some(([resource, cycleId]) => resource === "RoteiroGeracao" && cycleId === "cycle-1")).toBe(true));
    expect(client.getQueryData(nextOsKeys.tarefas())).toEqual(original);
    expect(client.getQueryData(["next-os", "cycle-scope", "cycle-1", "Tarefa"])[0].id).toBe("task-1");
  });

  it("volta ao cache global quando troca do ciclo especifico para todos", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const globalTasks = [
      ...data().Tarefa,
      { id: "task-2", titulo: "Outra tarefa", ciclo_mensal_id: "cycle-2", tipo: "outro", status: "em_andamento" },
    ];
    client.setQueryData(nextOsKeys.tarefas(), globalTasks);
    client.setQueryData(nextOsKeys.clientes(), data().Cliente);
    client.setQueryData(nextOsKeys.ciclos(), [
      ...data().CicloMensal,
      { id: "cycle-2", nome_ciclo: "Outro ciclo", cliente_id: "client-1" },
    ]);
    for (const [resource, key] of Object.entries({
      Projeto: nextOsKeys.projetos(), PecaConteudo: nextOsKeys.pecas(),
      RoteiroGeracao: nextOsKeys.roteiroGeracoes(), Agenda: nextOsKeys.agenda(),
    })) client.setQueryData(key, data()[resource]);
    mocks.read.mockImplementation(async (resource, cycleId) => resource === "Tarefa" && cycleId === "cycle-1"
      ? data().Tarefa : data()[resource]);
    page(client);
    fireEvent.click(screen.getByRole("button", { name: /^Filtros/ }));
    const select = screen.getByText("Ciclos").closest("select");
    await act(async () => { fireEvent.change(select, { target: { value: "cycle-1" } }); });
    await waitFor(() => expect(client.getQueryData(["next-os", "cycle-scope", "cycle-1", "Tarefa"])).toHaveLength(1));
    await act(async () => { fireEvent.change(select, { target: { value: "todos" } }); });
    await waitFor(() => expect(screen.getByText("Total").parentElement.textContent).toContain("2"));
    expect(client.getQueryData(nextOsKeys.tarefas())).toEqual(globalTasks);
  });

  it("atualiza tarefa confirmada por outro modulo sem consultar o servidor", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    page(client);
    await waitFor(() => expect(screen.getAllByText(/19 out → 18 nov/).length).toBeGreaterThan(0));
    await waitFor(() => expect(mocks.listeners.size).toBeGreaterThan(0));
    await waitFor(() => expect(screen.queryByText(/Sincronizando dados complementares/)).toBeNull());
    const reads = mocks.read.mock.calls.length;
    await act(async () => {
      for (const emit of mocks.listeners) {
        emit({ kind: "confirmed", resource: "Tarefa", record: {
          id: "task-1", status: "concluida", concluida: true, ciclo_mensal_id: "cycle-1",
        } });
      }
    });
    expect(screen.getByText("Concluídas", { selector: "p" }).parentElement.textContent).toContain("1");
    expect(mocks.read).toHaveBeenCalledTimes(reads);
  });

  it("recálculo confirma somente ciclos entregáveis e agenda em lote", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    page(client);
    await waitFor(() => expect(screen.getAllByText(/19 out → 18 nov/).length).toBeGreaterThan(0));
    await waitFor(() => expect(screen.queryByText(/Sincronizando dados complementares/)).toBeNull());
    const start = mocks.read.mock.calls.length;
    await act(async () => {
      for (const emit of mocks.listeners) {
        emit({ kind: "production_sync", cycleIds: ["cycle-1"], affected: { cycleId: "cycle-1" } });
      }
    });
    await waitFor(() => expect(mocks.read.mock.calls.length).toBe(start + 3), { timeout: 3000 });
    expect(mocks.read.mock.calls.slice(start).map(([resource]) => resource).sort())
      .toEqual(["Agenda", "CicloMensal", "PecaConteudo"]);
  });

  it("carrega dados frios uma vez e compartilha os resultados com outros modulos", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    page(client);
    await waitFor(() => expect(screen.getAllByText(/19 out → 18 nov/).length).toBeGreaterThan(0));
    expect(mocks.read).toHaveBeenCalledTimes(8);
    expect(client.getQueryData(nextOsKeys.tarefas())[0].id).toBe("task-1");
  });
});
