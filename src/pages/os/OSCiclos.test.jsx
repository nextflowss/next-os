import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  listResourcesPartial: vi.fn(),
  listResource: vi.fn(),
  batchPromise: null,
  nativeSession: false,
  preview: vi.fn(),
  profile: null,
  canPerform: (action, resource) => action === "read" && resource === "ConversaIA",
}));

vi.mock("@/services/access/operational-reads", () => ({
  OPERATIONAL_STALE_MS: 600_000,
  operationalKey: (resource) => ["next-os", resource],
  readOperationalResource: async (_client, resource, options) => {
    if (resource === "CicloMensal" || !mocks.batchPromise) {
      mocks.batchPromise = mocks.listResourcesPartial();
    }
    if (resource === "ConversaIA") return mocks.listResource(options);
    const batch = await mocks.batchPromise;
    if (Array.isArray(batch?.resources?.[resource])) return batch.resources[resource];
    throw batch?.errors?.[resource] || Object.assign(new Error("Recurso indisponivel"), { status: 503 });
  },
}));
vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({ canPerform: mocks.canPerform, papel: mocks.profile?.papel ?? "producao", empresaId: mocks.profile?.empresa_id, accessProfile: mocks.profile }),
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
vi.mock("@/services/base44/function-gateway", () => ({ invokeNextOSBackendFunction: mocks.preview }));
vi.mock("@/lib/app-params", () => ({ appParams: { get nativeSession() { return mocks.nativeSession; }, appId: "test" } }));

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

  it("filtra pelo intervalo inclusivo, sem confundir o prazo ou a competência com o mês do período", async () => {
    mocks.listResourcesPartial.mockResolvedValue({
      ...sample,
      resources: {
        ...sample.resources,
        CicloMensal: [{
          ...sample.resources.CicloMensal[0], periodo_inicio: "2026-12-05",
          periodo_fim: "2027-01-04", prazo_do_mes: "2027-02-02", mes_referencia: "2026-12",
        }],
      },
    });
    renderPage();
    expect(await screen.findByRole("heading", { name: "Cliente Teste" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Filtros" }));
    const month = /** @type {HTMLInputElement} */ (screen.getByLabelText("Mês do período"));
    for (const value of ["2026-12", "2027-01"]) {
      fireEvent.change(month, { target: { value } });
      expect(screen.getByRole("heading", { name: "Cliente Teste" })).toBeTruthy();
    }
    for (const value of ["2026-11", "2027-02"]) {
      fireEvent.change(month, { target: { value } });
      expect(screen.queryByRole("heading", { name: "Cliente Teste" })).toBeNull();
    }
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(month.value).toBe("");
    expect(screen.getByRole("heading", { name: "Cliente Teste" })).toBeTruthy();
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

  it("no runtime nativo separa a conversa sem esconder seu erro nem atribuí-lo aos recursos confirmados", async () => {
    mocks.nativeSession = true;
    try {
      mocks.listResourcesPartial.mockResolvedValueOnce(sample);
      mocks.listResource.mockRejectedValueOnce(Object.assign(new Error("Recurso nativo indisponível"), {
        status: 400, code: "NATIVE_RESOURCE_NOT_AVAILABLE",
      }));
      renderPage();
      expect(await screen.findByText("Cliente Teste")).toBeTruthy();
      expect(await screen.findByText("Ciclos carregados; dados auxiliares indisponíveis: Conversas IA.")).toBeTruthy();
      expect(mocks.listResource).toHaveBeenCalledExactlyOnceWith({ isolated: true });
    } finally { mocks.nativeSession = false; }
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

describe("Prévia nativa de progresso do ciclo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.batchPromise = null;
    mocks.listResource.mockResolvedValue([]);
    mocks.profile = { id: "owner", papel: "producao", empresa_id: "company-a" };
    mocks.canPerform = (action, resource) => action === "update" && (resource === "Tarefa" || resource === "CicloMensal");
    mocks.nativeSession = true;
    const first = { ...sample.resources.CicloMensal[0], arquivado: false, percentual_do_ciclo: 17 };
    const second = { ...first, id: "cycle-2", nome_ciclo: "Ciclo que não foi selecionado", responsavel_id: "outra", responsaveis_ids: ["outra"] };
    mocks.listResourcesPartial.mockResolvedValue({ ...sample, resources: { ...sample.resources, CicloMensal: [first, second] } });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    mocks.nativeSession = false;
    mocks.profile = null;
    mocks.canPerform = (action, resource) => action === "read" && resource === "ConversaIA";
  });

  it("usa somente o ID focalizado da empresa e distingue registro, sugestão e override que continua ativo", async () => {
    vi.stubEnv("VITE_NEXTOS_CYCLE_PROGRESS_PREVIEW", "true");
    mocks.preview.mockResolvedValueOnce({ previewOnly: true, cycleId: "cycle-1",
      persisted: { status: "planejamento", statusOverride: true, percentual: 17, totalTasks: 9, completedTasks: 1, health: "bom" },
      calculated: { automaticStatus: "em_andamento", percentual: 50, totalTasks: 2, completedTasks: 1, health: "critico" } });
    renderPage("/os/ciclos?ciclo=cycle-1");
    expect(await screen.findByText("Cliente Teste")).toBeTruthy();
    expect(mocks.preview).not.toHaveBeenCalled();
    const control = await screen.findByRole("button", { name: "Prévia de progresso: Cliente Teste" });
    expect(screen.getAllByRole("button", { name: /Prévia de progresso:/ })).toHaveLength(1);
    fireEvent.click(control);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Não altera nenhum registro, status ou custo/)).toBeTruthy();
    expect(await within(dialog).findByText("50%")).toBeTruthy();
    expect(within(dialog).getByText("17%")).toBeTruthy();
    expect(within(dialog).getByText(/O ajuste manual de status continua valendo/)).toBeTruthy();
    expect(mocks.preview).toHaveBeenCalledExactlyOnceWith("nextosAuthorizedData", {
      operation: "preview_cycle_progress", empresaId: "company-a", id: "cycle-1",
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Fechar prévia" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("17%")).toBeTruthy();
  });

  it("não exibe controle quando a opção de compilação está apagada", async () => {
    renderPage("/os/ciclos?ciclo=cycle-1");
    await screen.findByText("Cliente Teste");
    expect(screen.queryByRole("button", { name: /Prévia de progresso:/ })).toBeNull();
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it("não expõe a prévia de ciclo de outro responsável e não altera a seleção", async () => {
    vi.stubEnv("VITE_NEXTOS_CYCLE_PROGRESS_PREVIEW", "true");
    renderPage("/os/ciclos?ciclo=cycle-2");
    await screen.findByText("Ciclo que não foi selecionado");
    expect(screen.queryByRole("button", { name: /Prévia de progresso:/ })).toBeNull();
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it("não confirma nem exibe porcentagens quando a resposta é de outro ciclo", async () => {
    vi.stubEnv("VITE_NEXTOS_CYCLE_PROGRESS_PREVIEW", "true");
    mocks.preview.mockResolvedValueOnce({ previewOnly: true, cycleId: "cycle-2",
      persisted: { percentual: 97 }, calculated: { percentual: 98 } });
    renderPage("/os/ciclos?ciclo=cycle-1");
    fireEvent.click(await screen.findByRole("button", { name: "Prévia de progresso: Cliente Teste" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByRole("alert")).toBeTruthy();
    expect(within(dialog).queryByText("97%")).toBeNull();
    expect(within(dialog).queryByText("98%")).toBeNull();
  });

  it("não libera o controle no Base44 mesmo com a flag ligada", async () => {
    vi.stubEnv("VITE_NEXTOS_CYCLE_PROGRESS_PREVIEW", "true");
    mocks.nativeSession = false;
    renderPage("/os/ciclos?ciclo=cycle-1");
    await screen.findByText("Cliente Teste");
    expect(screen.queryByRole("button", { name: /Prévia de progresso:/ })).toBeNull();
    expect(mocks.preview).not.toHaveBeenCalled();
  });
});
