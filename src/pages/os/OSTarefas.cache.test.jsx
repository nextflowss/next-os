import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";

const mocks = vi.hoisted(() => ({ read: vi.fn(), sync: vi.fn(), listeners: new Set(), write: vi.fn(), manualWrite: vi.fn(), canEdit: false, params: { nativeSession: false } }));
vi.mock("@/commands/producao/tarefa.commands", () => ({ alterarStatusTarefaManualmente: mocks.manualWrite, arquivarTarefa: mocks.write, atualizarTarefa: mocks.write, concluirTarefa: mocks.write, criarTarefa: mocks.write, reabrirTarefa: mocks.write }));
vi.mock("@/lib/app-params", () => ({ appParams: mocks.params }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({
  canPerform: () => mocks.canEdit, empresaId: "tenant", user: { id: "actor" }, accessProfile: { id: "profile" },
}) }));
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
  productionStateService: { recalculateFromTask: vi.fn().mockResolvedValue({}) }, resumePendingProductionTaskSync: () => mocks.sync(),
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
vi.mock("@/components/os/ResponsibleUserSelect", () => ({ ResponsibleUserSelect: ({ onChange }) => mocks.params.nativeSession
  ? <button type="button" onClick={() => onChange("profile", { nome: "Pessoa QA" })}>Selecionar responsável QA</button> : null }));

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
  mocks.write.mockReset();
  mocks.manualWrite.mockReset();
  mocks.canEdit = false;
  mocks.params.nativeSession = false;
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
    await waitFor(() => expect(screen.getByText("Cliente teste")).toBeTruthy());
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
    page(client, "/?ciclo=cycle-1");
    await waitFor(() => expect(client.getQueryData(["next-os", "cycle-scope", "cycle-1", "Tarefa"])).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: /^Filtros/ }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Limpar filtros/i })); });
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

