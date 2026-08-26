import { describe, expect, it } from "vitest";
import { buildCashChartData, buildDailyCashSessions } from "./cashDashboard";

describe("caixa diário", () => {
  it("só abre o caixa quando há lançamento e fecha dias anteriores às 23:59", () => {
    const items = [
      { id: "1", natureza: "entrada_avulsa", status_pagamento: "pago", tipo_movimento: "entrada", data_pagamento: "2026-08-24", created_date: "2026-08-24T09:12:00", total_previsto: 100 },
    ];
    const sessions = buildDailyCashSessions(items, { days: 3, referenceDate: "2026-08-25" });
    expect(sessions.map((item) => [item.date, item.status])).toEqual([
      ["2026-08-25", "nao_aberto"],
      ["2026-08-24", "fechado"],
      ["2026-08-23", "nao_aberto"],
    ]);
    expect(sessions[0].openedAt).toBe("");
    expect(sessions[1].openedAt).toBe("2026-08-24T09:12:00");
    expect(sessions[1].closedAt).toContain("23:59:59");
  });

  it("mantém dias sem movimento como não abertos e soma entradas, saídas e usuários", () => {
    const items = [
      { id: "1", natureza: "entrada_avulsa", status_pagamento: "pago", tipo_movimento: "entrada", data_pagamento: "2026-08-25", total_previsto: 500, lancado_por_nome: "João" },
      { id: "2", natureza: "saida_avulsa", status_pagamento: "pago", tipo_movimento: "saida", data_pagamento: "2026-08-25", total_previsto: 120, lancado_por_nome: "Maria" },
    ];
    const sessions = buildDailyCashSessions(items, { days: 2, referenceDate: "2026-08-25" });
    expect(sessions[0]).toMatchObject({ entradas: 500, saidas: 120, saldo: 380, users: ["João", "Maria"] });
    expect(sessions[1].movements).toEqual([]);
    expect(sessions[1].status).toBe("nao_aberto");
    expect(sessions[1].openedAt).toBe("");
    expect(sessions[1].saldo).toBe(0);
  });

  it("gera série cronológica para o gráfico", () => {
    const sessions = buildDailyCashSessions([], { days: 3, referenceDate: "2026-08-25" });
    expect(buildCashChartData(sessions, 3).map((item) => item.date)).toEqual(["23/08", "24/08", "25/08"]);
  });
});
