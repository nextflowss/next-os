import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ records: new Map(), events: [], email: "owner@next.test" }));

vi.mock("@/services/auditoria/auditoria.service", () => ({
  auditoriaService: { appendEntityEvent: vi.fn(async (event) => { state.events.push(event); return { id: `event-${state.events.length}` }; }) },
  createAuditContext: () => ({ origem: "usuario", correlationId: "correlation-1", causationId: "" }),
  getAvailableUserEmail: vi.fn(async () => state.email),
  getAvailableUserIdentifier: vi.fn(async () => "user-1"),
}));
vi.mock("@/services/producao/tarefa.service", () => ({
  tarefaService: {
    getById: vi.fn(async (id) => {
      const record = state.records.get(id);
      if (!record) throw new Error("not found");
      return record;
    }),
    getMany: vi.fn(async (ids) => ids.map((id) => state.records.get(id)).filter(Boolean)),
    listByCycle: vi.fn(async (cycleId) => [...state.records.values()].filter((task) => task.ciclo_mensal_id === cycleId)),
    update: vi.fn(async (id, patch) => {
      const updated = { ...state.records.get(id), ...patch };
      state.records.set(id, updated);
      return updated;
    }),
    create: vi.fn(),
  },
}));
vi.mock("@/services/producao/production-state.service", () => ({
  attachProductionRecalculation: vi.fn(async (result) => result),
}));

import { concluirTarefa, iniciarTarefa, reabrirTarefa } from "./tarefa.commands";

describe("transiÃ§Ãµes canÃ´nicas da tarefa", () => {
  beforeEach(() => {
    state.records.clear();
    state.events.length = 0;
  });

  it("impede conclusÃ£o quando existe dependÃªncia pendente", async () => {
    state.records.set("blocker", { id: "blocker", ciclo_mensal_id: "cycle-1", status: "pendente" });
    state.records.set("task", { id: "task", ciclo_mensal_id: "cycle-1", status: "pendente", dependencias: ["blocker"] });
    const result = await concluirTarefa("task");
    expect(result.success).toBe(false);
    expect(result.error.code).toBe("TASK_BLOCKED_BY_DEPENDENCY");
    expect(state.records.get("task").status).toBe("pendente");
  });

  it("inicia com responsÃ¡vel/data e conclui sincronizando legado", async () => {
    state.records.set("task", { id: "task", ciclo_mensal_id: "cycle-1", status: "pendente", concluida: false, dependencias: [] });
    const started = await iniciarTarefa("task");
    expect(started.success).toBe(true);
    expect(state.records.get("task").responsavel).toBe("owner@next.test");
    expect(state.records.get("task").data_inicio).toBeTruthy();
    const completed = await concluirTarefa("task");
    expect(completed.success).toBe(true);
    expect(state.records.get("task")).toMatchObject({ status: "concluida", concluida: true });
    expect(state.records.get("task").data_conclusao).toBeTruthy();
  });

  it("reabre limpando conclusÃ£o e preservando a data de inÃ­cio", async () => {
    state.records.set("task", { id: "task", ciclo_mensal_id: "cycle-1", status: "concluida", concluida: true, data_inicio: "2027-04-01T10:00:00Z", data_conclusao: "2027-04-02", dependencias: [] });
    const result = await reabrirTarefa("task");
    expect(result.success).toBe(true);
    expect(state.records.get("task")).toMatchObject({ status: "pendente", concluida: false, data_inicio: "2027-04-01T10:00:00Z", data_conclusao: "" });
  });
});
