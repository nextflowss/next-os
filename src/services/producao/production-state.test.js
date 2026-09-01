import { describe, expect, it } from "vitest";
import {
  buildCycleOperationalSummary,
  deriveCycleOperationalHealth,
  formatCycleOperationalIssues,
  getEffectiveTaskStatus,
  isPiecePublished,
  isTaskComplete,
} from "./production-state";

describe("production state selectors", () => {
  it("prioriza status canônico em vez dos booleanos legados", () => {
    expect(isTaskComplete({ status: "pendente", concluida: true })).toBe(false);
    expect(isTaskComplete({ status: "concluida", concluida: false })).toBe(true);
    expect(isPiecePublished({ status_da_peca: "aprovado", publicado: true })).toBe(false);
    expect(isPiecePublished({ status_da_peca: "publicado", publicado: false })).toBe(true);
  });

  it("deriva bloqueio por dependência sem duplicar o status persistido", () => {
    const task = { id: "task-2", status: "pendente", dependencias: ["task-1"] };
    expect(getEffectiveTaskStatus(task, [task, { id: "task-1", status: "pendente" }])).toBe("bloqueada");
    expect(getEffectiveTaskStatus(task, [task, { id: "task-1", status: "concluida" }])).toBe("pendente");
  });

  it("separa saúde operacional do status do ciclo", () => {
    const cycle = { id: "cycle-1", status_do_ciclo: "em_andamento" };
    const tasks = [{ id: "task-1", ciclo_mensal_id: "cycle-1", status: "pendente", prazo: "2027-04-01" }];
    const summary = buildCycleOperationalSummary(cycle, tasks, [], new Date("2027-04-10T12:00:00Z"));
    expect(summary.health).toBe("atrasado");
    expect(summary.overdue).toBe(1);
    expect(summary.overdueTasks).toBe(1);
    expect(summary.overduePieces).toBe(0);
    expect(deriveCycleOperationalHealth({ cycle: { ...cycle, status_do_ciclo: "concluido" }, tasks, now: new Date("2027-04-10T12:00:00Z") })).toBe("concluido");
  });

  it("considera prazo do ciclo e entregáveis abertos na saúde operacional", () => {
    const now = new Date("2027-04-10T12:00:00Z");
    const cycle = { id: "cycle-1", status_do_ciclo: "em_andamento", prazo_do_mes: "2027-04-05" };
    const pieces = [{ id: "piece-1", ciclo_mensal_id: "cycle-1", status_da_peca: "producao", prazo: "2027-04-08" }];
    const summary = buildCycleOperationalSummary(cycle, [], pieces, now);
    expect(summary.health).toBe("atrasado");
    expect(summary.cycleOverdue).toBe(true);
    expect(summary.overdue).toBe(1);
    expect(summary.overduePieces).toBe(1);
  });

  it("descreve atrasos por tipo de item sem sugerir que entregáveis são tarefas", () => {
    expect(formatCycleOperationalIssues({ overdueTasks: 0, overduePieces: 3, blocked: 0 })).toBe("3 entregáveis atrasados");
    expect(formatCycleOperationalIssues({ overdueTasks: 1, overduePieces: 1, blocked: 1 })).toBe("1 tarefa atrasada · 1 entregável atrasado · 1 tarefa bloqueada");
    expect(formatCycleOperationalIssues({})).toBe("Nenhum atraso ou bloqueio");
  });

  it("ignora entregável encerrado e sinaliza atenção quando o prazo do ciclo está próximo", () => {
    const now = new Date("2027-04-10T12:00:00Z");
    const cycle = { id: "cycle-1", status_do_ciclo: "em_andamento", prazo_do_mes: "2027-04-12" };
    const pieces = [{ id: "piece-1", ciclo_mensal_id: "cycle-1", status_da_peca: "publicado", prazo: "2027-04-01" }];
    const summary = buildCycleOperationalSummary(cycle, [], pieces, now);
    expect(summary.health).toBe("atencao");
    expect(summary.overduePieces).toBe(0);
  });
});
