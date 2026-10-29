import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createNewConversa: vi.fn(),
  getConversaById: vi.fn(),
  getOrCreateConversa: vi.fn(),
  loadMessages: vi.fn(),
  findPendingPortalScriptInCycle: vi.fn(),
  listByCycle: vi.fn(),
  getRecord: vi.fn(),
  ciclos: [{ id: "ciclo-1", nome_ciclo: "Março", cliente_id: "cliente-1", briefing_mensal: "Briefing registrado para o mês", pautas_mes: "1. Pauta A\n2. Pauta B\n3. Pauta C" }],
  tarefas: [],
  pecas: [{ id: "peca-1", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", nome_peca: "Reel 06" }],
}));

vi.mock("@/features/os/roteiros/roteiroGenerationHistory", () => ({
  findPendingPortalScriptInCycle: mocks.findPendingPortalScriptInCycle,
}));
vi.mock("@/features/os/roteiros/conversaIAService", () => ({
  createNewConversa: mocks.createNewConversa,
  getConversaById: mocks.getConversaById,
  getOrCreateConversa: mocks.getOrCreateConversa,
  loadMessages: mocks.loadMessages,
}));
vi.mock("@/hooks/next-os/useNextOS", () => ({
  useClientes: () => ({ data: [{ id: "cliente-1", nome: "Cliente" }] }),
  useCiclosMensais: () => ({ data: mocks.ciclos }),
  usePecas: () => ({ data: mocks.pecas }),
  useTarefas: () => ({ data: mocks.tarefas }),
}));
vi.mock("@/services/access/access.service", () => ({
  authorizedDataService: { getRecord: mocks.getRecord },
}));
vi.mock("@/services/ia/roteiro-geracao.service", () => ({
  roteiroGeracaoService: { listByCycle: mocks.listByCycle },
}));
vi.mock("@/features/os/roteiros/RoteiroIAChat", () => ({
  RoteiroIAChat: ({ activeConversaId, clienteId, cicloId, pecaId, monthlyGenerationRequest, conversationError }) => (
    <div>
      <div data-testid="roteiro-chat">{[activeConversaId, clienteId, cicloId, pecaId].map((value) => value || "vazio").join("|")}</div>
      <div data-testid="monthly-request">{monthlyGenerationRequest?.prompt || ""}</div>
      <div data-testid="conversation-error">{conversationError || ""}</div>
      <textarea className="os-ai-composer-input" aria-label="Mensagem de roteiro" />
    </div>
  ),
}));
vi.mock("@/features/os/roteiros/ConversasSidebar", () => ({
  ConversasSidebar: ({ onNewChat, onSelect }) => (
    <div>
      <button type="button" onClick={onNewChat}>Novo chat lateral</button>
      <button type="button" onClick={() => onSelect("conversa-avulsa")}>Abrir conversa avulsa</button>
    </div>
  ),
}));
vi.mock("@/components/os/MobileChatDrawer", () => ({ MobileChatDrawer: () => null }));
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return {
    ...actual,
    useSearchParams: () => [new URLSearchParams(window.location.search), vi.fn()],
  };
});

import OSRoteiros from "./OSRoteiros";

