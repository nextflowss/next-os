import { describe, expect, it } from "vitest";
import { findCycleRoteiroConversationId, roteiroTaskUrl } from "./roteiroTaskNavigation";

describe("navegação da tarefa Roteiros IA", () => {
  it("reabre o chat da geração mais recente do ciclo e não cria um chat vazio", () => {
    const generations = [
      { id: "antiga", ciclo_mensal_id: "ciclo-1", cliente_id: "cliente-1", conversa_id: "chat-antigo", gerado_em: "2026-09-01" },
      { id: "outra", ciclo_mensal_id: "outro-ciclo", cliente_id: "cliente-1", conversa_id: "chat-errado", gerado_em: "2026-10-20" },
      { id: "atual", ciclo_mensal_id: "ciclo-1", cliente_id: "cliente-1", conversa_id: "chat-atual", gerado_em: "2026-10-13" },
    ];
    const conversationId = findCycleRoteiroConversationId(generations, "ciclo-1", "cliente-1");
    expect(conversationId).toBe("chat-atual");
    expect(roteiroTaskUrl({ clientId: "cliente-1", cycleId: "ciclo-1", conversationId }))
      .toBe("/os/roteiros?cliente=cliente-1&ciclo=ciclo-1&conversa=chat-atual");
  });

  it("prioriza o pacote com ajuste solicitado no Portal do Cliente", () => {
    expect(findCycleRoteiroConversationId([
      { ciclo_mensal_id: "ciclo-1", conversa_id: "chat-novo", gerado_em: "2026-10-12" },
      { ciclo_mensal_id: "ciclo-1", conversa_id: "chat-ajuste", gerado_em: "2026-10-10", aprovacao_cliente_status: "ajuste_solicitado" },
    ], "ciclo-1")).toBe("chat-ajuste");
  });

  it("sem gerações não inventa conversa nem mistura clientes", () => {
    expect(findCycleRoteiroConversationId([
      { ciclo_mensal_id: "ciclo-1", cliente_id: "outro-cliente", conversa_id: "chat-errado" },
    ], "ciclo-1", "cliente-1")).toBe("");
    expect(roteiroTaskUrl({ clientId: "cliente-1", cycleId: "ciclo-1" }))
      .toBe("/os/roteiros?cliente=cliente-1&ciclo=ciclo-1");
  });
});
