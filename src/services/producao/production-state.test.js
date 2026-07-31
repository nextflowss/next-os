import { describe, expect, it } from "vitest";
import {
  buildCycleOperationalSummary,
  deriveCycleOperationalHealth,
  getEffectiveTaskStatus,
  isPiecePublished,
  isTaskComplete,
} from "./production-state";

describe("production state selectors", () => {
  it("prioriza status canÃ´nico em vez dos booleanos legados", () => {
    expect(isTaskComplete({ status: "pendente", concluida: true })).toBe(false);
    expect(isTaskComplete({ status: "concluida", concluida: false })).toBe(true);
    expect(isPiecePublished({ status_da_peca: "aprovado", publicado: true })).toBe(false);
    expect(isPiecePublished({ status_da_peca: "publicado", publicado: false })).toBe(true);
  });

  it("deriva bloqueio por dependÃªncia sem duplicar o status persistido", () => {
    const task = { id: "task-2", status: "pendente", dependencias: ["task-1"] };
    expect(getEffectiveTaskStatus(task, [task, { id: "task-1", status: "pendente" }])).toBe("bloqueada");
    expect(getEffectiveTaskStatus(task, [task, { id: "task-1", status: "concluida" }])).toBe("pendente");
  });

  it("separa saÃºde operacional do status do ciclo", () => {
    const cycle = { id: "cycle-1", status_do_ciclo: "em_andamento" };
    const tasks = [{ id: "task-1", ciclo_mensal_id: "cycle-1", status: "pendente", prazo: "2027-04-01" }];
    const summary = buildCycleOperationalSummary(cycle, tasks, [], new Date("2027-04-10T12:00:00Z"));
    expect(summary.health).toBe("atrasado");
    expect(summary.overdue).toBe(1);
    expect(deriveCycleOperationalHealth({ cycle: { ...cycle, status_do_ciclo: "concluido" }, tasks, now: new Date("2027-04-10T12:00:00Z") })).toBe("concluido");
  });
});
