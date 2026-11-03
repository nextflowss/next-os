import { describe, expect, it } from "vitest";
import { compactMonthLabel, selectDashboardMonth } from "./monthly-dashboard";
import { buildProductionOverview } from "./production-dashboard";
import { buildManagementCharts } from "./management-charts.data";

const ciclos = [
  { id: "oct", mes_referencia: "2026-10", status_do_ciclo: "em_andamento", prazo_do_mes: "2026-10-31" },
  { id: "sep", mes_referencia: "2026-09", status_do_ciclo: "concluido", prazo_do_mes: "2026-09-30" },
];
const pecas = [
  { id: "oct-pub", ciclo_mensal_id: "oct", status_da_peca: "publicado", prazo: "2026-10-20", data_publicacao_real: "2026-11-01" },
  { id: "sep-pub", ciclo_mensal_id: "sep", status_da_peca: "publicado", prazo: "2026-09-25", data_publicacao_real: "2026-10-01" },
  { id: "oct-late", ciclo_mensal_id: "oct", status_da_peca: "producao", prazo: "2026-11-02" },
  { id: "oct-no-date", ciclo_mensal_id: "oct", status_da_peca: "aguardando_aprovacao" },
  { id: "avulso", projeto_id: "proj", status_da_peca: "producao", prazo: "2026-10-22" },
  { id: "unknown", status_da_peca: "producao" },
  { id: "archived", ciclo_mensal_id: "oct", status_da_peca: "publicado", arquivado: true },
];
const tarefas = [
  { id: "task-oct", ciclo_mensal_id: "oct", status: "em_andamento", responsavel: "Ana", prazo: "2026-10-20" },
  { id: "task-sep", ciclo_mensal_id: "sep", status: "concluida", responsavel: "Ana", prazo: "2026-09-20" },
  { id: "task-linked", peca_conteudo_id: "avulso", status: "pendente", responsavel: "Bia" },
  { id: "task-unknown", status: "pendente" },
];

describe("Visao Geral por competencia mensal", () => {
  it("nao mistura publicados de ciclos anteriores com o mes selecionado", () => {
    const data = selectDashboardMonth({ ciclos, tarefas, pecas, month: "2026-10" });
    expect(data.ciclos.map((row) => row.id)).toEqual(["oct"]);
    expect(data.pecas.map((row) => row.id)).toEqual(["oct-pub", "oct-late", "oct-no-date", "avulso"]);
    expect(data.tarefas.map((row) => row.id)).toEqual(["task-oct", "task-linked"]);
    expect(data.undated).toBe(2);
    expect(data.months).toContain("2026-09");
    expect(compactMonthLabel("2026-10")).toBe("out/26");
  });

  it("ultimos 30 dias inclui ciclo anterior ainda ativo na virada do mes", () => {
    const data = selectDashboardMonth({ ciclos, tarefas, pecas, month: "30d", today: "2026-11-03" });
    expect(data.ciclos.map((row) => row.id)).toEqual(["oct"]);
    expect(data.pecas.map((row) => row.id)).toEqual(["oct-pub", "oct-late", "oct-no-date", "avulso", "unknown"]);
    expect(data.tarefas.map((row) => row.id)).toEqual(["task-oct", "task-linked", "task-unknown"]);
    expect(data.months[0]).toBe("30d");
    expect(compactMonthLabel("30d")).toBe("30 dias");
  });

  it("mantem o mesmo conjunto para totais, grafico de etapas e prazos", () => {
    const data = selectDashboardMonth({ ciclos, tarefas, pecas, month: "2026-10" });
    const overview = buildProductionOverview({ ...data, today: "2026-10-23" });
    const charts = buildManagementCharts({ overview, pecas: data.pecas, month: "2026-10", today: "2026-10-23" });
    expect(overview.kpis.activeCycles).toBe(1);
    expect(overview.kpis.piecesInProduction).toBe(2);
    expect(overview.kpis.pendingApprovals).toBe(1);
    expect(charts.pipeline.reduce((sum, item) => sum + item.quantidade, 0)).toBe(4);
    expect(charts.deadlines.reduce((sum, item) => sum + item.previstos, 0)).toBe(4);
    expect(charts.deadlines.reduce((sum, item) => sum + item.publicados, 0)).toBe(1);
    expect(charts.deadlines.find((item) => item.key === "outside")?.previstos).toBe(1);
    expect(charts.deadlines.find((item) => item.key === "undated")?.previstos).toBe(1);
  });

  it("outro mes nao reutiliza os totais atuais e nao perde registros sem mes explicitamente", () => {
    const data = selectDashboardMonth({ ciclos, tarefas, pecas, month: "2026-09" });
    expect(data.pecas.map((row) => row.id)).toEqual(["sep-pub"]);
    expect(data.tarefas.map((row) => row.id)).toEqual(["task-sep"]);
    expect(data.undated).toBe(2);
  });

  it("usa prazo como fallback para ciclos legados, sem inventar mes para registros vazios", () => {
    const data = selectDashboardMonth({ ciclos: [{ id: "legacy", prazo_do_mes: "2026-10-31" }],
      pecas: [{ id: "p", ciclo_mensal_id: "legacy" }, { id: "empty" }], month: "2026-10" });
    expect(data.pecas.map((row) => row.id)).toEqual(["p"]);
    expect(data.undated).toBe(1);
  });
});
