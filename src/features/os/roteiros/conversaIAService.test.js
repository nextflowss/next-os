import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listByConversa: vi.fn(),
  criarMensagemIA: vi.fn(),
}));

vi.mock("@/commands/ia/conversa-ia.commands", () => ({
  arquivarConversaIA: vi.fn(),
  atualizarConversaIA: vi.fn(),
  criarConversaIA: vi.fn(),
  criarMensagemIA: mocks.criarMensagemIA,
  excluirConversaIALogicamente: vi.fn(),
}));
vi.mock("@/services/core/command-result", () => ({ unwrapCommandResult: (value) => value }));
vi.mock("@/services/ia/conversa-ia.service", () => ({ conversaIAService: {} }));
vi.mock("@/services/ia/mensagem-ia.service", () => ({
  mensagemIAService: { listByConversa: mocks.listByConversa },
}));

import { loadMessages, saveMessage } from "./conversaIAService";

describe("histórico de ConversaIA", () => {
  beforeEach(() => {
    mocks.listByConversa.mockReset();
    mocks.criarMensagemIA.mockReset().mockResolvedValue({ id: "mensagem-1" });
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
});
