import { describe, expect, it } from "vitest";

import {
  addDaysToDateKey,
  buildProductionOverview,
  buildTodayOperations,
  filterTodayQueue,
  getDashboardDataScope,
  localDateKey,
} from "./production-dashboard";

const today = "2026-08-03"; // segunda-feira

function task(id, overrides = {}) {
  return {
    id,
    titulo: id,
    status: "pendente",
    prioridade: "normal",
    prazo: today,
    cliente_id: "client-1",
    ciclo_mensal_id: "cycle-1",
    responsavel: "ana@next.com",
    ...overrides,
  };
}

function piece(id, overrides = {}) {
  return {
    id,
    nome_peca: id,
    status_da_peca: "briefing",
    prazo: today,
    cliente_id: "client-1",
    ciclo_mensal_id: "cycle-1",
    responsavel: "ana@next.com",
    updated_date: `${today}T10:00:00Z`,
    ...overrides,
  };
}

describe("selectors da página Hoje", () => {
  it("ordena atraso, bloqueio crítico, vencimento de hoje, prioridade alta e próximas tarefas", () => {
    const tarefas = [
      task("upcoming", { prazo: "2026-08-05" }),
      task("high", { prazo: "2026-08-20", prioridade: "alta" }),
      task("today"),
      task("dependency", { status: "pendente", prazo: "2026-08-20" }),
      task("blocked-critical", { prioridade: "urgente", dependencias: ["dependency"], prazo: "2026-08-10" }),
      task("overdue", { prazo: "2026-08-01", prioridade: "baixa" }),
    ];

    const result = buildTodayOperations({ tarefas, pecas: [], today });

    expect(result.queue.map((item) => item.task.id)).toEqual(["overdue", "blocked-critical", "today", "upcoming"]);
    expect(result.summary).toMatchObject({ dueToday: 1, overdue: 1, blocked: 1, approvals: 0 });
  });

  it("usa o próximo marco do entregável para gravação, edição e publicação", () => {
    const tarefas = [
      task("record", { tipo: "gravacao", ordem: 5, prazo: "2026-08-01" }),
      task("edit", { tipo: "edicao", ordem: 6, prazo: "2026-08-01" }),
      task("publish", { tipo: "publicacao", ordem: 7, prazo: "2026-08-01" }),
    ];
    const pecas = [
      piece("one", {
        tipo_de_peca: "reels",
        ordem_da_peca: 1,
        prazo_gravacao: "2026-08-05",
        prazo_edicao: "2026-08-07",
        prazo: "2026-08-09",
        link_brutos: "",
        link_do_arquivo: "",
      }),
      piece("two", {
        tipo_de_peca: "reels",
        ordem_da_peca: 2,
        prazo_gravacao: "2026-08-12",
        prazo_edicao: "2026-08-14",
        prazo: "2026-08-16",
        link_brutos: "",
        link_do_arquivo: "",
      }),
    ];

    const first = buildTodayOperations({ tarefas, pecas, today: "2026-08-03" });
    expect(first.queue.map((item) => [item.task.id, item.deadline])).toEqual([
      ["record", "2026-08-05"],
    ]);

    pecas[0].link_brutos = "drive://raw";
    pecas[0].link_do_arquivo = "drive://final";
    pecas[0].status_da_peca = "publicado";
    const advanced = buildTodayOperations({ tarefas, pecas, today: "2026-08-10" });
    expect(advanced.queue.map((item) => [item.task.id, item.deadline])).toEqual([
      ["record", "2026-08-12"],
    ]);
  });

  it("exclui concluídas e canceladas da fila e preserva tarefas sem prazo quando bloqueadas", () => {
    const tarefas = [
      task("done", { status: "concluida" }),
      task("cancelled", { status: "cancelada" }),
      task("blocked", { status: "bloqueada", prazo: "" }),
    ];
    const result = buildTodayOperations({ tarefas, pecas: [], today });
    expect(result.queue.map((item) => item.task.id)).toEqual(["blocked"]);
    expect(result.queue[0].isBlocked).toBe(true);
  });

  it("deriva gravações, aprovações humanas, entregas sem duplicar publicação vinculada e bloqueios", () => {
    const tarefas = [
      task("recording", { tipo: "gravacao" }),
      task("linked-publish", { tipo: "publicacao", peca_conteudo_id: "piece-1" }),
      task("standalone-publish", { tipo: "publicacao", peca_conteudo_id: "", prazo: "2026-08-06" }),
      task("blocked", { status: "bloqueada" }),
    ];
    const pecas = [
      piece("piece-1", { status_da_peca: "aguardando_aprovacao", prazo: "2026-08-04" }),
      piece("piece-2", { status_da_peca: "publicado", prazo: "2026-08-05" }),
      piece("piece-3", { status_da_peca: "producao", prazo: "2026-08-05" }),
    ];

    const result = buildTodayOperations({ tarefas, pecas, today });

    expect(result.recordings.map((item) => item.task.id)).toEqual(["recording"]);
    expect(result.approvals.map((item) => item.id)).toEqual(["piece-1"]);
    expect(result.deliveries.map((item) => item.id)).toEqual(["piece-3", "standalone-publish"]);
    expect(result.blocked.map((item) => item.task.id)).toEqual(["blocked"]);
  });

  it("inclui entregáveis vencidos abertos e ignora tarefas e entregáveis encerrados", () => {
    const tarefas = [task("done", { status: "concluida", prazo: "2026-08-01" })];
    const pecas = [
      piece("late-open", { status_da_peca: "producao", prazo: "2026-08-01" }),
      piece("due-today", { status_da_peca: "producao", prazo: today }),
      piece("late-published", { status_da_peca: "publicado", prazo: "2026-08-01" }),
    ];

    const result = buildTodayOperations({ tarefas, pecas, today });

    expect(result.queue).toEqual([]);
    expect(result.overduePieces.map((item) => item.id)).toEqual(["late-open"]);
    expect(result.dueTodayPieces.map((item) => item.id)).toEqual(["due-today"]);
    expect(result.summary).toMatchObject({ dueTodayTasks: 0, dueTodayPieces: 1, dueToday: 1, overdueTasks: 0, overduePieces: 1, overdue: 1 });
  });

  it("filtra por identidade, responsável, cliente, atraso e bloqueio", () => {
    const tarefas = [
      task("mine-overdue", { prazo: "2026-08-01", responsavel: "ANA@NEXT.COM", cliente_id: "client-1" }),
      task("other-blocked", { status: "bloqueada", responsavel: "bia@next.com", cliente_id: "client-2" }),
    ];
    const queue = buildTodayOperations({ tarefas, pecas: [], today }).queue;

    expect(filterTodayQueue(queue, { focus: "mine", owner: "all", client: "all" }, ["ana@next.com"]).map((item) => item.task.id)).toEqual(["mine-overdue"]);
    expect(filterTodayQueue(queue, { focus: "overdue", owner: "all", client: "client-1" }).map((item) => item.task.id)).toEqual(["mine-overdue"]);
    expect(filterTodayQueue(queue, { focus: "blocked", owner: "bia@next.com", client: "all" }).map((item) => item.task.id)).toEqual(["other-blocked"]);
  });
});

