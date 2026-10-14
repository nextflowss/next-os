import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";

const mocks = vi.hoisted(() => ({ read: vi.fn(), sync: vi.fn() }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ canPerform: () => false }) }));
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
    CicloMensal: ["next-os", "ciclos"], Projeto: ["next-os", "projetos"],
    PecaConteudo: ["next-os", "pecas"], RoteiroGeracao: ["next-os", "roteiro-geracoes"],
    Agenda: ["next-os", "agenda"],
  };
  return {
    OPERATIONAL_STALE_MS: 600_000,
    operationalKey: (resource) => keys[resource],
    readOperationalResource: (client, resource) => client.fetchQuery({
      queryKey: keys[resource], queryFn: () => mocks.read(resource), staleTime: 600_000, retry: false,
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

function page(client) {
  return render(<QueryClientProvider client={client}><MemoryRouter><OSTarefas /></MemoryRouter></QueryClientProvider>);
}
function data() {
  return {
    Tarefa: [{ id: "task-1", titulo: "Tarefa de gravacao confirmada", tipo: "outro", status: "pendente", ciclo_mensal_id: "cycle-1", ordem: 99 }],
    Cliente: [{ id: "client-1", nome: "Cliente teste" }],
    CicloMensal: [{ id: "cycle-1", cliente_id: "client-1", nome_ciclo: "Ciclo confirmado", mes_referencia: "2026-10" }],
    Projeto: [], PecaConteudo: [], RoteiroGeracao: [], Agenda: [],
  };
}
beforeEach(() => {
  mocks.read.mockReset().mockImplementation(async (name) => data()[name]);
  mocks.sync.mockClear();
});

describe("Tarefas compartilha e preserva cache entre navegacoes", () => {
  it("mostra dados em cache sem pedir sete novas consultas ao abrir e voltar do WhatsApp", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const keys = {
      Tarefa: nextOsKeys.tarefas(), Cliente: nextOsKeys.clientes(), CicloMensal: nextOsKeys.ciclos(),
      Projeto: nextOsKeys.projetos(), PecaConteudo: nextOsKeys.pecas(),
      RoteiroGeracao: nextOsKeys.roteiroGeracoes(), Agenda: nextOsKeys.agenda(),
    };
    for (const [resource, key] of Object.entries(keys)) client.setQueryData(key, data()[resource]);
    page(client);
    expect(screen.getAllByText(/Ciclo confirmado/).length).toBeGreaterThan(0);
    await act(async () => { window.dispatchEvent(new Event("pageshow")); });
    await waitFor(() => expect(mocks.read).not.toHaveBeenCalled());
  });

  it("carrega dados frios uma vez e compartilha os resultados com outros modulos", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    page(client);
    await waitFor(() => expect(screen.getAllByText(/Ciclo confirmado/).length).toBeGreaterThan(0));
    expect(mocks.read).toHaveBeenCalledTimes(7);
    expect(client.getQueryData(nextOsKeys.tarefas())[0].id).toBe("task-1");
  });
});
