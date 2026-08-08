import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  associateConversaContext: vi.fn(),
  getConversaById: vi.fn(),
  getOrCreateConversa: vi.fn(),
  getHealth: vi.fn(),
  loadMessages: vi.fn(),
  onConversaChange: vi.fn(),
}));

vi.mock("./roteiroAgent", () => ({
  sendMessageToAgent: vi.fn(), parseAgentResponse: vi.fn(), getSavedRoteiros: vi.fn(),
  saveRoteiros: vi.fn(), clearRoteiros: vi.fn(),
}));
vi.mock("./exportRoteirosPDF", () => ({ exportPDFCliente: vi.fn(), exportPDFVideomaker: vi.fn() }));
vi.mock("@/services/ai/nextosAIClient", () => ({ getNextosAIHealth: mocks.getHealth }));
vi.mock("@/commands/producao/peca.commands", () => ({ salvarRoteirosGeradosPeca: vi.fn() }));
vi.mock("./RoteiroCard", () => ({
  IdeiaCard: () => null, printRoteiroCliente: vi.fn(), printRoteiroVideomaker: vi.fn(),
}));
vi.mock("./conversaIAService", () => ({
  associateConversaContext: mocks.associateConversaContext,
  downloadConversationText: vi.fn(),
  getConversaById: mocks.getConversaById,
  getOrCreateConversa: mocks.getOrCreateConversa,
  loadMessages: mocks.loadMessages,
  makeConversationTitle: vi.fn(),
  saveMessage: vi.fn(),
  updateConversa: vi.fn(),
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
  usePecas: () => ({ data: [{ id: "peca-1", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", nome_peca: "Peça" }] }),
  useEnsureDriveStructureMutation: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/services/drive/drive.service", () => ({ driveService: { saveRoteiroPdf: vi.fn() } }));

import { RoteiroIAChat } from "./RoteiroIAChat";

describe("RoteiroIAChat com contexto opcional", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getHealth.mockResolvedValue({ openai_configured: true });
    mocks.loadMessages.mockResolvedValue([]);
    mocks.getConversaById.mockResolvedValue({ id: "conversa-avulsa", cliente_id: "", ciclo_mensal_id: "", peca_conteudo_id: "" });
    mocks.getOrCreateConversa.mockImplementation(async (context = {}) => (
      context?.pecaId
        ? { id: "conversa-peca", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "peca-1" }
        : { id: "conversa-avulsa", cliente_id: "", ciclo_mensal_id: "", peca_conteudo_id: "" }
    ));
    mocks.associateConversaContext.mockImplementation(async (id, context) => ({
      id,
      cliente_id: context.clienteId,
      ciclo_mensal_id: context.cicloId,
      peca_conteudo_id: context.pecaId,
    }));
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
  });

  it("mantém o campo de mensagem habilitado em conversa avulsa", async () => {
    render(<RoteiroIAChat activeConversaId="conversa-avulsa" showHeader={false} />);

    const input = await screen.findByPlaceholderText("Descreva o vídeo que quer criar... (Enter para enviar)");
    expect(input.disabled).toBe(false);
    expect(screen.getByText(/Cliente e ciclo serão solicitados apenas/i)).toBeTruthy();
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

  it("abre a tela já com conversa avulsa ativa sem exigir clique em Novo chat", async () => {
    render(<RoteiroIAChat showHeader={false} onConversaChange={mocks.onConversaChange} />);

    await waitFor(() => expect(mocks.getOrCreateConversa).toHaveBeenCalledWith({}));
    const input = await screen.findByPlaceholderText("Descreva o vídeo que quer criar... (Enter para enviar)");
    expect(input.disabled).toBe(false);
    expect(mocks.onConversaChange).toHaveBeenCalledWith("conversa-avulsa", expect.objectContaining({ id: "conversa-avulsa" }));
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

  it("reutiliza a conversa existente resolvida pelo contexto da peça", async () => {
    render(<RoteiroIAChat clienteId="cliente-1" cicloId="ciclo-1" pecaId="peca-1" onConversaChange={mocks.onConversaChange} />);

    await waitFor(() => expect(mocks.getOrCreateConversa).toHaveBeenCalledWith({
      clienteId: "cliente-1",
      cicloId: "ciclo-1",
      pecaId: "peca-1",
    }));
    expect(mocks.associateConversaContext).not.toHaveBeenCalled();
    expect(mocks.onConversaChange).toHaveBeenCalledWith("conversa-peca", expect.objectContaining({ peca_conteudo_id: "peca-1" }));
  });
});
