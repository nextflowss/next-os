import { describe, expect, it, vi } from "vitest";
import { persistMonthlyPlanning } from "./monthlyPlanningPersistence";

const planning = "1. Aniversário da loja com aparelhos em promoção.\n2. Garantia e bateria.";
const cycle = { id: "cycle-gilielton", pautas_mes: "", status_do_ciclo: "em_andamento" };
const task = { id: "task-planning", ciclo_mensal_id: cycle.id, descricao: "", status: "pendente" };

function fixtures(c = cycle, t = task) {
  const saved = { cycle: { ...c }, task: { ...t } };
  const updateCycle = vi.fn(async (_id, patch) => {
    Object.assign(saved.cycle, patch);
    return { success: true, data: { ...saved.cycle } };
  });
  const updateTask = vi.fn(async (_id, patch) => {
    Object.assign(saved.task, patch);
    return { success: true, data: { ...saved.task } };
  });
  const completeTask = vi.fn(async () => {
    Object.assign(saved.task, { status: "concluida", concluida: true });
    return { success: true, data: { ...saved.task } };
  });
  return {
    cycle: c, task: t, saved,
    updateCycle, updateTask, completeTask,
    readCycle: vi.fn(async () => ({ ...saved.cycle })),
    readTask: vi.fn(async () => ({ ...saved.task })),
  };
}

describe("aprovacao segura do planejamento no ciclo mensal", () => {
  it("salva as pautas no ciclo e na tarefa, conclui uma vez e nao mexe no contrato", async () => {
    const deps = fixtures();
    const result = await persistMonthlyPlanning({ ...deps, planning });
    expect(result).toMatchObject({ saved: true, completed: true, recoveredAfterLostResponse: false });
    expect(deps.updateCycle).toHaveBeenCalledWith(cycle.id, { pautas_mes: planning }, { deferProductionSync: true });
    expect(deps.updateTask).toHaveBeenCalledWith(task.id, { descricao: planning }, { deferProductionSync: true });
    expect(deps.completeTask).toHaveBeenCalledWith(task.id);
    expect(deps.saved.task.status).toBe("concluida");
    expect(deps.saved.cycle.status_do_ciclo).toBe("em_andamento");
  });

  it("recupera commit ja confirmado mesmo quando o Safari perde a resposta das tres etapas", async () => {
    const deps = fixtures();
    deps.updateCycle.mockImplementation(async (_id, patch) => {
      Object.assign(deps.saved.cycle, patch);
      throw new Error("Não foi possível concluir a operação.");
    });
    deps.updateTask.mockImplementation(async (_id, patch) => {
      Object.assign(deps.saved.task, patch);
      throw new Error("Network Error");
    });
    deps.completeTask.mockImplementation(async () => {
      Object.assign(deps.saved.task, { status: "concluida", concluida: true });
      throw new Error("Network Error");
    });
    await expect(persistMonthlyPlanning({ ...deps, planning })).resolves.toMatchObject({
      saved: true, completed: true, recoveredAfterLostResponse: true,
    });
    expect(deps.readCycle).toHaveBeenCalledTimes(1);
    expect(deps.readTask).toHaveBeenCalledTimes(2);
    expect(deps.completeTask).toHaveBeenCalledTimes(1);
  });

  it("reabrir e repetir com dados ja concluidos nao faz novas gravacoes", async () => {
    const deps = fixtures(
      { ...cycle, pautas_mes: planning },
      { ...task, descricao: planning, status: "concluida" },
    );
    await persistMonthlyPlanning({ ...deps, planning });
    expect(deps.updateCycle).not.toHaveBeenCalled();
    expect(deps.updateTask).not.toHaveBeenCalled();
    expect(deps.completeTask).not.toHaveBeenCalled();
  });

  it("nao conclui tarefa quando nao consegue confirmar a gravacao das pautas", async () => {
    const deps = fixtures();
    deps.updateCycle.mockRejectedValue(new Error("servidor indisponivel"));
    await expect(persistMonthlyPlanning({ ...deps, planning })).rejects.toMatchObject({ stage: "cycle" });
    expect(deps.updateTask).not.toHaveBeenCalled();
    expect(deps.completeTask).not.toHaveBeenCalled();
  });

  it("retoma somente a etapa que falhou apos parcial confirmado", async () => {
    const deps = fixtures();
    deps.completeTask.mockRejectedValueOnce(new Error("Network Error"));
    await expect(persistMonthlyPlanning({ ...deps, planning })).rejects.toMatchObject({ stage: "completion" });
    expect(deps.saved.cycle.pautas_mes).toBe(planning);
    expect(deps.saved.task.descricao).toBe(planning);
    const second = fixtures(deps.saved.cycle, deps.saved.task);
    await persistMonthlyPlanning({ ...second, planning });
    expect(second.updateCycle).not.toHaveBeenCalled();
    expect(second.updateTask).not.toHaveBeenCalled();
    expect(second.completeTask).toHaveBeenCalledTimes(1);
  });

  it("se a tarefa ja foi concluida, mudar pautas atualiza texto mas nao reabre nem conclui outra vez", async () => {
    const deps = fixtures(
      { ...cycle, pautas_mes: "Pautas anteriores" },
      { ...task, descricao: "Pautas anteriores", status: "concluida" },
    );
    await persistMonthlyPlanning({ ...deps, planning });
    expect(deps.updateCycle).toHaveBeenCalledTimes(1);
    expect(deps.updateTask).toHaveBeenCalledTimes(1);
    expect(deps.completeTask).not.toHaveBeenCalled();
    expect(deps.saved.task.status).toBe("concluida");
  });

  it("rejeita tarefa de outro ciclo antes de modificar informacoes", async () => {
    const deps = fixtures(cycle, { ...task, ciclo_mensal_id: "outro-ciclo" });
    await expect(persistMonthlyPlanning({ ...deps, planning })).rejects.toMatchObject({ stage: "input" });
    expect(deps.updateCycle).not.toHaveBeenCalled();
  });
});
