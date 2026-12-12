import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  listResourcesPartial: vi.fn(),
  listResource: vi.fn(),
  batchPromise: null,
}));

vi.mock("@/services/access/operational-reads", () => ({
  OPERATIONAL_STALE_MS: 600_000,
  operationalKey: (resource) => ["next-os", resource],
  readOperationalResource: async (_client, resource) => {
    if (resource === "CicloMensal" || !mocks.batchPromise) {
      mocks.batchPromise = mocks.listResourcesPartial();
    }
    if (resource === "ConversaIA") return mocks.listResource();
    const batch = await mocks.batchPromise;
    if (Array.isArray(batch?.resources?.[resource])) return batch.resources[resource];
    throw batch?.errors?.[resource] || Object.assign(new Error("Recurso indisponivel"), { status: 503 });
  },
}));
vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({ canPerform: (action, resource) => action === "read" && resource === "ConversaIA", papel: "producao" }),
}));
vi.mock("@/hooks/next-os/useNextOS", () => ({
  useResponsibleDirectory: () => ({ data: [] }),
}));
vi.mock("@/features/os/ciclos/GerarTarefasCicloDialog", () => ({
  GerarTarefasCicloDialog: ({ ciclo, onSuccess }) => (
    <button type="button" onClick={() => onSuccess?.({
      cycle: { ...ciclo, total_tarefas: 7, tarefas_concluidas: 0 },
      tasks: Array.from({ length: 7 }, (_, index) => ({
        id: `task-${index + 1}`,
        ciclo_mensal_id: ciclo.id,
        cliente_id: ciclo.cliente_id,
        ordem: index + 1,
        titulo: `Tarefa ${index + 1}`,
        tipo: index < 3 ? "planejamento" : index < 5 ? "gravacao" : index === 5 ? "edicao" : "publicacao",
        status: "pendente",
        concluida: false,
        arquivado: false,
      })),
    })}>Confirmar início simulado</button>
  ),
}));
vi.mock("@/features/os/ciclos/CycleLifecycleDialog", () => ({ CycleLifecycleDialog: () => null }));

import OSCiclos from "./OSCiclos";

function renderPage(path = "/os/ciclos") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}><OSCiclos /></MemoryRouter>
    </QueryClientProvider>,
  );
}

const sample = {
  resources: {
    CicloMensal: [{ id: "cycle-1", nome_ciclo: "Cliente Teste", cliente_id: "client-1",
      contrato_id: "contract-1", mes_referencia: "2026-10", prazo_do_mes: "2026-11-18", status_do_ciclo: "em_andamento", responsavel_id: "owner", responsaveis_ids: ["owner"] }],
    Cliente: [{ id: "client-1", nome: "Cliente Teste" }],
    Catalogo: [], Contrato: [{ id: "contract-1", cliente_id: "client-1", data_inicio: "2026-10-19", data_fim: "2027-04-18", duracao_minima_meses: 6 }],
    Tarefa: [], PecaConteudo: [], RoteiroGeracao: [],
  },
  errors: {},
};

describe("Ciclos: recuperação de falhas de leitura", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.batchPromise = null;
    mocks.listResource.mockResolvedValue([]);
  });

  it("abre somente o ciclo indicado e permite voltar à listagem", async () => {
    mocks.listResourcesPartial.mockResolvedValue({
      ...sample,
      resources: {
        ...sample.resources,
        CicloMensal: [...sample.resources.CicloMensal, { ...sample.resources.CicloMensal[0], id: "cycle-2", nome_ciclo: "Outro ciclo", cliente_id: "client-2" }],
        Cliente: [...sample.resources.Cliente, { id: "client-2", nome: "Outro cliente" }],
      },
    });
    renderPage("/os/ciclos?ciclo=cycle-1");
    expect(await screen.findByText("Cliente Teste")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Outro cliente" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ver todos os ciclos" }));
    expect(await screen.findByRole("heading", { name: "Outro cliente" })).toBeTruthy();
  });

  it("mostra erro e não inventa zero ciclos ao receber 429", async () => {
    mocks.listResourcesPartial
      .mockRejectedValueOnce(Object.assign(new Error("Muitas consultas simultâneas."), { status: 429 }))
      .mockResolvedValueOnce(sample);
    renderPage();
    expect(await screen.findByText(/Os ciclos não foram apagados/)).toBeTruthy();
    expect(screen.queryByText("Nenhum ciclo encontrado.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByText("Cliente Teste")).toBeTruthy();
    expect(screen.queryByText(/Os ciclos não foram apagados/)).toBeNull();
  });

  it("recupera 429 automaticamente sem novo clique nem outro lote de erro", async () => {
    mocks.listResourcesPartial
      .mockRejectedValueOnce(Object.assign(new Error("Muitas consultas simultaneas"), { status: 429 }))
      .mockResolvedValueOnce(sample);
    const realSetTimeout = window.setTimeout.bind(window);
    let recovery = null;
    const timeoutSpy = vi.spyOn(window, "setTimeout").mockImplementation((callback, delay, ...args) => {
      if (delay === 5_000) { recovery = callback; return 99999; }
      return realSetTimeout(callback, delay, ...args);
    });
    try {
      renderPage();
      expect(await screen.findByText(/Os ciclos não foram apagados/)).toBeTruthy();
      expect(typeof recovery).toBe("function");
      await act(async () => { recovery(); });
      expect(await screen.findByText("Cliente Teste")).toBeTruthy();
      expect(screen.queryByText(/Os ciclos não foram apagados/)).toBeNull();
      expect(mocks.listResourcesPartial).toHaveBeenCalledTimes(2);
    } finally { timeoutSpy.mockRestore(); }
  });

  it("exibe o ciclo confirmado mesmo quando a consulta auxiliar de tarefas falha", async () => {
    mocks.listResourcesPartial.mockResolvedValueOnce({
      resources: { ...sample.resources, Tarefa: undefined },
      errors: { Tarefa: Object.assign(new Error("Falha temporária"), { status: 503 }) },
    });
    renderPage();
    expect(await screen.findByText("Cliente Teste")).toBeTruthy();
    expect(await screen.findByText(/dados auxiliares indisponíveis: Tarefas/)).toBeTruthy();
    expect(screen.queryByText("Nenhum ciclo encontrado.")).toBeNull();
  });

  it("remove Iniciar produção imediatamente quando o servidor confirma as tarefas, sem esperar o cache expirar", async () => {
    mocks.listResourcesPartial.mockResolvedValueOnce(sample);
    renderPage();

    const start = await screen.findByRole("button", { name: /Iniciar produção/i });
    fireEvent.click(start);
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar início simulado" }));

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Iniciar produção/i })).toBeNull();
    });
    expect(mocks.listResourcesPartial).toHaveBeenCalledTimes(1);
  });

  it("não apaga o ciclo confirmado quando uma recarga posterior falha", async () => {
    mocks.listResourcesPartial
      .mockResolvedValueOnce(sample)
      .mockRejectedValueOnce(Object.assign(new Error("Serviço indisponível"), { status: 503 }));
    renderPage();
    expect(await screen.findByText("Cliente Teste")).toBeTruthy();
    const referenceNow = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(referenceNow + 12_000);
    await act(async () => {
      // Mesmo recarregamento da página via retorno do segundo plano.
      window.dispatchEvent(new Event("online"));
    });
    clock.mockRestore();
    await waitFor(() => expect(mocks.listResourcesPartial).toHaveBeenCalledTimes(2));
    expect(screen.getByText("Cliente Teste")).toBeTruthy();
    expect(screen.getByText(/últimos ciclos confirmados foram preservados/)).toBeTruthy();
  });
});
