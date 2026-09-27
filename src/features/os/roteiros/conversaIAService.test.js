import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listByConversa: vi.fn(),
  criarMensagemIA: vi.fn(),
  criarConversaIA: vi.fn(),
  atualizarConversaIA: vi.fn(),
  arquivarConversaIA: vi.fn(),
  filter: vi.fn(),
  getById: vi.fn(),
}));

vi.mock("@/commands/ia/conversa-ia.commands", () => ({
  arquivarConversaIA: mocks.arquivarConversaIA,
  atualizarConversaIA: mocks.atualizarConversaIA,
  criarConversaIA: mocks.criarConversaIA,
  criarMensagemIA: mocks.criarMensagemIA,
  excluirConversaIALogicamente: vi.fn(),
}));
vi.mock("@/services/core/command-result", () => ({ unwrapCommandResult: (value) => value }));
vi.mock("@/services/ia/conversa-ia.service", () => ({ conversaIAService: { filter: mocks.filter, getById: mocks.getById } }));
vi.mock("@/services/ia/mensagem-ia.service", () => ({
  mensagemIAService: { listByConversa: mocks.listByConversa },
}));

import { associateConversaContext, createNewConversa, getOrCreateConversa, loadMessages, saveMessage } from "./conversaIAService";

describe("histórico de ConversaIA", () => {
  beforeEach(() => {
    mocks.listByConversa.mockReset();
    mocks.criarMensagemIA.mockReset().mockResolvedValue({ id: "mensagem-1" });
    mocks.criarConversaIA.mockReset().mockImplementation(async (payload) => ({ id: "conversa-1", ...payload }));
    mocks.atualizarConversaIA.mockReset().mockImplementation(async (id, payload) => ({ id, ...payload }));
    mocks.arquivarConversaIA.mockReset();
    mocks.filter.mockReset().mockResolvedValue([]);
    mocks.getById.mockReset();
  });

  it("normaliza wrapper JSON legado somente na leitura da mensagem do assistente", async () => {
    mocks.listByConversa.mockResolvedValue([
      { id: "a", role: "assistant", conteudo: '{"content":"texto\\nlegado"}' },
      { id: "u", role: "user", conteudo: '{"content":"JSON solicitado pelo usuário"}' },
    ]);

    await expect(loadMessages("conversa-1")).resolves.toEqual([
      { id: "a", role: "assistant", conteudo: "texto\nlegado" },
      { id: "u", role: "user", conteudo: '{"content":"JSON solicitado pelo usuário"}' },
    ]);
  });

  it("salva resposta nova já normalizada sem criar outra escrita", async () => {
    await saveMessage("conversa-1", "assistant", { content: "resposta limpa" }, 2);

    expect(mocks.criarMensagemIA).toHaveBeenCalledTimes(1);
    expect(mocks.criarMensagemIA).toHaveBeenCalledWith({
      conversa_id: "conversa-1",
      role: "assistant",
      conteudo: "resposta limpa",
      tipo_conteudo: "texto",
      ordem: 2,
    }, {});
  });

  it("conversa iniciada por peça persiste cliente, ciclo e peça", async () => {
    await getOrCreateConversa({ clienteId: "cliente-1", cicloId: "ciclo-1", pecaId: "peca-1" });

    expect(mocks.criarConversaIA).toHaveBeenCalledWith(expect.objectContaining({
      cliente_id: "cliente-1",
      ciclo_mensal_id: "ciclo-1",
      peca_conteudo_id: "peca-1",
    }), {});
  });

  it("cria chat avulso de roteiro com cliente, ciclo e peça vazios", async () => {
    await expect(createNewConversa("roteiro", {})).resolves.toEqual(expect.objectContaining({ id: "conversa-1" }));
    expect(mocks.criarConversaIA).toHaveBeenCalledWith(expect.objectContaining({
      cliente_id: "",
      ciclo_mensal_id: "",
      peca_conteudo_id: "",
    }), {});
  });

  it("reutiliza conversa existente sem trocar silenciosamente o cliente", async () => {
    const existing = { id: "existing", cliente_id: "cliente-original", peca_conteudo_id: "peca-1", status: "ativa" };
    mocks.filter.mockResolvedValue([existing]);

    await expect(getOrCreateConversa({ clienteId: "cliente-novo", pecaId: "peca-1" })).resolves.toBe(existing);
    expect(mocks.filter).toHaveBeenCalledWith({ tipo: "roteiro", status: "ativa", peca_conteudo_id: "peca-1" }, "-data_ultima_interacao", 1);
    expect(mocks.criarConversaIA).not.toHaveBeenCalled();
    expect(mocks.atualizarConversaIA).not.toHaveBeenCalled();
  });

  it("ao abrir pelo ciclo ignora conversa presa a uma peça e reutiliza o chat do ciclo", async () => {
    const pieceConversation = {
      id: "chat-piece",
      tipo: "roteiro",
      status: "ativa",
      cliente_id: "cliente-1",
      ciclo_mensal_id: "ciclo-1",
      peca_conteudo_id: "peca-6",
    };
    const cycleConversation = {
      id: "chat-cycle",
      tipo: "roteiro",
      status: "ativa",
      cliente_id: "cliente-1",
      ciclo_mensal_id: "ciclo-1",
      peca_conteudo_id: "",
    };
    mocks.filter.mockResolvedValue([pieceConversation, cycleConversation]);

    await expect(getOrCreateConversa({ clienteId: "cliente-1", cicloId: "ciclo-1" })).resolves.toBe(cycleConversation);
    expect(mocks.filter).toHaveBeenCalledWith(
      { tipo: "roteiro", status: "ativa", ciclo_mensal_id: "ciclo-1" },
      "-data_ultima_interacao",
      100,
    );
    expect(mocks.criarConversaIA).not.toHaveBeenCalled();
  });

  it("associação explícita bloqueia alteração de cliente existente", async () => {
    mocks.getById.mockResolvedValue({ id: "existing", cliente_id: "cliente-original" });

    await expect(associateConversaContext("existing", { clienteId: "cliente-novo" })).rejects.toThrow("outro cliente");
    expect(mocks.atualizarConversaIA).not.toHaveBeenCalled();
  });

  it("não transforma conversa do ciclo inteiro em conversa de um entregável", async () => {
    mocks.getById.mockResolvedValue({
      id: "chat-cycle",
      cliente_id: "cliente-1",
      ciclo_mensal_id: "ciclo-1",
      peca_conteudo_id: "",
    });

    await expect(associateConversaContext("chat-cycle", {
      clienteId: "cliente-1",
      cicloId: "ciclo-1",
      pecaId: "peca-6",
    })).rejects.toThrow("ciclo inteiro");
    expect(mocks.atualizarConversaIA).not.toHaveBeenCalled();
  });
});
