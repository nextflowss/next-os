import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
}));

vi.mock("@/services/base44/function-gateway", () => ({
  invokeNextOSBackendFunction: mocks.invoke,
}));

import { executeNextOSToolCommand } from "./nextosToolGateway";

describe("Next OS Tool Gateway - baixa financeira", () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
  });

  it("mapeia settle para a operação oficial de baixa financeira", async () => {
    mocks.invoke.mockResolvedValue({
      record: { id: "finance-1", status_pagamento: "parcial", saldo_aberto: 500 },
      settlement: { id: "settlement-1", total_previsto: 1500 },
      auditRecorded: true,
    });

    const result = await executeNextOSToolCommand({
      operation: "settle",
      entity: "Financeiro",
      id: "finance-1",
      commandId: "central-settle-0001",
      data: {
        valor: 1500,
        data_pagamento: "2026-10-31",
        metodo_pagamento: "pix",
        comprovante_url: "https://files.test/comprovante.pdf",
        status_pagamento: "pago",
      },
    });

    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.invoke).toHaveBeenCalledWith("nextosAuthorizedData", {
      operation: "settle_financial",
      id: "finance-1",
      data: {
        valor: 1500,
        data_pagamento: "2026-10-31",
        metodo_pagamento: "pix",
        comprovante_url: "https://files.test/comprovante.pdf",
      },
      reason: "Baixa solicitada pela Central IA e confirmada pelo usuário.",
      origin: "central_ia",
      commandId: "central-settle-0001",
    });
    expect(result).toMatchObject({
      success: true,
      operation: "settle",
      entity: "Financeiro",
      id: "finance-1",
      settlement: { id: "settlement-1", total_previsto: 1500 },
    });
  });

  it("não deixa settle ser usado para outro recurso", async () => {
    await expect(executeNextOSToolCommand({
      operation: "settle",
      entity: "Cliente",
      id: "client-1",
      data: { valor: 100 },
    })).rejects.toMatchObject({ code: "CENTRAL_IA_SETTLEMENT_RESOURCE_INVALID" });
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("mapeia repeat para a operação controlada de recorrência", async () => {
    mocks.invoke.mockResolvedValue({
      records: [{ id: "task-2", prazo: "2026-11-02" }],
      summary: { requested: 9, created: 8, skipped: 1, frequency: "weekly" },
      auditRecorded: true,
    });
    const result = await executeNextOSToolCommand({
      operation: "repeat",
      entity: "Tarefa",
      id: "task-1",
      commandId: "central-repeat-0001",
      data: {
        frequency: "weekly",
        interval: 1,
        weekdays: [1],
        start_date: "2026-11-02",
        end_date: "2026-12-28",
      },
    });
    expect(mocks.invoke).toHaveBeenCalledWith("nextosAuthorizedData", {
      operation: "create_recurring_tasks",
      sourceTaskId: "task-1",
      data: {
        frequency: "weekly",
        interval: 1,
        weekdays: [1],
        start_date: "2026-11-02",
        end_date: "2026-12-28",
      },
      reason: "Recorrência solicitada pela Central IA e confirmada pelo usuário.",
      origin: "central_ia",
      commandId: "central-repeat-0001",
    });
    expect(result).toMatchObject({
      success: true,
      operation: "repeat",
      entity: "Tarefa",
      recurrence: { requested: 9, created: 8, skipped: 1, frequency: "weekly" },
    });
  });

  it("bloqueia repeat para recurso diferente de Tarefa", async () => {
    await expect(executeNextOSToolCommand({
      operation: "repeat",
      entity: "Cliente",
      id: "client-1",
      data: { frequency: "weekly" },
    })).rejects.toMatchObject({ code: "CENTRAL_IA_RECURRENCE_RESOURCE_INVALID" });
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("mantém comandos operacionais comuns no fluxo existente", async () => {
    mocks.invoke.mockResolvedValue({ record: { id: "task-1", titulo: "Revisar vídeo" } });
    await executeNextOSToolCommand({
      operation: "update",
      entity: "Tarefa",
      id: "task-1",
      commandId: "central-update-0001",
      data: { titulo: "Revisar vídeo" },
    });
    expect(mocks.invoke).toHaveBeenCalledWith("nextosAuthorizedData", expect.objectContaining({
      operation: "command",
      resource: "Tarefa",
      action: "update",
      id: "task-1",
      origin: "central_ia",
      commandId: "central-update-0001",
    }));
  });
});