describe("progresso renderizado das etapas com ciclo fictício", () => {
  function fixture() {
    const snapshot = data();
    const task = (id, titulo, tipo, ordem, status, extra = {}) => ({ id, titulo, tipo, ordem, status, ciclo_mensal_id: "cycle-1", cliente_id: "client-1", ...extra });
    snapshot.Tarefa = [
      task("brief", "Briefing fictício sem evidência", "briefing", 1, "concluida"),
      task("cancel", "Pauta cancelada", "planejamento", 2, "cancelada"),
      task("script-done", "Roteiro fictício finalizado", "roteiro", 3, "concluida"),
      task("script-open", "Roteiro fictício pendente", "roteiro", 3, "pendente"),
      task("record", "Agendar gravação fictícia", "gravacao", 4, "pendente", { dependencias: ["script-open"] }),
      task("archived", "Edição arquivada", "edicao", 6, "concluida", { arquivado: true }),
    ];
    return snapshot;
  }
  const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const header = (container) => container.querySelector(".os-task-group-header");
  const stage = (container, key) => container.querySelector('[data-task-stage="' + key + '"]');

  it("cartão, métricas e linhas usam a mesma evidência; abre só a próxima etapa disponível e não grava por expansão", async () => {
    const snapshot = fixture();
    mocks.read.mockImplementation(async (resource) => snapshot[resource]);
    const { container } = page(client(), "/?ciclo=cycle-1");
    await waitFor(() => expect(header(container)?.textContent).toContain("1/4 concluídas"));
    expect(header(container).textContent).toContain("25%");
    expect(header(container).textContent).toContain("Próxima etapa disponível: Roteiros");
    expect(screen.getByText("Total", { selector: "p" }).parentElement.textContent).toContain("4");
    expect(stage(container, "roteiros").getAttribute("aria-expanded")).toBe("true");
    expect(stage(container, "roteiros").textContent).toContain("1/2");
    expect(stage(container, "gravacao").getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(stage(container, "briefing"));
    const review = screen.getByText("Conclusão a revisar").closest(".os-task-row");
    expect(review.getAttribute("data-task-progress")).toBe("needs-review");
    expect(review.querySelector("svg.text-green-400")).toBeNull();
    expect(stage(container, "briefing").textContent).toContain("0/1");
    fireEvent.click(stage(container, "roteiros"));
    expect(stage(container, "roteiros").getAttribute("aria-expanded")).toBe("false");
    expect(mocks.write).not.toHaveBeenCalled();
    expect(snapshot.Tarefa.find((item) => item.id === "brief").status).toBe("concluida");
  });

  it("após recarga, confirma a nova evidência e escolhe a próxima etapa sem duplicar efeitos", async () => {
    const snapshot = fixture();
    mocks.read.mockImplementation(async (resource) => snapshot[resource]);
    const first = page(client(), "/?ciclo=cycle-1");
    await waitFor(() => expect(header(first.container)?.textContent).toContain("1/4 concluídas"));
    first.unmount();
    snapshot.CicloMensal[0].briefing_mensal = "Briefing fictício confirmado para o ciclo de teste";
    snapshot.Tarefa = snapshot.Tarefa.map((item) => item.id === "script-open" ? { ...item, status: "concluida" } : item);
    const second = page(client(), "/?ciclo=cycle-1");
    await waitFor(() => expect(header(second.container)?.textContent).toContain("3/4 concluídas"));
    expect(header(second.container).textContent).toContain("75%");
    expect(header(second.container).textContent).toContain("Próxima etapa disponível: Gravação");
    expect(stage(second.container, "gravacao").getAttribute("aria-expanded")).toBe("true");
    expect(stage(second.container, "roteiros").getAttribute("aria-expanded")).toBe("false");
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("rede lenta mantém agendamento em Conferindo e só mostra 100% depois da evidência", async () => {
    const snapshot = data();
    snapshot.Tarefa = [{ ...snapshot.Tarefa[0], tipo: "gravacao", ordem: 4, titulo: "Agendar gravação fictícia", status: "concluida" }];
    snapshot.Agenda = [{ id: "event-1", tipo: "gravacao", tarefa_id: "task-1", status: "confirmado", ciclo_mensal_id: "cycle-1" }];
    let finish;
    const waitAgenda = new Promise((resolve) => { finish = resolve; });
    mocks.read.mockImplementation(async (resource) => {
      if (resource === "Agenda") await waitAgenda;
      return snapshot[resource];
    });
    const { container } = page(client(), "/?ciclo=cycle-1");
    await waitFor(() => expect(header(container)?.textContent).toContain("Conferindo 1"));
    expect(header(container).textContent).toContain("0%");
    fireEvent.click(stage(container, "gravacao"));
    expect(screen.getByText("Conferindo", { exact: true }).closest(".os-task-row").getAttribute("data-task-progress")).toBe("checking");
    await act(async () => { finish(); });
    await waitFor(() => expect(header(container)?.textContent).toContain("1/1 concluídas"));
    expect(header(container).textContent).toContain("100%");
    expect(container.querySelector(".os-task-row").getAttribute("data-task-progress")).toBe("completed");
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("o filtro padrão de abertas mantém visível uma conclusão a revisar", async () => {
    const snapshot = fixture();
    snapshot.Tarefa = [snapshot.Tarefa[0]];
    mocks.read.mockImplementation(async (resource) => snapshot[resource]);
    const { container } = page(client());
    await waitFor(() => expect(header(container)?.textContent).toContain("1 a revisar"));
    fireEvent.click(header(container));
    fireEvent.click(stage(container, "briefing"));
    expect(screen.getByText("Conclusão a revisar")).toBeTruthy();
    expect(mocks.write).not.toHaveBeenCalled();
  });
});

describe("status manual em interface isolada", () => {
  it("confirma briefing externo sem exigir texto e atualiza progresso", async () => {
    mocks.canEdit=true;
    const snapshot=data();
    snapshot.Tarefa=[{...snapshot.Tarefa[0],tipo:"briefing",ordem:1,titulo:"Briefing externo",status:"em_andamento"}];
    mocks.read.mockImplementation(async (resource)=>snapshot[resource]);
    mocks.manualWrite.mockResolvedValue({success:true,data:{...snapshot.Tarefa[0],status:"concluida",concluida:true,status_manual_ativo:true}});
    const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
    const {container}=page(client,"/?ciclo=cycle-1");
    await waitFor(()=>expect(screen.getByRole("button",{name:/^Concluir$/})).toBeTruthy());
    fireEvent.click(screen.getByRole("button",{name:/^Concluir$/}));
    expect(screen.getByRole("dialog",{name:"Alterar status manualmente"})).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Confirmar status"}));
    await waitFor(()=>expect(mocks.manualWrite).toHaveBeenCalledWith("task-1","concluida",{deferProductionSync:true}));
    await waitFor(()=>expect(container.querySelector(".os-task-group-header").textContent).toContain("1/1 concluídas"));
    expect(mocks.write).not.toHaveBeenCalled();
  });
});

describe("salvar tarefa pendente original na implantação nativa", () => {
  it("mantém o formulário, reenvia o mesmo comando e omite o comentário IA vazio", async () => {
    mocks.canEdit = true;
    mocks.params.nativeSession = true;
    const snapshot = data();
    snapshot.Projeto = [{ id: "project", nome_projeto: "Projeto QA", cliente_id: "client-1" }];
    mocks.read.mockImplementation(async (resource) => snapshot[resource]);
    mocks.write.mockResolvedValueOnce({ success: false, error: Object.assign(new Error("Confirmação perdida"), { status: 503 }) });
    mocks.write.mockResolvedValueOnce({ success: true, data: { id: "task-created", titulo: "Teste retentativa" } });
    page(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    fireEvent.click(await screen.findByRole("button", { name: "Nova tarefa" }));
    const project = await screen.findByLabelText("Projeto One-Demand");
    await waitFor(() => expect(project.querySelector('option[value="project"]')).toBeTruthy());
    fireEvent.change(project, { target: { value: "project" } });
    fireEvent.change(screen.getByLabelText("Título *"), { target: { value: "Teste retentativa" } });
    fireEvent.change(screen.getByLabelText("Prazo *"), { target: { value: "2026-12-22" } });
    fireEvent.click(screen.getByRole("button", { name: "Responsável operacional *" }));
    const save = screen.getByRole("button", { name: "Salvar tarefa" });
    expect(save instanceof HTMLButtonElement && !save.disabled).toBe(true);
    fireEvent.click(save);
    await waitFor(() => {
      const button = screen.getByRole("button", { name: "Salvar tarefa" });
      expect(button instanceof HTMLButtonElement && !button.disabled).toBe(true);
    });
    const title = screen.getByLabelText("Título *");
    expect(title instanceof HTMLInputElement && title.value).toBe("Teste retentativa");
    fireEvent.click(screen.getByRole("button", { name: "Salvar tarefa" }));
    await waitFor(() => expect(mocks.write).toHaveBeenCalledTimes(2));
    expect(mocks.write.mock.calls[0][0]).not.toHaveProperty("comentario_ia");
    expect(mocks.write.mock.calls[0][1]?.nativeTaskCommand?.commandId).toMatch(/^[a-f0-9-]{36}$/);
    expect(mocks.write.mock.calls[1]).toEqual(mocks.write.mock.calls[0]);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Salvar tarefa" })).toBeNull());
  });
});

describe("contexto nativo Projeto → Nova tarefa", () => {
  function projectSnapshot(overrides = {}) {
    const snapshot = data();
    snapshot.Cliente = [{ id: "client-1", nome: "Cliente teste", empresa_id: "tenant" }];
    snapshot.Projeto = [
      { id: "project", nome_projeto: "Projeto QA", cliente_id: "client-1", empresa_id: "tenant", status: "em_andamento", arquivado: false, ...overrides },
      { id: "other", nome_projeto: "Outro projeto", cliente_id: "client-1", empresa_id: "tenant", status: "planejamento", arquivado: false },
    ];
    return snapshot;
  }

  it("abre pelo projeto filtrado com o cliente canônico e grava só o vínculo escolhido", async () => {
    mocks.canEdit = true;
    mocks.params.nativeSession = true;
    const snapshot = projectSnapshot();
    mocks.read.mockImplementation(async resource => snapshot[resource]);
    mocks.write.mockResolvedValue({ success: true, data: { id: "task-new", titulo: "Revisar briefing manual", projeto_id: "project", cliente_id: "client-1" } });
    page(new QueryClient({ defaultOptions: { queries: { retry: false } } }), "/os/tarefas?projeto=project");
    const add = await screen.findByRole("button", { name: "Nova tarefa" });
    await waitFor(() => expect(add instanceof HTMLButtonElement && !add.disabled).toBe(true));
    fireEvent.click(add);
    const project = await screen.findByLabelText("Projeto One-Demand");
    const client = screen.getByLabelText("Cliente");
    const cycle = screen.getByLabelText("Ciclo / período");
    for (const [control, value] of [[project, "project"], [client, "client-1"], [cycle, ""]]) {
      expect(control instanceof HTMLSelectElement && control.value).toBe(value);
      expect(control instanceof HTMLSelectElement && control.disabled).toBe(true);
    }
    fireEvent.change(screen.getByLabelText("Título *"), { target: { value: "Revisar briefing manual" } });
    fireEvent.change(screen.getByLabelText("Prazo *"), { target: { value: "2026-12-22" } });
    fireEvent.click(screen.getByRole("button", { name: "Responsável operacional *" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar tarefa" }));
    await waitFor(() => expect(mocks.write).toHaveBeenCalledTimes(1));
    expect(mocks.write).toHaveBeenCalledWith(expect.objectContaining({
      projeto_id: "project", cliente_id: "client-1", ciclo_mensal_id: "", status: "pendente", responsavel_id: "profile",
    }), { nativeTaskCommand: { commandId: expect.any(String), empresaId: "tenant", profileId: "profile" } });
  });

  it.each([
    { empresa_id: "another-tenant" }, { arquivado: true }, { status: "concluido" }, { cliente_id: "unknown-client" },
  ])("não oferece gravação no contexto inválido: %j", async overrides => {
    mocks.canEdit = true;
    mocks.params.nativeSession = true;
    const snapshot = projectSnapshot(overrides);
    mocks.read.mockImplementation(async resource => snapshot[resource]);
    page(new QueryClient({ defaultOptions: { queries: { retry: false } } }), "/os/tarefas?projeto=project");
    await screen.findByText("Não foi possível confirmar um projeto ativo e seu cliente nesta empresa. Limpe o filtro para continuar.");
    const add = screen.getByRole("button", { name: "Nova tarefa" });
    expect(add instanceof HTMLButtonElement && add.disabled).toBe(true);
    fireEvent.click(add);
    expect(screen.queryByRole("button", { name: "Salvar tarefa" })).toBeNull();
    expect(mocks.write).not.toHaveBeenCalled();
  });
});
