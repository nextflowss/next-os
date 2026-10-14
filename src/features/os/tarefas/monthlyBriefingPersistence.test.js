import { beforeEach, describe, expect, it, vi } from "vitest";
import { persistMonthlyBriefing } from "./monthlyBriefingPersistence";

const cycle = { id: "cycle-gilielton", briefing_mensal: "", pautas_mes: "", mes_referencia: "2026-10" };
const task = { id: "task-briefing", descricao: "", status: "pendente" };
const briefing = "Briefing de outubro sobre aniversário da loja e aparelhos";
const pautas = "1. Aniversário da loja\n2. Bateria e garantia";

function deps(c = cycle, t = task) {
  const storage = { cycle: { ...c }, task: { ...t } };
  const updateCycle = vi.fn(async (_id, patch, opts) => {
    Object.assign(storage.cycle, patch);
    return { success: true, data: storage.cycle };
  });
  const updateTask = vi.fn(async (_id, patch, opts) => {
    Object.assign(storage.task, patch);
    return { success: true, data: storage.task };
  });
  const completeTask = vi.fn(async () => {
    Object.assign(storage.task, { status: "concluida", concluida: true });
    return { success: true, data: storage.task };
  });
  return {
    cycle: c, task: t, storage,
    updateCycle, updateTask, completeTask,
    readCycle: vi.fn(async () => ({ ...storage.cycle })),
    readTask: vi.fn(async () => ({ ...storage.task })),
  };
}
describe("persistência do briefing mensal", () => {
  it("salva o briefing e as pautas e conclui a tarefa somente após confirmar cada etapa", async () => {
    const d = deps();
    await persistMonthlyBriefing({ ...d, briefing, pautas });
    expect(d.updateCycle).toHaveBeenCalledWith(cycle.id, expect.objectContaining({
      briefing_mensal: briefing, pautas_mes: pautas,
    }), { deferProductionSync: true });
    expect(d.updateTask).toHaveBeenCalledWith(task.id, { descricao: briefing }, { deferProductionSync: true });
    expect(d.completeTask).toHaveBeenCalledWith(task.id);
    expect(d.storage.task.status).toBe("concluida");
  });

  it("não repete writes quando briefing, pautas e tarefa já estão salvos", async () => {
    const c = { ...cycle, briefing_mensal: briefing, pautas_mes: pautas };
    const t = { ...task, descricao: briefing, status: "concluida" };
    const d = deps(c, t);
    await persistMonthlyBriefing({ ...d, briefing, pautas });
    expect(d.updateCycle).not.toHaveBeenCalled();
    expect(d.updateTask).not.toHaveBeenCalled();
    expect(d.completeTask).not.toHaveBeenCalled();
  });

  it("reconhece confirmação do servidor após falha de resposta e não repete mutação", async () => {
    const d = deps();
    d.updateCycle.mockImplementation(async (_id, patch) => {
      Object.assign(d.storage.cycle, patch);
      throw new Error("Não foi possível concluir a operação.");
    });
    d.updateTask.mockImplementation(async (_id, patch) => {
      Object.assign(d.storage.task, patch);
      throw new Error("Conexão interrompida");
    });
    d.completeTask.mockImplementation(async () => {
      d.storage.task.status = "concluida";
      throw new Error("Resposta perdida");
    });
    await persistMonthlyBriefing({ ...d, briefing, pautas });
    expect(d.readCycle).toHaveBeenCalledTimes(1);
    expect(d.readTask).toHaveBeenCalledTimes(2);
    expect(d.updateCycle).toHaveBeenCalledTimes(1);
    expect(d.updateTask).toHaveBeenCalledTimes(1);
    expect(d.completeTask).toHaveBeenCalledTimes(1);
  });

  it("falha no ciclo sem confirmação não marca tarefa concluída nem inventa sucesso", async () => {
    const d = deps();
    d.updateCycle.mockRejectedValue(new Error("Temporariamente indisponível"));
    await expect(persistMonthlyBriefing({ ...d, briefing, pautas })).rejects.toMatchObject({
      stage: "cycle",
      message: expect.stringContaining("ciclo"),
    });
    expect(d.updateTask).not.toHaveBeenCalled();
    expect(d.completeTask).not.toHaveBeenCalled();
  });

  it("falha parcial após salvar ciclo informa a etapa pendente e conserva conteúdo", async () => {
    const d = deps();
    d.updateTask.mockRejectedValue(new Error("Erro na tarefa"));
    await expect(persistMonthlyBriefing({ ...d, briefing, pautas })).rejects.toMatchObject({
      stage: "task",
      message: expect.stringContaining("salvos"),
    });
    expect(d.storage.cycle.briefing_mensal).toBe(briefing);
    expect(d.completeTask).not.toHaveBeenCalled();
  });

  it("falha ao concluir não falsifica conclusão e permite repetir somente a etapa restante", async () => {
    const d = deps();
    d.completeTask.mockRejectedValueOnce(new Error("Servidor temporariamente indisponível"));
    await expect(persistMonthlyBriefing({ ...d, briefing, pautas })).rejects.toMatchObject({ stage: "completion" });
    expect(d.storage.task.status).toBe("pendente");
    const retry = deps(d.storage.cycle, d.storage.task);
    await persistMonthlyBriefing({ ...retry, briefing, pautas });
    expect(retry.updateCycle).not.toHaveBeenCalled();
    expect(retry.updateTask).not.toHaveBeenCalled();
    expect(retry.completeTask).toHaveBeenCalledTimes(1);
  });

  it("não apaga pautas existentes quando salvar sem IA recebe campo vazio", async () => {
    const c = { ...cycle, pautas_mes: "Pautas aprovadas anteriormente" };
    const d = deps(c);
    await persistMonthlyBriefing({ ...d, briefing, pautas: "" });
    expect(d.storage.cycle.pautas_mes).toBe("Pautas aprovadas anteriormente");
    expect(d.updateCycle.mock.calls[0][1]).not.toHaveProperty("pautas_mes");
  });
});