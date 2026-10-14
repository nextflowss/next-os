import { describe, expect, it, vi } from "vitest";
import { canQuickStartTask, inProgressTaskPatch, startTaskFast } from "./quick-task-status.service";

describe("troca rapida de Pendente para Em andamento", () => {
  it("envia um unico comando autorizado sem consulta previa e preserva o prazo", async () => {
    const command = vi.fn(async (_resource, _operation, options) => ({
      id: options.id, ...options.data, prazo: "2026-10-31",
    }));
    const task = { id: "task-roteiros", status: "pendente", tipo: "roteiro", prazo: "2026-10-31" };
    const saved = await startTaskFast(task, { command, now: new Date("2026-10-14T16:41:00Z") });
    expect(command).toHaveBeenCalledTimes(1);
    expect(command).toHaveBeenCalledWith("Tarefa", "update", {
      id: "task-roteiros",
      data: { status: "em_andamento", concluida: false, data_inicio: "2026-10-14T16:41:00.000Z" },
    });
    expect(saved).toMatchObject({ id: task.id, status: "em_andamento", prazo: "2026-10-31" });
    expect(task.status).toBe("pendente");
  });

  it("reserva o atalho para tarefas sem handoff especial", () => {
    const base = { id: "task", status: "pendente", tipo: "roteiro" };
    expect(canQuickStartTask(base, "em_andamento")).toBe(true);
    expect(canQuickStartTask({ ...base, tipo: "edicao" }, "em_andamento")).toBe(false);
    expect(canQuickStartTask({ ...base, tipo: "producao", projeto_id: "project" }, "em_andamento")).toBe(false);
    expect(canQuickStartTask(base, "concluida")).toBe(false);
    expect(canQuickStartTask({ ...base, status: "concluida" }, "em_andamento")).toBe(false);
  });

  it("nao substitui a data de inicio original", () => {
    expect(inProgressTaskPatch({ data_inicio: "2026-10-01T11:00:00Z" }, new Date("2026-10-14")))
      .toMatchObject({ data_inicio: "2026-10-01T11:00:00Z" });
  });

  it("nao usa atalho para tarefas ja iniciadas ou concluidas", async () => {
    const command = vi.fn();
    await expect(startTaskFast({ id: "one", status: "concluida" }, { command })).rejects.toThrow();
    await expect(startTaskFast({ id: "two", status: "em_andamento" }, { command })).rejects.toThrow();
    await expect(startTaskFast({ status: "pendente" }, { command })).rejects.toThrow();
    expect(command).not.toHaveBeenCalled();
  });

  it("propaga recusa do backend para restaurar o estado na interface", async () => {
    const command = vi.fn(async () => { throw new Error("Network Error"); });
    await expect(startTaskFast({ id: "task", status: "pendente" }, { command }))
      .rejects.toThrow("Network Error");
    expect(command).toHaveBeenCalledTimes(1);
  });
});
