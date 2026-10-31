import { describe, expect, it } from "vitest";
import { buildTimePerformance, formatTrackedMinutes } from "./time-performance";

describe("desempenho de horas reais", () => {
  it("soma realizado sem duplicar estimativa por múltiplos apontamentos", () => {
    const result = buildTimePerformance({
      tasks: [
        { id: "t1", titulo: "Editar", projeto_id: "p1", estimativa_horas: 2 },
        { id: "t2", titulo: "Revisar", projeto_id: "p1", estimativa_horas: 1 },
      ],
      projects: [{ id: "p1", nome_projeto: "Projeto A" }],
      entries: [
        { id: "e1", tarefa_id: "t1", projeto_id: "p1", usuario_acesso_id: "u1", usuario_nome_snapshot: "Julio", duracao_minutos: 60 },
        { id: "e2", tarefa_id: "t1", projeto_id: "p1", usuario_acesso_id: "u1", usuario_nome_snapshot: "Julio", duracao_minutos: 45 },
        { id: "e3", tarefa_id: "t2", projeto_id: "p1", usuario_acesso_id: "u2", usuario_nome_snapshot: "Douglas", duracao_minutos: 75 },
      ],
    });
    expect(result.totalActualMinutes).toBe(180);
    expect(result.totalEstimatedMinutes).toBe(180);
    expect(result.byTask.find((item) => item.id === "t1")).toMatchObject({ actualMinutes: 105, estimatedMinutes: 120, status: "dentro" });
    expect(result.byProject[0]).toMatchObject({ actualMinutes: 180, estimatedMinutes: 180, taskCount: 2 });
    expect(result.byOwner.map((item) => [item.name, item.actualMinutes])).toEqual([["Julio", 105], ["Douglas", 75]]);
  });

  it("não inventa eficiência quando não existe estimativa", () => {
    const result = buildTimePerformance({
      tasks: [{ id: "t1", titulo: "Tarefa sem previsão" }],
      entries: [{ tarefa_id: "t1", usuario_acesso_id: "u1", usuario_nome_snapshot: "Julio", duracao_minutos: 90 }],
    });
    expect(result.totalEstimatedMinutes).toBe(0);
    expect(result.overall.status).toBe("sem_estimativa");
    expect(result.byTask[0].status).toBe("sem_estimativa");
  });

  it("ignora apontamentos arquivados", () => {
    const result = buildTimePerformance({ entries: [
      { tarefa_id: "t1", usuario_acesso_id: "u1", duracao_minutos: 60 },
      { tarefa_id: "t1", usuario_acesso_id: "u1", duracao_minutos: 120, arquivado: true },
    ] });
    expect(result.totalActualMinutes).toBe(60);
  });

  it("formata minutos para leitura operacional", () => {
    expect(formatTrackedMinutes(45)).toBe("45min");
    expect(formatTrackedMinutes(60)).toBe("1h");
    expect(formatTrackedMinutes(135)).toBe("2h 15min");
  });
});
