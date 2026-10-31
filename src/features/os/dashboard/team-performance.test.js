import { describe, expect, it } from "vitest";
import { buildTeamPerformance } from "./team-performance";

describe("desempenho da equipe", () => {
  it("ranqueia por prazo, não por quantidade de horas", () => {
    const result = buildTeamPerformance({
      today: "2026-10-31",
      responsibleDirectory: [
        { id: "u1", nome: "Ana", status: "ativo" },
        { id: "u2", nome: "Bruno", status: "ativo" },
      ],
      tasks: [
        { id: "t1", responsavel_id: "u1", status: "concluida", concluida: true, prazo: "2026-10-10", data_conclusao: "2026-10-09" },
        { id: "t2", responsavel_id: "u1", status: "concluida", concluida: true, prazo: "2026-10-20", data_conclusao: "2026-10-20" },
        { id: "t3", responsavel_id: "u2", status: "concluida", concluida: true, prazo: "2026-10-10", data_conclusao: "2026-10-12" },
        { id: "t4", responsavel_id: "u2", status: "pendente", prazo: "2026-10-20" },
      ],
      entries: [
        { usuario_acesso_id: "u1", duracao_minutos: 60 },
        { usuario_acesso_id: "u2", duracao_minutos: 600 },
      ],
    });
    expect(result.rows[0]).toMatchObject({ name: "Ana", deadlineRate: 100, rank: 1, actualMinutes: 60 });
    expect(result.rows[1]).toMatchObject({ name: "Bruno", deadlineRate: 0, rank: 2, actualMinutes: 600, overdueOpen: 1 });
  });

  it("exclui conclusão sem data do índice de prazo", () => {
    const result = buildTeamPerformance({
      today: "2026-10-31",
      tasks: [
        { id: "t1", responsavel_id: "u1", responsavel: "Ana", status: "concluida", concluida: true, prazo: "2026-10-10", data_conclusao: "" },
      ],
    });
    expect(result.rows[0]).toMatchObject({ completedTasks: 1, unverifiedCompleted: 1, evaluatedDeadlines: 0, deadlineRate: null, rank: null, sampleLabel: "Sem amostra" });
  });

  it("marca amostra baixa e tarefas compartilhadas", () => {
    const result = buildTeamPerformance({
      today: "2026-10-31",
      responsibleDirectory: [{ id: "u1", nome: "Ana", status: "ativo" }, { id: "u2", nome: "Bruno", status: "ativo" }],
      tasks: [
        { id: "t1", responsaveis_ids: ["u1", "u2"], status: "concluida", concluida: true, prazo: "2026-10-10", data_conclusao: "2026-10-10" },
      ],
    });
    expect(result.rows).toHaveLength(2);
    expect(result.rows.every((row) => row.sharedTasks === 1 && row.sampleLow === true && row.sampleLabel === "Amostra baixa")).toBe(true);
    expect(result.summary.assignedTasks).toBe(1);
  });

  it("ignora tarefas canceladas e apontamentos arquivados", () => {
    const result = buildTeamPerformance({
      today: "2026-10-31",
      tasks: [
        { id: "t1", responsavel_id: "u1", status: "cancelada", prazo: "2026-10-01" },
        { id: "t2", responsavel_id: "u1", status: "pendente", prazo: "2026-11-01" },
      ],
      entries: [
        { usuario_acesso_id: "u1", duracao_minutos: 60 },
        { usuario_acesso_id: "u1", duracao_minutos: 300, arquivado: true },
      ],
    });
    expect(result.rows[0]).toMatchObject({ assignedTasks: 1, actualMinutes: 60, deadlineRate: null });
    expect(result.summary.assignedTasks).toBe(1);
  });

  it("usa menos atrasos e depois volume concluído como desempate", () => {
    const result = buildTeamPerformance({
      today: "2026-10-31",
      responsibleDirectory: [{ id: "u1", nome: "Ana" }, { id: "u2", nome: "Bruno" }],
      tasks: [
        { id: "a1", responsavel_id: "u1", status: "concluida", concluida: true, prazo: "2026-10-10", data_conclusao: "2026-10-10" },
        { id: "a2", responsavel_id: "u1", status: "concluida", concluida: true, prazo: "2026-10-11", data_conclusao: "2026-10-11" },
        { id: "b1", responsavel_id: "u2", status: "concluida", concluida: true, prazo: "2026-10-10", data_conclusao: "2026-10-10" },
      ],
    });
    expect(result.rows.map((row) => row.name)).toEqual(["Ana", "Bruno"]);
  });
});
