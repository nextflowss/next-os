import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ records: new Map(), events: [], email: "owner@next.test", handoff: vi.fn(), delivery: vi.fn() }));
vi.mock("@/services/access/access.service", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, getAuthorizedDeliveryGeneration: state.delivery };
});
vi.mock("@/services/producao/recording-handoff.service", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, ensureRecordingPiecesForTask: state.handoff };
});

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

function task(overrides = {}) {
  return {
    id: "task", titulo: "Tarefa", ciclo_mensal_id: "cycle-1", tipo: "outro",
    status: "pendente", prioridade: "normal", prazo: "2027-04-30",
    responsavel_id: "access-1", concluida: false, dependencias: [], ...overrides,
  };
}

describe("transições canônicas da tarefa", () => {
  beforeEach(() => {
    state.records.clear();
    state.events.length = 0;
    state.handoff.mockReset().mockResolvedValue({ created: [{ id: "piece" }], skipped: 0 });
    state.delivery.mockReset().mockImplementation((record) =>
      record?.tipo === "gravacao" && record?.status === "concluida" && !/agendar/i.test(record?.titulo || "")
        ? { pieces_created: 4, pieces_skipped: 0, warnings: [] } : null);
  });

  it("usa a confirmação dos entregáveis gerados pelo backend sem chamar geração no navegador", async () => {
    state.records.set("task", task({ tipo: "gravacao", titulo: "Gravar materiais" }));
    const result = await concluirTarefa("task");
    expect(result.success).toBe(true);
    expect(result.meta.pieces_created).toBe(4);
    expect(state.handoff).not.toHaveBeenCalled();
    await concluirTarefa("task");
    expect(state.handoff).not.toHaveBeenCalled();
    state.records.set("task", task({ tipo: "gravacao", titulo: "Agendar gravação" }));
    const schedule = await concluirTarefa("task");
    expect(schedule.meta.pieces_created).toBeUndefined();
    expect(state.handoff).not.toHaveBeenCalled();
  });

  it("falha na conclusão não pode gerar entregáveis", async () => {
    state.records.set("blocker", { id: "blocker", ciclo_mensal_id: "cycle-1", status: "pendente" });
    state.records.set("task", task({ tipo: "gravacao", titulo: "Gravar materiais", dependencias: ["blocker"] }));
    expect((await concluirTarefa("task")).success).toBe(false);
    expect(state.handoff).not.toHaveBeenCalled();
  });

  it("impede conclusão quando existe dependência pendente", async () => {
    state.records.set("blocker", { id: "blocker", ciclo_mensal_id: "cycle-1", status: "pendente" });
    state.records.set("task", task({ dependencias: ["blocker"] }));
    const result = await concluirTarefa("task");
    expect(result.success).toBe(false);
    expect(result.error.code).toBe("TASK_BLOCKED_BY_DEPENDENCY");
    expect(state.records.get("task").status).toBe("pendente");
  });

  it("inicia com responsável canônico/data e conclui sincronizando legado", async () => {
    state.records.set("task", task());
    const started = await iniciarTarefa("task");
    expect(started.success).toBe(true);
    expect(state.records.get("task").responsavel_id).toBe("access-1");
    expect(state.records.get("task").data_inicio).toBeTruthy();
    const completed = await concluirTarefa("task");
    expect(completed.success).toBe(true);
    expect(state.records.get("task")).toMatchObject({ status: "concluida", concluida: true });
    expect(state.records.get("task").data_conclusao).toBeTruthy();
  });

  it("não inicia silenciosamente uma tarefa legado sem responsável", async () => {
    state.records.set("task", task({ responsavel_id: "" }));
    const result = await iniciarTarefa("task");
    expect(result.success).toBe(false);
    expect(result.error.code).toBe("TASK_REQUIRED_FIELD");
    expect(state.records.get("task").status).toBe("pendente");
  });

  it("reabre limpando conclusão e preservando a data de início", async () => {
    state.records.set("task", task({ status: "concluida", concluida: true, data_inicio: "2027-04-01T10:00:00Z", data_conclusao: "2027-04-02" }));
    const result = await reabrirTarefa("task");
    expect(result.success).toBe(true);
    expect(state.records.get("task")).toMatchObject({ status: "pendente", concluida: false, data_inicio: "2027-04-01T10:00:00Z", data_conclusao: "" });
  });
});