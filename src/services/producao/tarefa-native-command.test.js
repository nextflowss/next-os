import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  command: vi.fn(), get: vi.fn(), profile: vi.fn(), selected: vi.fn(),
  audit: vi.fn(), recalculate: vi.fn(), params: { nativeSession: true },
}));
vi.mock("@/lib/app-params", () => ({ appParams: mocks.params }));
vi.mock("@/security/access-session", () => ({ getCurrentAccessProfile: mocks.profile, getSelectedNextOSEmpresaId: mocks.selected }));
vi.mock("@/services/access/access.service", () => ({
  authorizedDataService: { command: mocks.command, getRecord: mocks.get },
  getAuthorizedDeliveryGeneration: () => null, wasAuditedByBackend: () => true,
}));
vi.mock("@/services/auditoria/auditoria.service", () => ({
  auditoriaService: { appendEntityEvent: mocks.audit }, createAuditContext: () => ({}), getAvailableUserIdentifier: vi.fn(),
}));
vi.mock("@/services/diagnostics/diagnostic-events.service", () => ({ captureOperationalError: vi.fn() }));
vi.mock("@/services/producao/production-state.service", () => ({ attachProductionRecalculation: mocks.recalculate }));
vi.mock("@/services/producao/cycle-piece-generation.service", () => ({ ensureEditingPiecesForTask: vi.fn() }));
vi.mock("@/services/producao/recording-handoff.service", () => ({ isCycleRecordingTask: () => false }));
import { criarTarefa, atualizarTarefa } from "@/commands/producao/tarefa.commands";

const command = { commandId: "test-command-1", empresaId: "tenant", profileId: "profile" };
const task = { titulo: "Tarefa QA", projeto_id: "project", cliente_id: "client",
  status: "pendente", prioridade: "normal", prazo: "2026-12-21", tipo: "outro", responsavel_id: "profile" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.params.nativeSession = true;
  mocks.profile.mockReturnValue({ id: "profile", status: "ativo", empresa_id: "tenant" });
  mocks.selected.mockReturnValue("tenant");
  mocks.get.mockResolvedValue({ id: "task", ...task });
  mocks.command.mockResolvedValue({ id: "task", ...task });
});

describe("salvamento nativo no comando autorizado de tarefa", () => {
  it("encaminha a mesma chave após falha de confirmação, com auditoria no backend e sem efeito de ciclo", async () => {
    mocks.command.mockRejectedValueOnce(Object.assign(new Error("Resposta perdida"), { status: 503 }));
    expect((await criarTarefa(task, { nativeTaskCommand: command })).success).toBe(false);
    expect((await criarTarefa(task, { nativeTaskCommand: command })).success).toBe(true);
    expect(mocks.command.mock.calls.map((call) => call[2].commandId)).toEqual(["test-command-1", "test-command-1"]);
    expect(mocks.command).toHaveBeenLastCalledWith("Tarefa", "create", {
      data: { ...task, concluida: false, responsaveis_ids: ["profile"] }, commandId: command.commandId,
    });
    expect(mocks.recalculate).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("mantém edição estreita e não cria novo comando antes do PostgreSQL", async () => {
    const result = await atualizarTarefa("task", { descricao: "Descrição" }, { nativeTaskCommand: command });
    expect(result.success).toBe(true);
    expect(mocks.command).toHaveBeenCalledWith("Tarefa", "update", {
      id: "task", data: { descricao: "Descrição" }, reason: undefined, commandId: command.commandId,
    });
    expect(mocks.recalculate).not.toHaveBeenCalled();
  });
  it("não envia nenhuma gravação quando o perfil ou a empresa muda durante a preparação", async () => {
    mocks.get.mockImplementationOnce(async () => { mocks.selected.mockReturnValue("outro-tenant"); return { id: "task", ...task }; });
    expect((await atualizarTarefa("task", { descricao: "Descrição" }, { nativeTaskCommand: command })).success).toBe(false);
    mocks.selected.mockReturnValue("tenant");
    mocks.profile.mockReturnValue({ id: "outro", status: "ativo", empresa_id: "tenant" });
    expect((await criarTarefa(task, { nativeTaskCommand: command })).success).toBe(false);
    expect(mocks.command).not.toHaveBeenCalled();
  });
  it("não altera o corpo do contrato no runtime legado", async () => {
    mocks.params.nativeSession = false;
    expect((await criarTarefa(task, { nativeTaskCommand: command })).success).toBe(true);
    expect(mocks.command.mock.calls[0][2]).not.toHaveProperty("commandId");
    expect(mocks.profile).not.toHaveBeenCalled();
  });
});
