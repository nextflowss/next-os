import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invokeNextosAI: vi.fn() }));
vi.mock("@/services/ai/nextosAIClient", () => ({ invokeNextosAI: mocks.invokeNextosAI }));

import { buildActionResultMessage, executeAction, isDestructiveAction, isFinancialSettlementAction, isNexInstructionAction, isRecurringTaskAction, normalizeCentralAction, normalizeCentralAgentResponse, parseActionBlocks, requiresResponsibleConfirmation } from "./centralIAActions";

beforeEach(() => {
  mocks.invokeNextosAI.mockReset();
});

describe("Central IA destructive action boundary", () => {
  it("moves a delete disguised as immediate action to human confirmation", () => {
    const parsed = parseActionBlocks('Antes\n%%ACTION%% {"operation":"delete","entity":"Cliente","id":"client-1"} %%END_ACTION%%');
    expect(parsed.actions).toEqual([]);
    expect(parsed.confirms).toHaveLength(1);
    expect(parsed.confirms[0].confirmMessage).toContain("Cliente");
  });

  it("also treats cancellation by update as destructive", () => {
    const action = { operation: "update", entity: "CicloMensal", id: "cycle-1", data: { status_do_ciclo: "cancelado" } };
    expect(isDestructiveAction(action)).toBe(true);
    const parsed = parseActionBlocks(`%%ACTION%% ${JSON.stringify(action)} %%END_ACTION%%`);
    expect(parsed.actions).toEqual([]);
    expect(parsed.confirms).toHaveLength(1);
    expect(isDestructiveAction({ operation: "update", entity: "Contrato", data: { status_contrato: "encerrado" } })).toBe(true);
    expect(isDestructiveAction({ operation: "update", entity: "Cliente", data: { arquivado: true } })).toBe(true);
  });

  it("blocks direct execution without a human confirmation flag", async () => {
    await expect(executeAction({ operation: "delete", entity: "Cliente", id: "client-1" }))
      .rejects.toMatchObject({ code: "HUMAN_CONFIRMATION_REQUIRED" });
  });

  it("move criação e troca de responsável para confirmação humana", () => {
    const parsed = parseActionBlocks('%%ACTION%% {"operation":"create","entity":"Cliente","data":{"nome":"Lead","responsavel_interno_id":"access-1"}} %%END_ACTION%%');
    const update = { operation: "update", entity: "Tarefa", id: "task-1", data: { responsavel_id: "access-2" } };
    expect(parsed.actions).toEqual([]);
    expect(parsed.confirms).toHaveLength(1);
    expect(requiresResponsibleConfirmation(update)).toBe(true);
  });

  it("mantém ação não destrutiva e sem responsável elegível para execução imediata", () => {
    const parsed = parseActionBlocks('%%ACTION%% {"operation":"create","entity":"Contrato","data":{"nome_contrato":"Contrato"}} %%END_ACTION%%');
    expect(parsed.actions).toHaveLength(1);
    expect(parsed.confirms).toEqual([]);
  });

  it("normaliza aliases humanos de peça e operação antes de executar", () => {
    expect(normalizeCentralAction({ operation: "atualizar", entity: "peça", id: "p1", data: { tema_titulo: "Novo" } }))
      .toMatchObject({ operation: "update", entity: "PecaConteudo", id: "p1" });
    expect(normalizeCentralAction({ operation: "editar", entity: "entregável", id: "p2", data: {} }))
      .toMatchObject({ operation: "update", entity: "PecaConteudo", id: "p2" });
  });

  it("transforma atribuição de peça escrita como alias em confirmação humana", () => {
    const parsed = parseActionBlocks('%%ACTION%% {"operation":"update","entity":"peca","id":"piece-1","data":{"responsavel_id":"access-1"},"confirmMessage":"Atribuir ao João?"} %%END_ACTION%%');
    expect(parsed.actions).toEqual([]);
    expect(parsed.confirms).toHaveLength(1);
    expect(parsed.confirms[0]).toMatchObject({ entity: "PecaConteudo", operation: "update", id: "piece-1" });
    expect(parsed.confirms[0].confirmMessage).toBe("Atribuir ao João?");
  });

  it("também exige confirmação ao alterar lista de responsáveis de tarefa", () => {
    expect(requiresResponsibleConfirmation({ entity: "Tarefa", operation: "update", data: { responsaveis_ids: ["access-1", "access-2"] } })).toBe(true);
  });

  it("normaliza o contrato estruturado do Agent Gateway sem expor JSON na conversa", () => {
    const parsed = normalizeCentralAgentResponse({
      content: "Preparei a alteração.",
      actions: [{
        operation: "update", entity: "PecaConteudo", id: "piece-1",
        data_json: JSON.stringify({ tema_titulo: "Novo título" }),
        requires_confirmation: false, confirm_message: "",
      }],
    });
    expect(parsed.cleanText).toBe("Preparei a alteração.");
    expect(parsed.actions).toHaveLength(1);
    expect(parsed.actions[0]).toMatchObject({
      operation: "update", entity: "PecaConteudo", id: "piece-1", data: { tema_titulo: "Novo título" },
    });
    expect(parsed.actions[0].commandId).toBeTruthy();
  });

  it("baixa financeira sempre exige confirmação humana mesmo se o modelo disser que não", () => {
    const parsed = normalizeCentralAgentResponse({
      content: "Encontrei a cobrança do cliente.",
      actions: [{
        operation: "settle", entity: "Financeiro", id: "finance-1",
        data_json: JSON.stringify({ valor: 1500, data_pagamento: "2026-10-31", metodo_pagamento: "pix", comprovante_url: "" }),
        requires_confirmation: false, confirm_message: "",
      }],
    });
    expect(parsed.actions).toEqual([]);
    expect(parsed.confirms).toHaveLength(1);
    expect(isFinancialSettlementAction(parsed.confirms[0])).toBe(true);
    expect(parsed.confirms[0].actionLabel).toBe("Confirmar baixa");
    expect(parsed.confirms[0].confirmMessage).toContain("R$");
    expect(parsed.confirms[0].confirmMessage.toLowerCase()).toContain("pix");
  });

  it("não executa baixa financeira diretamente sem clique humano", async () => {
    await expect(executeAction({
      operation: "settle", entity: "Financeiro", id: "finance-1",
      data: { valor: 100, data_pagamento: "2026-10-31", metodo_pagamento: "pix" },
    })).rejects.toMatchObject({ code: "HUMAN_CONFIRMATION_REQUIRED" });
  });

  it("ignora settle fora do recurso Financeiro", () => {
    const parsed = normalizeCentralAgentResponse({
      content: "Ação inválida.",
      actions: [{ operation: "settle", entity: "Cliente", id: "client-1", data_json: "{}", requires_confirmation: true, confirm_message: "" }],
    });
    expect(parsed.actions).toEqual([]);
    expect(parsed.confirms).toEqual([]);
  });

  it("recorrência de tarefa sempre vira confirmação humana", () => {
    const parsed = normalizeCentralAgentResponse({
      content: "Preparei a recorrência.",
      actions: [{
        operation: "repeat", entity: "Tarefa", id: "task-1",
        data_json: JSON.stringify({
          frequency: "weekly", interval: 1, weekdays: [1],
          start_date: "2026-11-02", end_date: "2026-12-28",
        }),
        requires_confirmation: false, confirm_message: "",
      }],
    });
    expect(parsed.actions).toEqual([]);
    expect(parsed.confirms).toHaveLength(1);
    expect(isRecurringTaskAction(parsed.confirms[0])).toBe(true);
    expect(parsed.confirms[0].actionLabel).toBe("Confirmar recorrência");
    expect(parsed.confirms[0].confirmMessage).toContain("semanal");
  });

  it("não executa recorrência sem confirmação humana", async () => {
    await expect(executeAction({
      operation: "repeat", entity: "Tarefa", id: "task-1",
      data: {
        frequency: "weekly", interval: 1, weekdays: [1],
        start_date: "2026-11-02", end_date: "2026-12-28",
      },
    })).rejects.toMatchObject({ code: "HUMAN_CONFIRMATION_REQUIRED" });
  });

  it("ignora repeat fora de Tarefa", () => {
    const parsed = normalizeCentralAgentResponse({
      content: "Ação inválida.",
      actions: [{
        operation: "repeat", entity: "Cliente", id: "client-1", data_json: "{}",
        requires_confirmation: true, confirm_message: "",
      }],
    });
    expect(parsed.actions).toEqual([]);
    expect(parsed.confirms).toEqual([]);
  });

  it("aprendizado do Nex sempre exige confirmação e usa executor dedicado", async () => {
    const parsed = normalizeCentralAgentResponse({
      content: "Posso aprender isso para as próximas conversas.",
      actions: [{
        operation: "create", entity: "NexInstrucao", id: "",
        data_json: JSON.stringify({ titulo: "Tom direto", instrucao: "Responda de forma curta e prática.", categoria: "tom" }),
        requires_confirmation: false, confirm_message: "",
      }],
    });
    expect(parsed.actions).toEqual([]);
    expect(parsed.confirms).toHaveLength(1);
    expect(isNexInstructionAction(parsed.confirms[0])).toBe(true);
    expect(parsed.confirms[0].actionLabel).toBe("Ensinar ao Nex");
    await expect(executeAction(parsed.confirms[0])).rejects.toMatchObject({ code: "HUMAN_CONFIRMATION_REQUIRED" });

    mocks.invokeNextosAI.mockResolvedValueOnce({ ok: true, record: { id: "memory-1" } });
    const result = await executeAction(parsed.confirms[0], { humanConfirmed: true });
    expect(mocks.invokeNextosAI).toHaveBeenCalledWith("nex-memory", expect.objectContaining({
      action: "create",
      data: expect.objectContaining({ instrucao: "Responda de forma curta e prática." }),
    }));
    expect(buildActionResultMessage([result])).toContain("Nex aprendeu");
  });

  it("não confia no modelo para dispensar confirmação sensível", () => {
    const parsed = normalizeCentralAgentResponse({
      content: "Ação preparada.",
      actions: [{
        operation: "archive", entity: "Cliente", id: "client-1", data_json: "{}",
        requires_confirmation: false, confirm_message: "",
      }],
    });
    expect(parsed.actions).toEqual([]);
    expect(parsed.confirms).toHaveLength(1);
  });
});
