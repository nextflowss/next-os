import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  associateConversaContext: vi.fn(),
  createNewConversa: vi.fn(),
  getConversaById: vi.fn(),
  getOrCreateConversa: vi.fn(),
  getHealth: vi.fn(),
  loadMessages: vi.fn(),
  onConversaChange: vi.fn(),
  saveMessage: vi.fn(),
  updateConversa: vi.fn(),
  sendMessageToAgent: vi.fn(),
  parseAgentResponse: vi.fn(),
  parseRoteirosFromText: vi.fn(),
  buildRoteiroPackagePdf: vi.fn(),
  saveRoteiroPdf: vi.fn(),
  ensureDriveStructure: vi.fn(),
  listRoteiroGenerationsByConversation: vi.fn(),
  registerRoteiroGeneration: vi.fn(),
  registerLatestRoteiroRevision: vi.fn(),
  associateRoteiroGenerationContext: vi.fn(),
  linkLatestRoteiroGenerationPdf: vi.fn(),
  sincronizarTitulosRoteiroDoCiclo: vi.fn(),
  vincularPdfProducaoRoteiroAoPacote: vi.fn(),
}));

vi.mock("./roteiroAgent", () => ({
  sendMessageToAgent: mocks.sendMessageToAgent, parseAgentResponse: mocks.parseAgentResponse, getSavedRoteiros: vi.fn(),
  saveRoteiros: vi.fn(), clearRoteiros: vi.fn(),
}));
vi.mock("./exportRoteirosPDF", () => ({
  exportPDFCliente: vi.fn(),
  exportPDFVideomaker: vi.fn(),
  buildRoteiroPackagePdf: mocks.buildRoteiroPackagePdf,
  parseRoteirosFromText: mocks.parseRoteirosFromText,
}));
vi.mock("@/services/ai/nextosAIClient", () => ({ getNextosAIHealth: mocks.getHealth }));
vi.mock("@/commands/producao/peca.commands", () => ({ salvarRoteirosGeradosPeca: vi.fn(), sincronizarTitulosRoteiroDoCiclo: mocks.sincronizarTitulosRoteiroDoCiclo, vincularPdfProducaoRoteiroAoPacote: mocks.vincularPdfProducaoRoteiroAoPacote }));
vi.mock("./RoteiroCard", () => ({
  IdeiaCard: () => null, printRoteiroCliente: vi.fn(), printRoteiroVideomaker: vi.fn(),
}));
vi.mock("./conversaIAService", () => ({
  associateConversaContext: mocks.associateConversaContext,
  createNewConversa: mocks.createNewConversa,
  downloadConversationText: vi.fn(),
  getConversaById: mocks.getConversaById,
  getOrCreateConversa: mocks.getOrCreateConversa,
  loadMessages: mocks.loadMessages,
  makeConversationTitle: vi.fn(),
  saveMessage: mocks.saveMessage,
  updateConversa: mocks.updateConversa,
  archiveAndNew: vi.fn(),
}));
vi.mock("./MessageActions", () => ({ default: () => null }));
vi.mock("@/services/core/command-result", () => ({ unwrapCommandResult: (value) => value }));
vi.mock("@/components/os/AudioTranscriptionButton", () => ({ AudioTranscriptionButton: ({ disabled }) => <button disabled={disabled}>Áudio</button> }));
vi.mock("@/components/os/AIMessageContent", () => ({ AIMessageContent: ({ content }) => <span>{content}</span> }));
vi.mock("@/services/ai/aiResponse", () => ({ normalizeAIContent: (value) => String(value ?? "") }));
vi.mock("@/hooks/next-os/useNextOS", () => ({
  useClientes: () => ({ data: [{ id: "cliente-1", nome: "Cliente" }] }),
  useCiclosMensais: () => ({ data: [{ id: "ciclo-1", cliente_id: "cliente-1", nome_ciclo: "Março" }] }),
  usePecas: () => ({ data: [{ id: "peca-1", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", nome_peca: "Vídeo 01", tipo_de_peca: "reels", status_da_peca: "producao" }] }),
  useEnsureDriveStructureMutation: () => ({ mutateAsync: mocks.ensureDriveStructure }),
}));
vi.mock("@/services/drive/drive.service", () => ({ driveService: { saveRoteiroPdf: mocks.saveRoteiroPdf } }));
vi.mock("./roteiroGenerationHistory", () => ({
  listRoteiroGenerationsByConversation: mocks.listRoteiroGenerationsByConversation,
  registerRoteiroGeneration: mocks.registerRoteiroGeneration,
  registerLatestRoteiroRevision: mocks.registerLatestRoteiroRevision,
  associateRoteiroGenerationContext: mocks.associateRoteiroGenerationContext,
  linkLatestRoteiroGenerationPdf: mocks.linkLatestRoteiroGenerationPdf,
  totalRoteirosFromGenerations: (rows = []) => rows.reduce((sum, row) => sum + Number(row?.quantidade_roteiros || 0), 0),
}));

import { RoteiroIAChat } from "./RoteiroIAChat";
import { makePackageApprovalMarker } from "./roteiroPackage";

describe("RoteiroIAChat com contexto opcional", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getHealth.mockResolvedValue({ openai_configured: true });
    mocks.loadMessages.mockResolvedValue([]);
    mocks.getConversaById.mockResolvedValue({ id: "conversa-avulsa", cliente_id: "", ciclo_mensal_id: "", peca_conteudo_id: "" });
    mocks.createNewConversa.mockImplementation(async (_tipo, context = {}) => ({ id: context?.pecaId ? "conversa-nova-peca" : "conversa-nova", cliente_id: context?.clienteId || "", ciclo_mensal_id: context?.cicloId || "", peca_conteudo_id: context?.pecaId || "" }));
    mocks.getOrCreateConversa.mockImplementation(async (context = {}) => (
      context?.pecaId
        ? { id: "conversa-peca", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "peca-1" }
        : { id: "conversa-avulsa", cliente_id: "", ciclo_mensal_id: "", peca_conteudo_id: "" }
    ));
    mocks.saveMessage.mockResolvedValue({ id: "mensagem-revisao" });
    mocks.updateConversa.mockResolvedValue({ id: "conversa-avulsa", possui_roteiros: true, quantidade_roteiros: 1 });
    mocks.sendMessageToAgent.mockReset().mockResolvedValue("Resposta simples");
    mocks.parseAgentResponse.mockReset().mockImplementation((content) => ({ type: "text", data: content }));
    mocks.parseRoteirosFromText.mockReset().mockImplementation((text) => String(text).includes("Take 1") ? [{ takes: [{}], formato: "Reels", duracao_alvo: "Até 40s" }] : []);
    mocks.associateConversaContext.mockImplementation(async (id, context) => ({
      id,
      cliente_id: context.clienteId,
      ciclo_mensal_id: context.cicloId,
      peca_conteudo_id: context.pecaId,
    }));
    mocks.listRoteiroGenerationsByConversation.mockResolvedValue([]);
    mocks.registerRoteiroGeneration.mockImplementation(async ({ quantidade, videos = [] }) => {
      const generation = { id: "geracao-nova", numero_geracao: 1, quantidade_roteiros: quantidade, titulos: videos.map((video) => video?.titulo || "").filter(Boolean) };
      return { generation, generations: [generation], total: quantidade, created: true };
    });
    mocks.registerLatestRoteiroRevision.mockResolvedValue({ generation: null, generations: [] });
    mocks.associateRoteiroGenerationContext.mockResolvedValue([]);
    mocks.linkLatestRoteiroGenerationPdf.mockResolvedValue({ generation: null, generations: [] });
    mocks.sincronizarTitulosRoteiroDoCiclo.mockResolvedValue({ linked: 1, updated: 1 });
    mocks.vincularPdfProducaoRoteiroAoPacote.mockResolvedValue({ updated: 1 });
    mocks.ensureDriveStructure.mockResolvedValue({ alreadyExisted: true });
    mocks.buildRoteiroPackagePdf.mockImplementation(async (_text, _client, _canal, _options, fileRole) => ({
      blob: new Blob(["%PDF-1.7 sample"], { type: "application/pdf" }),
      fileName: `Roteiros-${fileRole}.pdf`, fileRole,
    }));
    mocks.saveRoteiroPdf.mockImplementation(async ({ fileRole }) => ({
      fileId: `drive-${fileRole}`, webViewLink: `https://drive.google.com/file/d/${fileRole}/view`,
      savedAt: "2026-10-15T12:00:00Z", fileRole,
    }));
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
  });

  it("não consulta health enquanto o pai ainda está abrindo o chat do ciclo", async () => {
    render(<RoteiroIAChat conversationPending clienteId="cliente-1" cicloId="ciclo-1" showHeader={false} />);
    await waitFor(() => expect(screen.getByPlaceholderText("Carregando...")).toBeTruthy());
    expect(mocks.getHealth).not.toHaveBeenCalled();
    expect(mocks.getOrCreateConversa).not.toHaveBeenCalled();
  });

  it("espera o histórico antes de consultar a conexão com a IA", async () => {
    let resolveHistory;
    mocks.loadMessages.mockImplementationOnce(() => new Promise((resolve) => { resolveHistory = resolve; }));
    render(<RoteiroIAChat activeConversaId="conversa-avulsa" showHeader={false} />);
    await waitFor(() => expect(mocks.loadMessages).toHaveBeenCalled());
    expect(mocks.getHealth).not.toHaveBeenCalled();
    resolveHistory([]);
    await waitFor(() => expect(mocks.getHealth).toHaveBeenCalledTimes(1));
  });

  it("mostra falha de abertura em vez de carregamento infinito sem iniciar outra conversa", async () => {
    render(<RoteiroIAChat conversationPending conversationError="Falha ao abrir conversa" clienteId="cliente-1" cicloId="ciclo-1" showHeader={false} />);
    expect(await screen.findByPlaceholderText("Tente novamente")).toBeTruthy();
    expect(screen.queryByPlaceholderText("Carregando...")).toBeNull();
    expect(mocks.getOrCreateConversa).not.toHaveBeenCalled();
    expect(mocks.sendMessageToAgent).not.toHaveBeenCalled();
  });

  it("mantém o campo de mensagem habilitado em conversa avulsa", async () => {
    render(<RoteiroIAChat activeConversaId="conversa-avulsa" showHeader={false} />);

    const input = await screen.findByPlaceholderText("Mensagem...");
    expect(input.disabled).toBe(false);
    expect(screen.getByText(/Conversa avulsa · vincule cliente e ciclo apenas ao salvar no Drive/i)).toBeTruthy();
  });

  it("falha do health nao finge que a chave sumiu nem bloqueia um chat ja carregado", async () => {
    mocks.getHealth.mockRejectedValue(new Error("Network Error"));
    render(<RoteiroIAChat activeConversaId="conversa-avulsa" showHeader={false} />);
    expect(await screen.findByText(/Isso não significa que a chave esteja ausente/)).toBeTruthy();
    const input = await screen.findByPlaceholderText("Mensagem...");
    expect(input.disabled).toBe(false);
    expect(screen.queryByText("A chave OpenAI não está configurada.")).toBeNull();
  });

  it("mantém o mesmo chat após falha temporária e permite recarregar o histórico sem duplicar", async () => {
    mocks.getConversaById
      .mockRejectedValueOnce(Object.assign(new Error("Erro temporário"), { status: 503 }))
      .mockResolvedValue({
        id: "conversa-ciclo", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "",
      });
    mocks.loadMessages.mockResolvedValueOnce([
      { role: "assistant", conteudo: "Os quatro roteiros continuam salvos." },
    ]);

    render(<RoteiroIAChat activeConversaId="conversa-ciclo" clienteId="cliente-1" cicloId="ciclo-1" showHeader={false} />);

    const retry = await screen.findByRole("button", { name: "Recarregar conversa" });
    expect(screen.getByPlaceholderText("Tente novamente").disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Enviar mensagem" }).disabled).toBe(true);
    expect(mocks.getOrCreateConversa).not.toHaveBeenCalled();
    fireEvent.click(retry);
    expect(await screen.findByText("Os quatro roteiros continuam salvos.")).toBeTruthy();
    expect(mocks.getConversaById).toHaveBeenCalledTimes(2);
    expect(mocks.getOrCreateConversa).not.toHaveBeenCalled();
  });

  it("recupera automaticamente a mesma conversa apos 429 sem gerar outra nem reenviar roteiro", async () => {
    vi.useFakeTimers();
    try {
      mocks.getConversaById
        .mockRejectedValueOnce(Object.assign(new Error("Limite temporario"), { status: 429 }))
        .mockResolvedValue({
          id: "conversa-ciclo", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "",
        });
      mocks.loadMessages.mockResolvedValue([{ role: "assistant", conteudo: "Historico preservado apos 429" }]);
      render(<RoteiroIAChat activeConversaId="conversa-ciclo" clienteId="cliente-1" cicloId="ciclo-1" showHeader={false} />);
      await act(async () => { await Promise.resolve(); });
      expect(mocks.getConversaById).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(5_100); });
      expect(mocks.getConversaById).toHaveBeenCalledTimes(2);
      expect(screen.getByText("Historico preservado apos 429")).toBeTruthy();
      expect(mocks.getOrCreateConversa).not.toHaveBeenCalled();
      expect(mocks.sendMessageToAgent).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("não confunde o pacote de um cliente/ciclo com outra conversa", async () => {
    mocks.getConversaById.mockResolvedValueOnce({
      id: "conversa-errada", cliente_id: "cliente-1", ciclo_mensal_id: "outro-ciclo", peca_conteudo_id: "",
    });
    render(<RoteiroIAChat activeConversaId="conversa-errada" clienteId="cliente-1" cicloId="ciclo-1" />);
    expect(await screen.findByRole("button", { name: "Recarregar conversa" })).toBeTruthy();
    expect(mocks.getOrCreateConversa).not.toHaveBeenCalled();
    expect(mocks.loadMessages).not.toHaveBeenCalled();
  });

  it("mantém a conversa existente quando falha somente a leitura das mensagens", async () => {
    mocks.loadMessages.mockRejectedValueOnce(new Error("Mensagem temporariamente indisponível"))
      .mockResolvedValueOnce([{ role: "user", conteudo: "Histórico da pauta" }]);
    render(<RoteiroIAChat activeConversaId="conversa-avulsa" showHeader={false} />);
    const retry = await screen.findByRole("button", { name: "Recarregar conversa" });
    fireEvent.click(retry);
    expect(await screen.findByText("Histórico da pauta")).toBeTruthy();
    expect(mocks.getOrCreateConversa).not.toHaveBeenCalled();
  });

  it("carrega e exibe o histórico persistido da conversa selecionada", async () => {
    mocks.loadMessages.mockResolvedValueOnce([
      { role: "user", conteudo: "Mensagem antiga do usuário" },
      { role: "assistant", conteudo: "Resposta antiga do assistente" },
    ]);

    render(<RoteiroIAChat activeConversaId="conversa-avulsa" showHeader={false} />);

    expect(await screen.findByText("Mensagem antiga do usuário")).toBeTruthy();
    expect(screen.getByText("Resposta antiga do assistente")).toBeTruthy();
    expect(mocks.loadMessages).toHaveBeenCalledWith("conversa-avulsa");
  });

  it("abre a tela limpa sem reutilizar nem criar conversa automaticamente", async () => {
    render(<RoteiroIAChat showHeader={false} onConversaChange={mocks.onConversaChange} />);

    const input = await screen.findByPlaceholderText("Mensagem...");
    expect(input.disabled).toBe(false);
    expect(mocks.getOrCreateConversa).not.toHaveBeenCalled();
    expect(mocks.createNewConversa).not.toHaveBeenCalled();
    expect(mocks.onConversaChange).not.toHaveBeenCalled();
  });

  it("associa silenciosamente o contexto conhecido recebido da peça", async () => {
    render(
      <RoteiroIAChat
        activeConversaId="conversa-avulsa"
        clienteId="cliente-1"
        cicloId="ciclo-1"
        pecaId="peca-1"
        onConversaChange={mocks.onConversaChange}
      />,
    );

    await waitFor(() => expect(mocks.associateConversaContext).toHaveBeenCalledWith("conversa-avulsa", {
      clienteId: "cliente-1",
      cicloId: "ciclo-1",
      pecaId: "peca-1",
    }));
    expect(mocks.onConversaChange).toHaveBeenCalledWith("conversa-avulsa", expect.objectContaining({ peca_conteudo_id: "peca-1" }));
    expect(screen.queryByText(/associação é obrigatória/i)).toBeNull();
  });

  it("contexto da peça só cria a nova conversa na primeira mensagem", async () => {
    render(<RoteiroIAChat clienteId="cliente-1" cicloId="ciclo-1" pecaId="peca-1" onConversaChange={mocks.onConversaChange} />);

    const input = await screen.findByPlaceholderText("Mensagem...");
    expect(mocks.getOrCreateConversa).not.toHaveBeenCalled();
    expect(mocks.createNewConversa).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "Crie um roteiro" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));

    await waitFor(() => expect(mocks.createNewConversa).toHaveBeenCalledWith("roteiro", {
      clienteId: "cliente-1",
      cicloId: "ciclo-1",
      pecaId: "peca-1",
    }));
    expect(mocks.associateConversaContext).not.toHaveBeenCalled();
    expect(mocks.onConversaChange).toHaveBeenCalledWith("conversa-nova-peca", expect.objectContaining({ peca_conteudo_id: "peca-1" }));
  });

  it("não transforma um chat do ciclo em chat de peça ao abrir um entregável", async () => {
    mocks.getConversaById.mockResolvedValueOnce({
      id: "conversa-ciclo",
      cliente_id: "cliente-1",
      ciclo_mensal_id: "ciclo-1",
      peca_conteudo_id: "",
    });

    render(
      <RoteiroIAChat
        activeConversaId="conversa-ciclo"
        clienteId="cliente-1"
        cicloId="ciclo-1"
        pecaId="peca-1"
        onConversaChange={mocks.onConversaChange}
      />,
    );

    await waitFor(() => expect(mocks.getOrCreateConversa).toHaveBeenCalledWith({
      clienteId: "cliente-1",
      cicloId: "ciclo-1",
      pecaId: "peca-1",
    }));
    expect(mocks.associateConversaContext).not.toHaveBeenCalledWith(
      "conversa-ciclo",
      expect.objectContaining({ pecaId: "peca-1" }),
    );
    expect(mocks.onConversaChange).toHaveBeenCalledWith(
      "conversa-peca",
      expect.objectContaining({ peca_conteudo_id: "peca-1" }),
    );
  });

  it("descarta textos rejeitados do histórico ao pedir nova versão", async () => {
    mocks.loadMessages.mockResolvedValueOnce([
      { role: "user", conteudo: "Briefing original do sorteio" },
      { role: "assistant", conteudo: "**Vídeo 1**\n**Take 1:** FRASE_REJEITADA" },
    ]);

    render(<RoteiroIAChat activeConversaId="conversa-avulsa" showHeader={false} />);

    const input = await screen.findByPlaceholderText("Mensagem...");
    fireEvent.change(input, { target: { value: "refaz o roteiro, ficou ruim e muito longo" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));

    await waitFor(() => expect(mocks.sendMessageToAgent).toHaveBeenCalled());
    const history = mocks.sendMessageToAgent.mock.calls[0][0];
    expect(history).toHaveLength(1);
    expect(history[0].role).toBe("user");
    expect(history[0].content).toContain("Briefing original do sorteio");
    expect(history[0].content).toContain("refaz o roteiro, ficou ruim e muito longo");
    expect(history[0].content).not.toContain("FRASE_REJEITADA");
    expect(history[0].content).toContain("As versões rejeitadas não devem ser recicladas");
  });

  it("faz uma única chamada mesmo quando a resposta precisa de ajuste", async () => {
    mocks.sendMessageToAgent.mockResolvedValueOnce("ROTEIRO_UNICO");

    render(<RoteiroIAChat activeConversaId="conversa-avulsa" showHeader={false} />);

    const input = await screen.findByPlaceholderText("Mensagem...");
    fireEvent.change(input, { target: { value: "gere 1 roteiro de reels" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));

    await waitFor(() => expect(mocks.sendMessageToAgent).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("ROTEIRO_UNICO")).toBeTruthy();
  });

  it("mantém dois roteiros vinculados na mesma conversa quando a geração retorna dois itens", async () => {
    mocks.sendMessageToAgent.mockResolvedValueOnce("RESPOSTA_COM_DOIS_ROTEIROS");
    mocks.parseAgentResponse.mockReturnValueOnce({
      type: "roteiros",
      data: {
        resumo_briefing: "Briefing",
        ideias: [
          { num: 1, titulo: "Roteiro 1" },
          { num: 2, titulo: "Roteiro 2" },
        ],
      },
    });

    render(<RoteiroIAChat activeConversaId="conversa-avulsa" showHeader={false} />);

    const input = await screen.findByPlaceholderText("Mensagem...");
    fireEvent.change(input, { target: { value: "gere 2 roteiros de reels" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));

    await waitFor(() => expect(mocks.updateConversa).toHaveBeenCalledWith(
      "conversa-avulsa",
      "RESPOSTA_COM_DOIS_ROTEIROS",
      expect.objectContaining({ possui_roteiros: true, quantidade_roteiros: 2 }),
    ));
    expect(mocks.saveMessage).toHaveBeenCalledWith("conversa-avulsa", "assistant", "RESPOSTA_COM_DOIS_ROTEIROS", 2);
  });

  it("soma uma nova geração ao total já existente no mesmo chat", async () => {
    const existing = { id: "g1", numero_geracao: 1, quantidade_roteiros: 2, titulos: ["Antigo 1", "Antigo 2"] };
    mocks.listRoteiroGenerationsByConversation.mockResolvedValueOnce([existing]);
    mocks.registerRoteiroGeneration.mockResolvedValueOnce({
      generation: { id: "g2", numero_geracao: 2, quantidade_roteiros: 3, titulos: ["Novo 1", "Novo 2", "Novo 3"] },
      generations: [existing, { id: "g2", numero_geracao: 2, quantidade_roteiros: 3, titulos: ["Novo 1", "Novo 2", "Novo 3"] }],
      total: 5,
      created: true,
    });
    mocks.sendMessageToAgent.mockResolvedValueOnce("RESPOSTA_COM_TRES_ROTEIROS");
    mocks.parseAgentResponse.mockReturnValueOnce({
      type: "roteiros",
      data: { ideias: [{ titulo: "Novo 1" }, { titulo: "Novo 2" }, { titulo: "Novo 3" }] },
    });

    render(<RoteiroIAChat activeConversaId="conversa-avulsa" showHeader={false} />);
    expect((await screen.findAllByText("2 roteiros")).length).toBeGreaterThan(0);

    const input = screen.getByPlaceholderText("Mensagem...");
    fireEvent.change(input, { target: { value: "gere mais 3 roteiros de reels" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));

    await waitFor(() => expect(mocks.updateConversa).toHaveBeenCalledWith(
      "conversa-avulsa",
      "RESPOSTA_COM_TRES_ROTEIROS",
      expect.objectContaining({ possui_roteiros: true, quantidade_roteiros: 5 }),
    ));
    expect((await screen.findAllByText("5 roteiros")).length).toBeGreaterThan(0);
  });

  it("revisão de roteiro mantém a contagem cumulativa", async () => {
    const existing = { id: "g1", numero_geracao: 1, quantidade_roteiros: 2, revisoes: 0, titulos: ["Roteiro 1", "Roteiro 2"] };
    const revised = { ...existing, revisoes: 1 };
    mocks.listRoteiroGenerationsByConversation.mockResolvedValueOnce([existing]);
    mocks.registerLatestRoteiroRevision.mockResolvedValueOnce({ generation: revised, generations: [revised] });
    mocks.sendMessageToAgent.mockResolvedValueOnce("RESPOSTA_REVISADA");
    mocks.parseAgentResponse.mockReturnValueOnce({
      type: "roteiros",
      data: { ideias: [{ titulo: "Roteiro 1 revisado" }, { titulo: "Roteiro 2 revisado" }] },
    });

    render(<RoteiroIAChat activeConversaId="conversa-avulsa" showHeader={false} />);
    expect((await screen.findAllByText("2 roteiros")).length).toBeGreaterThan(0);

    const input = screen.getByPlaceholderText("Mensagem...");
    fireEvent.change(input, { target: { value: "refaz os dois roteiros, ficaram muito longos" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));

    await waitFor(() => expect(mocks.registerLatestRoteiroRevision).toHaveBeenCalledWith("conversa-avulsa"));
    expect(mocks.registerRoteiroGeneration).not.toHaveBeenCalled();
    expect(mocks.updateConversa).toHaveBeenCalledWith(
      "conversa-avulsa",
      "RESPOSTA_REVISADA",
      expect.objectContaining({ possui_roteiros: true, quantidade_roteiros: 2 }),
    );
  });

  it("aprovação interna salva PDFs sem alterar entregáveis antes do aceite no Portal", async () => {
    mocks.getConversaById.mockResolvedValueOnce({
      id: "conversa-ciclo",
      cliente_id: "cliente-1",
      ciclo_mensal_id: "ciclo-1",
      peca_conteudo_id: "",
      quantidade_roteiros: 0,
    });
    mocks.updateConversa.mockImplementation(async (id, ultimaMensagem, fields = {}) => ({
      id,
      cliente_id: "cliente-1",
      ciclo_mensal_id: "ciclo-1",
      peca_conteudo_id: "",
      ultima_mensagem: ultimaMensagem,
      ...fields,
    }));
    mocks.sendMessageToAgent.mockResolvedValueOnce("PACOTE_UM_ROTEIRO");
    mocks.parseAgentResponse.mockReturnValueOnce({
      type: "roteiros",
      data: {
        resumo_briefing: "Briefing",
        ideias: [{
          num: 1,
          titulo: "Roteiro final",
          formato: "Reels",
          objetivo: "Alcance",
          duracao_alvo: "20s",
          gancho: "Gancho",
          takes: [{ fala: "Fala principal", imagem: "Cena simples" }],
          cta: { fala: "CTA final" },
          legenda: "Legenda pronta",
        }],
      },
    });

    mocks.listRoteiroGenerationsByConversation.mockResolvedValue([{
      id: "geracao-nova", conversa_id: "conversa-ciclo",
      cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1",
      quantidade_roteiros: 1,
    }]);
    render(
      <RoteiroIAChat
        activeConversaId="conversa-ciclo"
        clienteId="cliente-1"
        cicloId="ciclo-1"
        clienteNome="Cliente"
        cicloNome="Março"
        showHeader={false}
      />,
    );

    const input = await screen.findByPlaceholderText("Mensagem...");
    fireEvent.change(input, { target: { value: "gere 1 roteiro restante" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));

    expect(await screen.findByText("Pacote em revisão")).toBeTruthy();
    expect(screen.getByText(/1\/1 roteiros · revise ou aprove/i)).toBeTruthy();
    const adjustButton = screen.getByRole("button", { name: "Ajustar com IA" });
    expect(adjustButton.parentElement?.className).toContain("os-ai-compact-actions");
    expect(adjustButton.parentElement?.className).not.toContain("grid-cols-3");
    fireEvent.click(adjustButton);
    expect(document.activeElement).toBe(input);
    expect(mocks.sincronizarTitulosRoteiroDoCiclo).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Aprovar 1 roteiro" }));

    await waitFor(() => expect(mocks.saveMessage).toHaveBeenCalledWith(
      "conversa-ciclo", "system",
      expect.stringContaining("__NEXTOS_ROTEIRO_PACKAGE_APPROVED__:"),
      expect.any(Number),
    ));
    expect(mocks.saveRoteiroPdf).toHaveBeenCalledTimes(2);
    expect(mocks.saveRoteiroPdf).toHaveBeenNthCalledWith(1, expect.objectContaining({
      clienteId:"cliente-1",cicloId:"ciclo-1",generationId:"geracao-nova",fileRole:"cliente",
    }));
    expect(mocks.saveRoteiroPdf).toHaveBeenNthCalledWith(2, expect.objectContaining({
      clienteId:"cliente-1",cicloId:"ciclo-1",generationId:"geracao-nova",fileRole:"producao",
    }));
    expect(mocks.sincronizarTitulosRoteiroDoCiclo).not.toHaveBeenCalled();
    expect(mocks.vincularPdfProducaoRoteiroAoPacote).not.toHaveBeenCalled();
  });

  it("substitui PDFs antigos mesmo quando salvos após a data da revisão", async () => {
    const videos = [{ num: 1, titulo: "Roteiro antigo aprovado", formato: "Reels", takes: [{ fala: "Cena 1" }] }];
    mocks.getConversaById.mockResolvedValue({
      id: "conversa-ciclo", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "",
    });
    mocks.loadMessages.mockResolvedValue([{role:"assistant",conteudo:"**Vídeo 1**\\n**Take 1:** Cena 1",ordem:1}]);
    mocks.parseRoteirosFromText.mockReturnValue(videos);
    mocks.listRoteiroGenerationsByConversation.mockResolvedValue([{
      id: "geracao-1", conversa_id: "conversa-ciclo",
      cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", quantidade_roteiros: 1,
      gerado_em: "2026-10-15T10:00:00Z", ultima_revisao_em: "2026-10-15T12:00:00Z",
      drive_cliente_pdf_url:"https://drive.google.com/file/d/file-cliente/view",
      drive_cliente_pdf_file_id:"file-cliente",drive_cliente_pdf_saved_at:"2026-10-15T14:00:00Z",
      drive_producao_pdf_url:"https://drive.google.com/file/d/file-producao/view",
      drive_producao_pdf_file_id:"file-producao",drive_producao_pdf_saved_at:"2026-10-15T14:02:00Z",
    }]);
    render(<RoteiroIAChat activeConversaId="conversa-ciclo" clienteId="cliente-1"
      cicloId="ciclo-1" clienteNome="Cliente" showHeader={false} />);
    const button = await screen.findByRole("button", { name:"Aprovar 1 roteiro" });
    fireEvent.click(button);
    await waitFor(() => expect(mocks.saveMessage).toHaveBeenCalledWith(
      "conversa-ciclo","system",expect.stringContaining("__NEXTOS_ROTEIRO_PACKAGE_APPROVED__:"),
      expect.any(Number),
    ));
    expect(mocks.saveRoteiroPdf).toHaveBeenCalledTimes(2);
    expect(mocks.buildRoteiroPackagePdf).toHaveBeenCalledTimes(2);
    expect(mocks.saveRoteiroPdf.mock.calls.map(([args]) => args.replaceExisting)).toEqual([true,true]);
    expect(mocks.saveRoteiroPdf.mock.calls.every(([args]) => /^[a-f0-9]{64}$/.test(args.contentHash))).toBe(true);
    expect(await screen.findByText("Pacote aprovado internamente")).toBeTruthy();
  });

  it("substitui PDF defasado e retoma somente a versão que faltou após falha", async () => {
    const videos = [{ num: 1, titulo: "Roteiro", formato: "Reels", takes: [{ fala: "Cena 1" }] }];
    const generation = {
      id:"geracao-1",conversa_id:"conversa-ciclo",cliente_id:"cliente-1",
      ciclo_mensal_id:"ciclo-1",quantidade_roteiros:1,
      ultima_revisao_em:"2026-10-15T12:00:00Z",gerado_em:"2026-10-15T11:00:00Z",
      drive_cliente_pdf_url:"https://drive.google.com/file/d/original-client/view",
      drive_cliente_pdf_file_id:"original-client",drive_cliente_pdf_saved_at:"2026-10-15T10:00:00Z",
      drive_producao_pdf_url:"https://drive.google.com/file/d/original-production/view",
      drive_producao_pdf_file_id:"original-production",drive_producao_pdf_saved_at:"2026-10-15T10:00:00Z",
    };
    mocks.getConversaById.mockResolvedValue({
      id:"conversa-ciclo",cliente_id:"cliente-1",ciclo_mensal_id:"ciclo-1",peca_conteudo_id:"",
    });
    mocks.loadMessages.mockResolvedValue([{role:"assistant",conteudo:"**Vídeo 1**\\n**Take 1:** Cena 1",ordem:1}]);
    mocks.parseRoteirosFromText.mockReturnValue(videos);
    mocks.listRoteiroGenerationsByConversation.mockImplementation(async()=>[generation]);
    let productionFailed = false;
    mocks.saveRoteiroPdf.mockImplementation(async ({fileRole,contentHash})=>{
      if(fileRole==="producao"&&!productionFailed){
        productionFailed=true;
        throw new Error("Drive temporariamente indisponível");
      }
      const fileId = fileRole==="cliente"?"original-client":"original-production";
      const webViewLink = `https://drive.google.com/file/d/${fileId}/view`;
      Object.assign(generation, {
        [`drive_${fileRole}_pdf_file_id`]:fileId,
        [`drive_${fileRole}_pdf_url`]:webViewLink,
        [`drive_${fileRole}_pdf_saved_at`]:"2026-10-15T13:00:00Z",
        [`drive_${fileRole}_pdf_content_hash`]:contentHash,
      });
      return {fileId,webViewLink,savedAt:"2026-10-15T13:00:00Z"};
    });
    render(<RoteiroIAChat activeConversaId="conversa-ciclo" clienteId="cliente-1"
      cicloId="ciclo-1" clienteNome="Cliente" showHeader={false} />);
    const approve = await screen.findByRole("button", {name:"Aprovar 1 roteiro"});
    fireEvent.click(approve);
    await waitFor(()=>expect(mocks.saveRoteiroPdf).toHaveBeenCalledTimes(2));
    expect(mocks.saveMessage).not.toHaveBeenCalled();
    await waitFor(()=>expect(approve.disabled).toBe(false));
    fireEvent.click(approve);
    await waitFor(()=>expect(mocks.saveMessage).toHaveBeenCalledTimes(1));
    expect(mocks.saveRoteiroPdf.mock.calls.map(([args])=>args.fileRole))
      .toEqual(["cliente","producao","producao"]);
  });

  it("recebe ajuste do Portal, revisa só V2 e não cria outra geração nem envia PDF sem aprovação", async () => {
    const videos = [1, 2, 3].map((num) => ({
      num, titulo: `Vídeo ${num} original`, formato: "Reels", duracao_alvo: "20s",
      takes: [{ fala: `Fala original ${num}`, imagem: "Cena simples" }],
      legenda: `Legenda original ${num}`,
    }));
    const generation = {
      id: "geracao-1", numero_geracao: 1, quantidade_roteiros: 3,
      cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "",
      aprovacao_cliente_status: "ajuste_solicitado",
      aprovacao_cliente_comentario: "[2026-10-08 11:30] Mudar o gancho somente do V2",
      ajuste_cliente_solicitado_em: "2026-10-08T11:30:00Z",
      ultima_revisao_em: "2026-10-07T10:00:00Z",
    };
    mocks.getConversaById.mockResolvedValueOnce({
      id: "conversa-ciclo", tipo: "roteiro", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "",
    });
    mocks.loadMessages.mockResolvedValueOnce([
      { role: "assistant", conteudo: "**Vídeo 1**\\n**Take 1:** teste", ordem: 1 },
      { role: "system", conteudo: makePackageApprovalMarker({ videos }), ordem: 2 },
    ]);
    mocks.listRoteiroGenerationsByConversation.mockResolvedValueOnce([generation]);
    mocks.sendMessageToAgent.mockResolvedValueOnce("PACOTE_REVISADO");
    mocks.parseAgentResponse.mockReturnValueOnce({
      type: "roteiros",
      data: { ideias: [
        { ...videos[0], titulo: "Vídeo 1 ALTERADO PELA IA" },
        { ...videos[1], titulo: "Vídeo 2 corrigido", gancho: "Novo gancho" },
        { ...videos[2], titulo: "Vídeo 3 ALTERADO PELA IA" },
      ] },
    });
    mocks.registerLatestRoteiroRevision.mockResolvedValueOnce({
      generation: { ...generation, ultima_revisao_em: "2026-10-08T12:00:00Z", revisoes: 1 },
      generations: [{ ...generation, ultima_revisao_em: "2026-10-08T12:00:00Z", revisoes: 1 }],
    });

    render(
      <RoteiroIAChat
        activeConversaId="conversa-ciclo" clienteId="cliente-1" cicloId="ciclo-1"
        clienteNome="Cliente" cicloNome="Março" showHeader={false}
      />,
    );

    expect(await screen.findByText("Ajuste solicitado no Portal do Cliente")).toBeTruthy();
    expect(screen.getByText("Mudar o gancho somente do V2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "V3 · Preservar" }));
    expect(screen.getByRole("button", { name: "V3 · Revisar" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Restaurar seleção automática" }));
    expect(screen.getByRole("button", { name: "V3 · Preservar" })).toBeTruthy();
    const revisionButton = screen.getByRole("button", { name: "Gerar revisão solicitada" });
    expect(revisionButton.disabled).toBe(false);
    fireEvent.click(revisionButton);

    await waitFor(() => expect(mocks.sendMessageToAgent).toHaveBeenCalledTimes(1));
    const prepared = mocks.sendMessageToAgent.mock.calls[0][0][0].content;
    expect(prepared).toContain("ATUALIZAR: V2");
    expect(prepared).toContain("MANTER SEM ALTERAÇÃO: V1, V3");
    await waitFor(() => expect(mocks.registerLatestRoteiroRevision).toHaveBeenCalledWith("conversa-ciclo"));
    expect(mocks.registerRoteiroGeneration).not.toHaveBeenCalled();
    expect(mocks.sincronizarTitulosRoteiroDoCiclo).not.toHaveBeenCalled();
    expect(mocks.vincularPdfProducaoRoteiroAoPacote).not.toHaveBeenCalled();

    const assistantContents = mocks.saveMessage.mock.calls
      .filter((args) => args[1] === "assistant").map((args) => args[2]);
    const updatedPackage = assistantContents.at(-1);
    expect(updatedPackage).toContain("**Título do vídeo:** Vídeo 1 original");
    expect(updatedPackage).toContain("**Título do vídeo:** Vídeo 2 corrigido");
    expect(updatedPackage).toContain("**Título do vídeo:** Vídeo 3 original");
    expect(updatedPackage).not.toContain("ALTERADO PELA IA");
    expect(await screen.findByText("Pacote em revisão")).toBeTruthy();

    mocks.sendMessageToAgent.mockResolvedValueOnce("PACOTE_V3_REVISADO");
    mocks.parseAgentResponse.mockReturnValueOnce({
      type: "roteiros",
      data: { ideias: [
        { ...videos[0], titulo: "V1 que a IA tentou alterar" },
        { ...videos[1], titulo: "V2 que a IA tentou alterar de novo" },
        { ...videos[2], titulo: "Vídeo 3 NOVO DE VERDADE", gancho: "Gancho completamente novo" },
      ] },
    });

    const input = screen.getByPlaceholderText("Mensagem...");
    fireEvent.change(input, { target: { value: "muda o roteiro do V3" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));

    await waitFor(() => expect(mocks.sendMessageToAgent).toHaveBeenCalledTimes(2));
    const directRevisionPrompt = mocks.sendMessageToAgent.mock.calls[1][0][0].content;
    expect(directRevisionPrompt).toContain("TROCAR DO ZERO: V3");
    expect(directRevisionPrompt).not.toContain("MANTER SEM ALTERAÇÃO: V1, V3");

    const assistantRevisions = mocks.saveMessage.mock.calls
      .filter((args) => args[1] === "assistant").map((args) => args[2]);
    const directUpdatedPackage = assistantRevisions.at(-1);
    expect(directUpdatedPackage).toContain("**Título do vídeo:** Vídeo 1 original");
    expect(directUpdatedPackage).toContain("**Título do vídeo:** Vídeo 2 corrigido");
    expect(directUpdatedPackage).toContain("**Título do vídeo:** Vídeo 3 NOVO DE VERDADE");
  });

  it("prioriza pergunta atual sobre continuar gerando roteiros anteriores", async () => {
    mocks.getConversaById.mockResolvedValueOnce({
      id: "conversa-ciclo", tipo: "roteiro", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "",
    });
    mocks.loadMessages.mockResolvedValueOnce([
      { role: "user", conteudo: "gere 4 roteiros", ordem: 1 },
      { role: "assistant", conteudo: "**Vídeo 1**\n**Take 1:** roteiro anterior", ordem: 2 },
    ]);
    mocks.sendMessageToAgent.mockResolvedValueOnce("Sim, posso seguir as orientações desta conversa.");
    mocks.parseAgentResponse.mockReturnValueOnce({ type: "text", data: "Sim, posso seguir as orientações desta conversa." });

    render(
      <RoteiroIAChat
        activeConversaId="conversa-ciclo" clienteId="cliente-1" cicloId="ciclo-1"
        clienteNome="Cliente" cicloNome="Março" showHeader={false}
      />,
    );

    const input = await screen.findByPlaceholderText("Mensagem...");
    fireEvent.change(input, { target: { value: "Vc consegue aprender quando eu mudar a forma como cria conteúdo?" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));

    await waitFor(() => expect(mocks.sendMessageToAgent).toHaveBeenCalledTimes(1));
    const prepared = mocks.sendMessageToAgent.mock.calls[0][0];
    const latest = prepared.at(-1)?.content || "";
    expect(latest).toContain("A mensagem acima é a solicitação ATUAL");
    expect(latest).toContain("Não gere, reescreva nem repita roteiros");
    expect(latest).toContain("Se for uma pergunta sobre seu funcionamento");
    expect(await screen.findByText("Sim, posso seguir as orientações desta conversa.")).toBeTruthy();
  });

  it("ao receber pedido mensal usa briefing, pautas e gera somente a quantidade pedida uma vez", async () => {
    mocks.getConversaById.mockResolvedValueOnce({
      id: "conversa-ciclo", cliente_id: "cliente-1",
      ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "",
    });
    mocks.parseAgentResponse.mockImplementation(() => ({
      type: "roteiros",
      data: { resumo_briefing: "Treino", ideias: [
        { titulo: "Primeiro vídeo", takes: [{ fala: "Cena 1" }] },
        { titulo: "Segundo vídeo", takes: [{ fala: "Cena 2" }] },
        { titulo: "Terceiro extra", takes: [{ fala: "Cena extra" }] },
        { titulo: "Quarto extra", takes: [{ fala: "Cena extra 2" }] },
      ] },
    }));
    const onSaved = vi.fn();
    const onFinished = vi.fn();
    const request = {
      id: "pedido-outubro-1",
      conversaId: "conversa-ciclo",
      clientId: "cliente-1",
      cycleId: "ciclo-1",
      count: 2,
      prompt: "Gere exatamente 2 roteiros de vídeo NOVOS para outubro.",
    };

    const { rerender } = render(
      <RoteiroIAChat
        activeConversaId="conversa-ciclo"
        clienteId="cliente-1" cicloId="ciclo-1"
        clienteNome="Top Fit" cicloNome="Outubro"
        cicloBriefing="O cliente quer divulgar uma pedalada, sem inventar o local."
        cicloPautas="1. Outubro Rosa e atividade física."
        monthlyGenerationRequest={request}
        onRoteirosSalvos={onSaved} onMonthlyRequestFinished={onFinished}
        showHeader={false}
      />,
    );
    await waitFor(() => expect(mocks.sendMessageToAgent).toHaveBeenCalledTimes(1));
    const content = mocks.sendMessageToAgent.mock.calls[0][0][0].content;
    expect(content).toContain("BRIEFING MENSAL DO CICLO (REFERÊNCIA INICIAL):");
    expect(content).toContain("uma fotografia inicial e podem estar desatualizados");
    expect(content).toContain("correção explícita mais recente do usuário");
    expect(content).toContain("O cliente quer divulgar uma pedalada");
    expect(content).toContain("PAUTAS / PLANO DO MÊS (REFERÊNCIA INICIAL):");
    expect(content).toContain("Outubro Rosa");
    expect(content).toContain("Gere exatamente 2 roteiros");
    await waitFor(() => expect(mocks.registerRoteiroGeneration).toHaveBeenCalledWith(
      expect.objectContaining({
        quantidade: 2,
        conversa: expect.objectContaining({ cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "" }),
      }),
    ));
    await waitFor(() => expect(onFinished).toHaveBeenCalledTimes(1));
    expect(onSaved).toHaveBeenCalledTimes(1);

    rerender(
      <RoteiroIAChat
        activeConversaId="conversa-ciclo"
        clienteId="cliente-1" cicloId="ciclo-1"
        clienteNome="Top Fit" cicloNome="Outubro"
        cicloBriefing="O cliente quer divulgar uma pedalada, sem inventar o local."
        cicloPautas="1. Outubro Rosa e atividade física."
        monthlyGenerationRequest={request}
        onRoteirosSalvos={onSaved} onMonthlyRequestFinished={onFinished}
        showHeader={false}
      />,
    );
    expect(mocks.sendMessageToAgent).toHaveBeenCalledTimes(1);
  });

  it("não envia geração mensal para conversa de outro ciclo", async () => {
    mocks.getConversaById.mockResolvedValueOnce({
      id: "conversa-outro", cliente_id: "cliente-1",
      ciclo_mensal_id: "outro-ciclo", peca_conteudo_id: "",
    });
    const onFinished = vi.fn();
    render(
      <RoteiroIAChat
        activeConversaId="conversa-outro"
        clienteId="cliente-1" cicloId="ciclo-1"
        monthlyGenerationRequest={{
          id: "pedido-com-conflito", conversaId: "conversa-outro",
          clientId: "cliente-1", cycleId: "ciclo-1",
          count: 2, prompt: "Gere 2 roteiros.",
        }}
        onMonthlyRequestFinished={onFinished}
        showHeader={false}
      />,
    );

    await waitFor(() => expect(onFinished).toHaveBeenCalledTimes(1));
    expect(mocks.sendMessageToAgent).not.toHaveBeenCalled();
    expect(screen.getByText(/A conversa não está vinculada ao ciclo esperado/i)).toBeTruthy();
  });

  it("salva edição manual como nova versão e preserva a conversa", async () => {
    const original = "**Vídeo 1**\n**Título do vídeo:** Original\n**Take 1:**\n- Fala/narração: Fala: versão original\n**CTA final:** N/A";
    const revised = "**Vídeo 1**\n**Título do vídeo:** Revisado\n**Take 1:**\n- Fala/narração: Fala: versão revisada\n**CTA final:** N/A";
    mocks.loadMessages.mockResolvedValueOnce([{ role: "assistant", conteudo: original }]);

    render(<RoteiroIAChat activeConversaId="conversa-avulsa" showHeader={false} />);

    fireEvent.click(await screen.findByRole("button", { name: "Editar" }));
    const editor = screen.getByLabelText("Conteúdo editável do roteiro");
    expect(editor.value).toContain("versão original");
    fireEvent.change(editor, { target: { value: revised } });
    fireEvent.click(screen.getByRole("button", { name: /Salvar versão revisada/i }));

    await waitFor(() => expect(mocks.saveMessage).toHaveBeenCalledWith("conversa-avulsa", "assistant", revised, 2));
    expect(mocks.updateConversa).toHaveBeenCalledWith("conversa-avulsa", revised, expect.objectContaining({ possui_roteiros: true, quantidade_roteiros: 1 }));
    expect(screen.queryByLabelText("Conteúdo editável do roteiro")).toBeNull();
  });

  it("retoma a geração mensal após 429 sem duplicar mensagens, roteiros ou job", async () => {
    mocks.getConversaById.mockResolvedValue({
      id: "conversa-ciclo", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "",
    });
    mocks.sendMessageToAgent
      .mockRejectedValueOnce(Object.assign(new Error("Rate limit"), { status: 429 }))
      .mockResolvedValueOnce("PACOTE_RECUPERADO");
    mocks.parseAgentResponse.mockReturnValue({
      type: "roteiros",
      data: { ideias: [
        { titulo: "Primeiro vídeo", takes: [{ fala: "A" }] },
        { titulo: "Segundo vídeo", takes: [{ fala: "B" }] },
      ] },
    });
    const finished = vi.fn();
    const saved = vi.fn();
    render(<RoteiroIAChat activeConversaId="conversa-ciclo" clienteId="cliente-1"
      cicloId="ciclo-1" monthlyGenerationRequest={{
        id: "mes-429", conversaId: "conversa-ciclo", clientId: "cliente-1",
        cycleId: "ciclo-1", count: 2, prompt: "Gere exatamente 2 roteiros do mês.",
      }} onMonthlyRequestFinished={finished} onRoteirosSalvos={saved} showHeader={false} />);

    const resume = await screen.findByRole("button", { name: "Retomar geração" });
    expect(screen.getByText(/limite de requisições \(429\)/)).toBeTruthy();
    expect(mocks.sendMessageToAgent).toHaveBeenCalledTimes(1);
    fireEvent.click(resume);
    await waitFor(() => expect(mocks.registerRoteiroGeneration).toHaveBeenCalledTimes(1));
    expect(mocks.registerRoteiroGeneration).toHaveBeenCalledWith(
      expect.objectContaining({ quantidade: 2 }),
    );
    expect(saved).toHaveBeenCalledTimes(1);
    expect(mocks.sendMessageToAgent).toHaveBeenCalledTimes(2);
    const originalJob = mocks.sendMessageToAgent.mock.calls[0][1].jobId;
    expect(originalJob).toMatch(/^gerar_roteiro:/);
    expect(mocks.sendMessageToAgent.mock.calls[1][1].jobId).toBe(originalJob);
    expect(mocks.saveMessage.mock.calls.filter((call) => call[1] === "user")).toHaveLength(1);
    expect(mocks.saveMessage.mock.calls.filter((call) => call[1] === "assistant")).toHaveLength(1);
    await waitFor(() => expect(finished).toHaveBeenCalledTimes(2));
  });

  it("após 500 ambíguo confirma mensagem já gravada antes de retomar, sem duplicar", async () => {
    const prompt = "Entregue somente os 8 roteiros que faltam.";
    mocks.loadMessages
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "mensagem-ja-salva", role: "user", ordem: 1, conteudo: prompt }]);
    mocks.saveMessage
      .mockRejectedValueOnce(Object.assign(new Error("Não foi possível concluir a operação."), { status: 500 }))
      .mockResolvedValue({ id: "mensagem-assistente" });
    render(<RoteiroIAChat activeConversaId="conversa-avulsa" showHeader={false} />);
    const input = await screen.findByPlaceholderText("Mensagem...");
    fireEvent.change(input, { target: { value: prompt } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));
    const resume = await screen.findByRole("button", { name: "Retomar geração" });
    expect(mocks.sendMessageToAgent).not.toHaveBeenCalled();
    fireEvent.click(resume);
    await waitFor(() => expect(mocks.sendMessageToAgent).toHaveBeenCalledTimes(1));
    expect(mocks.saveMessage.mock.calls.filter((call) => call[1] === "user")).toHaveLength(1);
    await waitFor(() => expect(mocks.saveMessage.mock.calls.filter((call) => call[1] === "assistant")).toHaveLength(1));
    expect(screen.queryByRole("button", { name: "Retomar geração" })).toBeNull();
  });

  it("não bloqueia geração quando só o título da conversa falha com 500", async () => {
    mocks.updateConversa
      .mockRejectedValueOnce(Object.assign(new Error("Falha ao atualizar título"), { status: 500 }))
      .mockResolvedValue({ id: "conversa-avulsa" });
    render(<RoteiroIAChat activeConversaId="conversa-avulsa" showHeader={false} />);
    const input = await screen.findByPlaceholderText("Mensagem...");
    fireEvent.change(input, { target: { value: "Gere roteiro para vídeo de produto." } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));
    await waitFor(() => expect(mocks.sendMessageToAgent).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText("Resposta simples")).toBeTruthy());
    expect(mocks.updateConversa).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: "Retomar geração" })).toBeNull();
  });

  it("distingue falta de saldo da OpenAI do rate limit da plataforma", async () => {
    mocks.sendMessageToAgent.mockRejectedValueOnce(Object.assign(
      new Error("A conta da API OpenAI está sem saldo."), { status: 429, code: "OPENAI_INSUFFICIENT_QUOTA" },
    ));
    render(<RoteiroIAChat activeConversaId="conversa-avulsa" showHeader={false} />);
    const input = await screen.findByPlaceholderText("Mensagem...");
    fireEvent.change(input, { target: { value: "Gere 1 roteiro de vídeo." } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));
    expect(await screen.findByText(/OpenAI está sem saldo ou limite de faturamento/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retomar geração" })).toBeNull();
  });

  it("no iPhone, eventos de foco repetidos não disparam várias consultas health", async () => {
    mocks.getHealth.mockRejectedValue(new Error("Backend rate limited"));
    render(<RoteiroIAChat activeConversaId="conversa-avulsa" showHeader={false} />);
    await waitFor(() => expect(mocks.getHealth).toHaveBeenCalledTimes(1));
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("pageshow"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(mocks.getHealth).toHaveBeenCalledTimes(1);
  });
});