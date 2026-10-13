import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn(), getMany: vi.fn(), list: vi.fn() }));
vi.mock("@/commands/core/audited-entity-command", () => ({
  executeAuditedEntityCommand: async (_context, execute) => {
    try { return { success: true, data: await execute(), meta: {} }; }
    catch (error) { return { success: false, error }; }
  },
}));
vi.mock("@/services/auditoria/auditoria.service", () => ({
  auditoriaService: { appendEntityEvent: vi.fn() }, createAuditContext: () => ({}), getAvailableUserIdentifier: vi.fn(),
}));
vi.mock("@/services/producao/tarefa.service", () => ({ tarefaService: {
  getById: mocks.get, update: mocks.update, getMany: mocks.getMany, listByCycle: mocks.list,
} }));
vi.mock("@/services/producao/production-state.service", () => ({ attachProductionRecalculation: async (result) => result }));
vi.mock("@/services/producao/cycle-piece-generation.service", () => ({ ensureEditingPiecesForTask: vi.fn() }));
vi.mock("@/services/producao/recording-handoff.service", () => ({ isCycleRecordingTask: () => false, ensureRecordingPiecesForTask: vi.fn() }));
import { atualizarTarefa } from "./tarefa.commands";

const original = {
  id: "t", titulo: "Editar", tipo: "outro", status: "pendente", concluida: false,
  prioridade: "normal", prazo: "2026-10-31", ciclo_mensal_id: "cycle", cliente_id: "client",
  responsavel_id: "old", responsaveis_ids: ["old"], dependencias: [],
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockResolvedValue({ ...original });
  mocks.update.mockImplementation(async (_id, patch) => ({ ...original, ...patch }));
  mocks.getMany.mockResolvedValue([]);
  mocks.list.mockResolvedValue([]);
});

describe("gravacoes parciais de tarefas", () => {
  it("troca responsavel sem reenviar status nem datas de conclusao", async () => {
    const result = await atualizarTarefa("t", { responsavel_id: "new" }, { deferProductionSync: true });
    expect(result.success).toBe(true);
    expect(mocks.update).toHaveBeenCalledWith("t", { responsavel_id: "new", responsaveis_ids: ["new"] });
    expect(mocks.getMany).not.toHaveBeenCalled();
    expect(result.meta.command).toBe("AtualizarTarefa");
  });
  it("editar responsavel de tarefa concluida preserva a data historica", async () => {
    mocks.get.mockResolvedValue({ ...original, status: "concluida", concluida: true, data_conclusao: "2026-09-01" });
    const result = await atualizarTarefa("t", { responsaveis_ids: ["new", "other"] }, { deferProductionSync: true });
    expect(result.success).toBe(true);
    expect(mocks.update.mock.calls[0][1]).toEqual({ responsavel_id: "new", responsaveis_ids: ["new", "other"] });
    expect(result.meta.command).not.toBe("ReabrirTarefa");
  });
  it("a conclusao ainda valida dependencias e rejeita bloqueios", async () => {
    mocks.get.mockResolvedValue({ ...original, dependencias: ["blocker"] });
    mocks.getMany.mockResolvedValue([{ id: "blocker", ciclo_mensal_id: "cycle", cliente_id: "client", status: "pendente" }]);
    const result = await atualizarTarefa("t", { status: "concluida" });
    expect(result.success).toBe(false);
    expect(result.error.code).toBe("TASK_BLOCKED_BY_DEPENDENCY");
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("a reabertura explicita continua limpando a data de conclusao", async () => {
    mocks.get.mockResolvedValue({ ...original, status: "concluida", concluida: true, data_conclusao: "2026-09-01" });
    const result = await atualizarTarefa("t", { status: "pendente" }, { deferProductionSync: true });
    expect(result.success).toBe(true);
    expect(mocks.update).toHaveBeenCalledWith("t", { status: "pendente", concluida: false, data_conclusao: "" });
  });
});
