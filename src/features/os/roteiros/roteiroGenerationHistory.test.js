import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ listByCycle: vi.fn() }));

vi.mock("@/services/ia/roteiro-geracao.service", () => ({
  roteiroGeracaoService: { listByCycle: mocks.listByCycle },
}));
vi.mock("@/commands/ia/roteiro-geracao.commands", () => ({
  criarRoteiroGeracao: vi.fn(),
  atualizarRoteiroGeracao: vi.fn(),
}));
vi.mock("@/services/core/command-result", () => ({ unwrapCommandResult: (value) => value }));

import { findPendingPortalScriptInCycle } from "./roteiroGenerationHistory";

describe("seleção do pedido pendente no Portal", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.listByCycle.mockResolvedValue([
      { id: "old", ciclo_mensal_id: "ciclo-1", conversa_id: "conv-antiga",
        aprovacao_cliente_status: "ajuste_solicitado", ajuste_cliente_solicitado_em: "2026-10-06T12:00:00Z" },
      { id: "new", ciclo_mensal_id: "ciclo-1", conversa_id: "conv-correta",
        aprovacao_cliente_status: "ajuste_solicitado", ajuste_cliente_solicitado_em: "2026-10-08T12:00:00Z" },
      { id: "other-cycle", ciclo_mensal_id: "ciclo-2", conversa_id: "conv-outra",
        aprovacao_cliente_status: "ajuste_solicitado", ajuste_cliente_solicitado_em: "2026-10-09T12:00:00Z" },
      { id: "piece", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "peca-1", conversa_id: "conv-peca",
        aprovacao_cliente_status: "ajuste_solicitado", ajuste_cliente_solicitado_em: "2026-10-10T12:00:00Z" },
      { id: "approved", ciclo_mensal_id: "ciclo-1", conversa_id: "conv-aprovada",
        aprovacao_cliente_status: "aprovado", ajuste_cliente_solicitado_em: "2026-10-11T12:00:00Z" },
    ]);
  });

  it("escolhe a conversa mais recente do pacote do mesmo ciclo", async () => {
    const pending = await findPendingPortalScriptInCycle("ciclo-1");
    expect(pending.id).toBe("new");
    expect(pending.conversa_id).toBe("conv-correta");
  });

  it("distingue o roteiro de peça do pacote do ciclo", async () => {
    const pending = await findPendingPortalScriptInCycle("ciclo-1", "peca-1");
    expect(pending.id).toBe("piece");
  });

  it("não busca dados sem ciclo informado", async () => {
    expect(await findPendingPortalScriptInCycle("")).toBeNull();
    expect(mocks.listByCycle).not.toHaveBeenCalled();
  });
});