describe("OSRoteiros", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.findPendingPortalScriptInCycle.mockResolvedValue(null);
    mocks.listByCycle.mockResolvedValue([]);
    mocks.getRecord.mockResolvedValue(null);
    mocks.loadMessages.mockResolvedValue([]);
    mocks.ciclos = [{ id: "ciclo-1", nome_ciclo: "Março", cliente_id: "cliente-1", briefing_mensal: "Briefing registrado para o mês", pautas_mes: "1. Pauta A\n2. Pauta B\n3. Pauta C" }];
    mocks.tarefas = [];
    mocks.pecas = [{ id: "peca-1", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", nome_peca: "Reel 06" }];
    window.history.replaceState({}, "", "/os/roteiros");
    window.localStorage.clear();
    mocks.createNewConversa.mockImplementation(async (_tipo, context = {}) => ({
      id: "conversa-nova",
      cliente_id: context.clienteId || "",
      ciclo_mensal_id: context.cicloId || "",
      peca_conteudo_id: context.pecaId || "",
    }));
    mocks.getConversaById.mockResolvedValue({
      id: "conversa-avulsa",
      cliente_id: "",
      ciclo_mensal_id: "",
      peca_conteudo_id: "",
    });
    mocks.getOrCreateConversa.mockImplementation(async (context = {}) => ({
      id: context.pecaId ? "conversa-peca" : "conversa-ciclo",
      cliente_id: context.clienteId || "",
      ciclo_mensal_id: context.cicloId || "",
      peca_conteudo_id: context.pecaId || "",
    }));
  });

  it("não monta o histórico desktop oculto no iPhone", () => {
    const previous = window.matchMedia;
    Object.defineProperty(window, "matchMedia", { configurable: true, writable: true,
      value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
    try {
      render(<OSRoteiros />);
      expect(screen.queryByRole("button", { name: "Novo chat lateral" })).toBeNull();
      expect(screen.getByRole("button", { name: "Abrir histórico" })).toBeTruthy();
    } finally { window.matchMedia = previous; }
  });

  it("recupera o briefing do ciclo quando a listagem não trouxe os dados", async () => {
    window.history.replaceState({}, "", "/os/roteiros?cliente=cliente-1&ciclo=ciclo-1");
    mocks.ciclos = [];
    mocks.tarefas = [{ ciclo_mensal_id: "ciclo-1", tipo: "roteiro", titulo: "Criar roteiros dos 8 vídeos" }];
    mocks.pecas = [];
    mocks.getRecord.mockResolvedValue({
      id: "ciclo-1", cliente_id: "cliente-1", mes_referencia: "2026-10",
      briefing_mensal: "Campanha de aniversário da loja preservada",
      pautas_mes: "1. Aniversário da loja\n2. Câmera\n3. Bateria\n4. Garantia\n5. Android\n6. Mimos\n7. Upgrade",
    });
    render(<OSRoteiros />);
    await waitFor(() => expect(mocks.getRecord).toHaveBeenCalledWith("CicloMensal", "ciclo-1"));
    fireEvent.click(await screen.findByRole("button", { name: "Ver contexto do ciclo" }));
    expect(await screen.findByText(/Campanha de aniversário da loja preservada/)).toBeTruthy();
    expect(screen.queryByText("Sem briefing")).toBeNull();
    expect(/** @type {HTMLButtonElement} */ (screen.getByRole("button", { name: "Gerar 8 roteiros do mês" })).disabled).toBe(false);
  });

  it("Novo chat cria e abre imediatamente uma conversa sem seletor", async () => {
    render(<OSRoteiros />);

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Novo chat lateral" })); });

    expect(mocks.createNewConversa).toHaveBeenCalledWith("roteiro", { clienteId: "", cicloId: "", pecaId: "" });
    expect(screen.queryByText(/Cliente obrigatório/i)).toBeNull();
    expect(screen.getByTestId("roteiro-chat").textContent).toBe("conversa-nova|vazio|vazio|vazio");
  });

  it("abre conversa avulsa existente sem solicitar associação", async () => {
    render(<OSRoteiros />);

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Abrir conversa avulsa" })); });

    expect(mocks.getConversaById).toHaveBeenCalledWith("conversa-avulsa");
    expect(mocks.createNewConversa).not.toHaveBeenCalled();
    expect(screen.getByTestId("roteiro-chat").textContent).toBe("conversa-avulsa|vazio|vazio|vazio");
  });

  it("abre diretamente a conversa informada na URL do ciclo", async () => {
    window.history.replaceState({}, "", "/os/roteiros?conversa=conversa-ciclo");
    mocks.getConversaById.mockResolvedValueOnce({
      id: "conversa-ciclo",
      cliente_id: "cliente-1",
      ciclo_mensal_id: "ciclo-1",
      peca_conteudo_id: "",
    });

    render(<OSRoteiros />);

    expect(screen.getByTestId("roteiro-chat").textContent).toBe("conversa-ciclo|vazio|vazio|vazio");
  });

  it("abre pela tarefa o chat existente com cliente/ciclo sem consultar ou criar uma conversa diferente", async () => {
    window.history.replaceState({}, "", "/os/roteiros?cliente=cliente-1&ciclo=ciclo-1&conversa=chat-existente");
    mocks.getConversaById.mockResolvedValueOnce({
      id: "chat-existente", tipo: "roteiro", status: "ativa",
      cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "",
    });
    render(<OSRoteiros />);

    expect(screen.getByTestId("roteiro-chat").textContent)
      .toBe("chat-existente|cliente-1|ciclo-1|vazio");
    expect(mocks.getOrCreateConversa).not.toHaveBeenCalled();
  });

  it("não anuncia quatro roteiros pendentes quando o histórico está temporariamente indisponível", async () => {
    window.history.replaceState({}, "", "/os/roteiros?cliente=cliente-1&ciclo=ciclo-1");
    mocks.pecas = [];
    mocks.tarefas = [{ ciclo_mensal_id: "ciclo-1", tipo: "roteiro", titulo: "Criar roteiros dos 4 vídeos" }];
    mocks.listByCycle.mockRejectedValueOnce(new Error("Falha temporária na consulta"))
      .mockResolvedValue([{ id: "geracao-1", ciclo_mensal_id: "ciclo-1", quantidade_roteiros: 4 }]);

    render(<OSRoteiros />);

    expect(await screen.findByText(/contagem indisponível/)).toBeTruthy();
    expect(screen.queryByText(/0 gerados · 4 pendentes/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByText(/4 gerados · 0 pendentes/)).toBeTruthy();
  });

  it("abre roteiro individual pela URL somente como exceção do pacote", async () => {
    window.history.replaceState({}, "", "/os/roteiros?cliente=cliente-1&ciclo=ciclo-1&peca=peca-1");

    render(<OSRoteiros />);

    await waitFor(() => expect(mocks.getOrCreateConversa).toHaveBeenCalledWith({
      clienteId: "cliente-1",
      cicloId: "ciclo-1",
      pecaId: "peca-1",
    }));
    expect(screen.getByTestId("roteiro-chat").textContent).toBe("conversa-peca|cliente-1|ciclo-1|peca-1");
  });

  it("abre a conversa que recebeu o pedido de ajuste do portal no mesmo ciclo", async () => {
    window.history.replaceState({}, "", "/os/roteiros?cliente=cliente-1&ciclo=ciclo-1");
    mocks.findPendingPortalScriptInCycle.mockResolvedValueOnce({ conversa_id: "conversa-ajuste" });
    mocks.getConversaById.mockResolvedValueOnce({
      id: "conversa-ajuste", tipo: "roteiro", status: "ativa",
      cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "",
    });

    render(<OSRoteiros />);
    await waitFor(() => expect(screen.getByTestId("roteiro-chat").textContent)
      .toBe("conversa-ajuste|cliente-1|ciclo-1|vazio"));

    expect(mocks.findPendingPortalScriptInCycle).toHaveBeenCalledWith("ciclo-1", "");
    expect(mocks.getOrCreateConversa).not.toHaveBeenCalled();
  });

  it("não abre uma conversa de outro ciclo mesmo que a geração sugira esse id", async () => {
    window.history.replaceState({}, "", "/os/roteiros?cliente=cliente-1&ciclo=ciclo-1");
    mocks.findPendingPortalScriptInCycle.mockResolvedValueOnce({ conversa_id: "conversa-errada" });
    mocks.getConversaById.mockResolvedValueOnce({
      id: "conversa-errada", tipo: "roteiro", status: "ativa",
      cliente_id: "cliente-1", ciclo_mensal_id: "outro-ciclo", peca_conteudo_id: "",
    });

    render(<OSRoteiros />);
    await waitFor(() => expect(screen.getByTestId("roteiro-chat").textContent)
      .toBe("conversa-ciclo|cliente-1|ciclo-1|vazio"));
    expect(mocks.getOrCreateConversa).toHaveBeenCalledWith({
      clienteId: "cliente-1", cicloId: "ciclo-1", pecaId: "",
    });
  });

  it("mostra briefing e cria somente os roteiros ainda pendentes em um novo chat do mesmo ciclo", async () => {
    window.history.replaceState({}, "", "/os/roteiros?cliente=cliente-1&ciclo=ciclo-1");
    mocks.pecas = [
      { id: "p1", ciclo_mensal_id: "ciclo-1", cliente_id: "cliente-1", nome_peca: "Reel 01", tipo_de_peca: "reels", ordem_da_peca: 1, publicado: true },
      { id: "p2", ciclo_mensal_id: "ciclo-1", cliente_id: "cliente-1", nome_peca: "Reel 02", tipo_de_peca: "reels", ordem_da_peca: 2 },
      { id: "p3", ciclo_mensal_id: "ciclo-1", cliente_id: "cliente-1", nome_peca: "Reel 03", tipo_de_peca: "reels", ordem_da_peca: 3 },
      { id: "p4", ciclo_mensal_id: "ciclo-1", cliente_id: "cliente-1", nome_peca: "Reel 04", tipo_de_peca: "reels", ordem_da_peca: 4, status_roteiro: "gerado" },
    ];

    render(<OSRoteiros />);
    const button = await screen.findByRole("button", { name: "Gerar 2 roteiros do mês" });
    expect(/** @type {HTMLButtonElement} */ (button).disabled).toBe(false);
    expect(screen.getByText(/2 gerados · 2 pendentes/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Ver contexto do ciclo" }));
    expect(screen.getByText("Briefing registrado para o mês")).toBeTruthy();
    expect(screen.getByText(/Pauta A/)).toBeTruthy();
    expect(screen.getByText("Entregáveis ainda sem roteiro (2)")).toBeTruthy();

    fireEvent.click(button);
    await waitFor(() => expect(mocks.createNewConversa).toHaveBeenCalledWith("roteiro", {
      clienteId: "cliente-1", cicloId: "ciclo-1", pecaId: "",
    }));
    await waitFor(() => expect(screen.getByTestId("roteiro-chat").textContent)
      .toBe("conversa-nova|cliente-1|ciclo-1|vazio"));
    expect(screen.getByTestId("monthly-request").textContent).toContain("exatamente 2 roteiros");
    expect(screen.getByTestId("monthly-request").textContent).toContain("Reel 02");
    expect(screen.getByTestId("monthly-request").textContent).toContain("Reel 03");
    expect(screen.getByTestId("monthly-request").textContent).not.toContain("Reel 01");
  });

  it("gera o mês na conversa vazia do mesmo ciclo, sem tentar criar outra", async () => {
    window.history.replaceState({}, "", "/os/roteiros?cliente=cliente-1&ciclo=ciclo-1");
    mocks.pecas = [];
    mocks.tarefas = [{ ciclo_mensal_id: "ciclo-1", tipo: "roteiro", titulo: "Criar roteiros dos 8 vídeos" }];
    mocks.getConversaById.mockImplementation(async (id) => ({
      id, tipo: "roteiro", status: "ativa",
      cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "",
    }));
    render(<OSRoteiros />);
    await waitFor(() => expect(screen.getByTestId("roteiro-chat").textContent).toBe("conversa-ciclo|cliente-1|ciclo-1|vazio"));
    fireEvent.click(screen.getByRole("button", { name: "Gerar 8 roteiros do mês" }));
    await waitFor(() => expect(mocks.loadMessages).toHaveBeenCalledWith("conversa-ciclo"));
    expect(mocks.createNewConversa).not.toHaveBeenCalled();
    expect(screen.getByTestId("monthly-request").textContent).toContain("exatamente 8 roteiros");
  });

  it("protege o histórico existente abrindo conversa nova quando a atual já tem mensagens", async () => {
    window.history.replaceState({}, "", "/os/roteiros?cliente=cliente-1&ciclo=ciclo-1");
    mocks.pecas = [];
    mocks.tarefas = [{ ciclo_mensal_id: "ciclo-1", tipo: "roteiro", titulo: "Criar roteiros dos 8 vídeos" }];
    mocks.getConversaById.mockImplementation(async (id) => ({
      id, tipo: "roteiro", status: "ativa",
      cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "",
    }));
    mocks.loadMessages.mockResolvedValue([{ id: "message-1", role: "user", conteudo: "Pedido anterior" }]);
    render(<OSRoteiros />);
    await waitFor(() => expect(screen.getByTestId("roteiro-chat").textContent).toBe("conversa-ciclo|cliente-1|ciclo-1|vazio"));
    fireEvent.click(screen.getByRole("button", { name: "Gerar 8 roteiros do mês" }));
    await waitFor(() => expect(mocks.createNewConversa).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("monthly-request").textContent).toContain("exatamente 8 roteiros");
  });

  it("não cria conversa após falha ao conferir histórico, protegendo de duplicações", async () => {
    window.history.replaceState({}, "", "/os/roteiros?cliente=cliente-1&ciclo=ciclo-1");
    mocks.pecas = [];
    mocks.tarefas = [{ ciclo_mensal_id: "ciclo-1", tipo: "roteiro", titulo: "Criar roteiros dos 8 vídeos" }];
    mocks.getConversaById.mockImplementation(async (id) => ({
      id, tipo: "roteiro", status: "ativa",
      cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "",
    }));
    mocks.loadMessages.mockRejectedValue(new Error("Falha temporária na consulta"));
    render(<OSRoteiros />);
    await waitFor(() => expect(screen.getByTestId("roteiro-chat").textContent).toBe("conversa-ciclo|cliente-1|ciclo-1|vazio"));
    fireEvent.click(screen.getByRole("button", { name: "Gerar 8 roteiros do mês" }));
    expect(await screen.findByText("Falha temporária na consulta")).toBeTruthy();
    expect(mocks.createNewConversa).not.toHaveBeenCalled();
  });

  it("Tentar novamente repete a geração que falhou sem criar outro chat", async () => {
    window.history.replaceState({}, "", "/os/roteiros?cliente=cliente-1&ciclo=ciclo-1");
    mocks.pecas = [];
    mocks.tarefas = [{ ciclo_mensal_id: "ciclo-1", tipo: "roteiro", titulo: "Criar roteiros dos 8 vídeos" }];
    mocks.getConversaById.mockImplementation(async (id) => ({
      id, tipo: "roteiro", status: "ativa", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "",
    }));
    mocks.loadMessages.mockRejectedValueOnce(new Error("Consulta temporariamente indisponível")).mockResolvedValue([]);
    render(<OSRoteiros />);
    await waitFor(() => expect(screen.getByTestId("roteiro-chat").textContent).toContain("conversa-ciclo"));
    window.history.replaceState({}, "", "/os/roteiros");
    fireEvent.click(screen.getByRole("button", { name: "Gerar 8 roteiros do mês" }));
    expect(await screen.findByText("Consulta temporariamente indisponível")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await waitFor(() => expect(screen.getByTestId("monthly-request").textContent).toContain("exatamente 8 roteiros"));
    expect(mocks.createNewConversa).not.toHaveBeenCalled();
  });

  it("recupera a conversa existente ao gerar após falha na abertura do ciclo", async () => {
    window.history.replaceState({}, "", "/os/roteiros?cliente=cliente-1&ciclo=ciclo-1");
    mocks.pecas = [];
    mocks.tarefas = [{ ciclo_mensal_id: "ciclo-1", tipo: "roteiro", titulo: "Criar roteiros dos 8 vídeos" }];
    mocks.getOrCreateConversa.mockRejectedValueOnce(new Error("Falha ao abrir conversa")).mockResolvedValue({
      id: "chat-recuperado", tipo: "roteiro", status: "ativa", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "",
    });
    render(<OSRoteiros />);
    await waitFor(() => expect(screen.getByTestId("conversation-error").textContent).toBe("Falha ao abrir conversa"));
    fireEvent.click(screen.getByRole("button", { name: "Gerar 8 roteiros do mês" }));
    await waitFor(() => expect(screen.getByTestId("monthly-request").textContent).toContain("exatamente 8 roteiros"));
    expect(mocks.loadMessages).toHaveBeenCalledWith("chat-recuperado");
    expect(mocks.createNewConversa).not.toHaveBeenCalled();
  });

  it("impede nova geração quando a tarefa de quatro já tem quatro roteiros registrados", async () => {
    window.history.replaceState({}, "", "/os/roteiros?cliente=cliente-1&ciclo=ciclo-1");
    mocks.pecas = [];
    mocks.tarefas = [{ ciclo_mensal_id: "ciclo-1", tipo: "roteiro", titulo: "Criar roteiros dos 4 vídeos no Roteiros IA" }];
    mocks.listByCycle.mockResolvedValue([{ id: "gen1", ciclo_mensal_id: "ciclo-1", quantidade_roteiros: 4 }]);

    render(<OSRoteiros />);
    const button = await screen.findByRole("button", { name: "Conversar e ajustar" });
    expect(screen.queryByRole("button", { name: "Gerar 0 roteiros do mês" })).toBeNull();
    expect(await screen.findByText(/4 roteiros gerados/)).toBeTruthy();
    fireEvent.click(button);
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Mensagem de roteiro" }));
    expect(mocks.createNewConversa).not.toHaveBeenCalled();
  });

  it("preserva o vínculo de cliente e ciclo ao escolher Novo chat", async () => {
    window.history.replaceState({}, "", "/os/roteiros?cliente=cliente-1&ciclo=ciclo-1");
    render(<OSRoteiros />);
    await waitFor(() => expect(screen.getByTestId("roteiro-chat").textContent)
      .toBe("conversa-ciclo|cliente-1|ciclo-1|vazio"));

    fireEvent.click(screen.getByRole("button", { name: "Novo chat lateral" }));
    await waitFor(() => expect(mocks.createNewConversa).toHaveBeenCalledWith("roteiro", {
      clienteId: "cliente-1", cicloId: "ciclo-1", pecaId: "",
    }));
    await waitFor(() => expect(screen.getByTestId("roteiro-chat").textContent)
      .toBe("conversa-nova|cliente-1|ciclo-1|vazio"));
  });

  it("recarrega o histórico ao clicar novamente na conversa já ativa", async () => {
    render(<OSRoteiros />);
    const button = screen.getByRole("button", { name: "Abrir conversa avulsa" });

    await act(async () => { fireEvent.click(button); });
    await act(async () => { fireEvent.click(button); });

    expect(mocks.getConversaById).toHaveBeenCalledTimes(2);
    expect(mocks.getConversaById).toHaveBeenNthCalledWith(2, "conversa-avulsa");
  });
});