describe("selectors da Visão Geral", () => {
  it("calcula KPIs canônicos e ordena ciclos por saúde derivada", () => {
    const ciclos = [
      { id: "healthy", cliente_id: "client-1", status_do_ciclo: "em_andamento", prazo_do_mes: "2026-09-01" },
      { id: "late", cliente_id: "client-1", status_do_ciclo: "em_andamento", prazo_do_mes: "2026-08-31" },
      { id: "blocked", cliente_id: "client-1", status_do_ciclo: "revisao", prazo_do_mes: "2026-08-31" },
      { id: "done", cliente_id: "client-1", status_do_ciclo: "concluido", prazo_do_mes: "2026-08-01" },
    ];
    const tarefas = [
      task("healthy-task", { ciclo_mensal_id: "healthy", prazo: "2026-09-01", status: "em_andamento" }),
      task("late-task", { ciclo_mensal_id: "late", prazo: "2026-08-01" }),
      task("blocked-task", { ciclo_mensal_id: "blocked", status: "bloqueada" }),
    ];
    const pecas = [
      piece("production", { ciclo_mensal_id: "healthy", status_da_peca: "producao", prazo: "2026-09-01" }),
      piece("approval", { ciclo_mensal_id: "late", status_da_peca: "aguardando_aprovacao" }),
    ];

    const result = buildProductionOverview({ clientes: [{ id: "client-1", nome: "Cliente" }], ciclos, tarefas, pecas, today });

    expect(result.kpis).toEqual({
      activeCycles: 3,
      tasksInProgress: 1,
      overdueTasks: 1,
      overduePieces: 0,
      overdueCycles: 0,
      overdueDeadlines: 1,
      blockedTasks: 1,
      piecesInProduction: 1,
      pendingApprovals: 1,
    });
    expect(result.cycleHealth.map((item) => [item.cycle.id, item.health])).toEqual([
      ["blocked", "bloqueado"],
      ["late", "atrasado"],
      ["healthy", "saudavel"],
    ]);
  });

  it("não duplica entregáveis vencidos com o prazo vencido dos ciclos-pai", () => {
    const ciclos = [
      { id: "cycle-1", cliente_id: "client-1", status_do_ciclo: "em_andamento", prazo_do_mes: "2026-08-01" },
      { id: "cycle-2", cliente_id: "client-1", status_do_ciclo: "em_andamento", prazo_do_mes: "2026-08-01" },
    ];
    const pecas = [
      piece("one", { ciclo_mensal_id: "cycle-1", status_da_peca: "producao", prazo: "2026-08-01" }),
      piece("two", { ciclo_mensal_id: "cycle-1", status_da_peca: "producao", prazo: "2026-08-01" }),
      piece("three", { ciclo_mensal_id: "cycle-2", status_da_peca: "producao", prazo: "2026-08-01" }),
      piece("four", { ciclo_mensal_id: "cycle-2", status_da_peca: "producao", prazo: "2026-08-01" }),
    ];

    const result = buildProductionOverview({ clientes: [], ciclos, tarefas: [], pecas, today });

    expect(result.kpis).toMatchObject({ overdueTasks: 0, overduePieces: 4, overdueCycles: 2, overdueDeadlines: 4 });
    expect(result.bottlenecks.overdueDeadlines).toBe(4);
  });

  it("agrupa carga sem responsável sem transformar a visão em ranking", () => {
    const tarefas = [
      task("orphan", { responsavel: "", prazo: "2026-08-01" }),
      task("ana", { responsavel: "Ana", status: "bloqueada" }),
    ];
    const pecas = [piece("orphan-piece", { responsavel: "" })];
    const result = buildProductionOverview({ clientes: [], ciclos: [], tarefas, pecas, today });

    expect(result.workload.find((item) => item.key === "__unassigned__")).toMatchObject({
      owner: "Sem responsável",
      openTasks: 1,
      overdue: 1,
      piecesInProgress: 1,
    });
    expect(result.workload.find((item) => item.key === "ana")).toMatchObject({ blocked: 1, dueToday: 1 });
  });

  it("usa somente estados reais no funil e separa canceladas", () => {
    const pecas = [piece("one", { status_da_peca: "briefing" }), piece("two", { status_da_peca: "publicado" }), piece("three", { status_da_peca: "cancelado" })];
    const result = buildProductionOverview({ clientes: [], ciclos: [], tarefas: [], pecas, today });

    expect(result.pipeline.map((stage) => stage.value)).toEqual(["producao", "aguardando_aprovacao", "aprovado", "publicado"]);
    expect(result.pipeline.find((stage) => stage.value === "producao").count).toBe(1);
    expect(result.pipeline.find((stage) => stage.value === "publicado").count).toBe(1);
    expect(result.cancelledPieces).toBe(1);
  });

  it("calcula entregas da semana por prazo real sem duplicar tarefa vinculada à peça", () => {
    const tarefas = [
      task("linked", { tipo: "publicacao", peca_conteudo_id: "piece-1", prazo: "2026-08-04", status: "concluida" }),
      task("standalone", { tipo: "publicacao", peca_conteudo_id: "", prazo: "2026-08-05", status: "pendente" }),
      task("late", { tipo: "publicacao", peca_conteudo_id: "", prazo: "2026-08-03", status: "pendente" }),
    ];
    const pecas = [piece("piece-1", { prazo: "2026-08-04", status_da_peca: "publicado" })];
    const result = buildProductionOverview({ clientes: [], ciclos: [], tarefas, pecas, today: "2026-08-04" });

    expect(result.weeklyDeliveries).toMatchObject({ planned: 3, completed: 1, pending: 1, overdue: 1 });
  });
});

describe("datas e escopo", () => {
  it("soma dias corretamente em viradas de mês", () => {
    expect(addDaysToDateKey("2026-08-30", 3)).toBe("2026-09-02");
    expect(localDateKey(new Date(2026, 7, 3, 23, 30))).toBe("2026-08-03");
  });

  it("sinaliza contagens potencialmente truncadas", () => {
    const scope = getDashboardDataScope({ tarefas: Array.from({ length: 500 }), pecas: [] });
    expect(scope).toEqual({ limit: 500, potentiallyTruncated: true, truncated: ["tarefas"] });
  });
});
