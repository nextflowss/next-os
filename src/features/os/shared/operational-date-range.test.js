import { describe, expect, it } from "vitest";
import {
  businessDateKey, daysBefore, localDateKey, recordMatchesDateRange, resolveOperationalDateRange, validDateKey,
} from "./operational-date-range";

describe("filtros por periodo operacional", () => {
  const today = "2026-11-18";
  it("mantém o dia civil em Fortaleza na virada UTC", () => {
    expect(businessDateKey(new Date("2026-12-01T02:59:59Z"))).toBe("2026-11-30");
    expect(businessDateKey(new Date("2026-12-01T03:00:00Z"))).toBe("2026-12-01");
  });
  it("calcula ultimos 7, 15 e 30 dias incluindo o dia atual sem fusos", () => {
    expect(resolveOperationalDateRange("7d", { today })).toEqual({ start: "2026-11-12", end: today });
    expect(resolveOperationalDateRange("15d", { today })).toEqual({ start: "2026-11-04", end: today });
    expect(resolveOperationalDateRange("30d", { today })).toEqual({ start: "2026-10-20", end: today });
    expect(daysBefore("2026-03-01", 1)).toBe("2026-02-28");
    expect(localDateKey(new Date(2026, 10, 18, 23, 30))).toBe(today);
  });

  it("aceita periodo personalizado e rejeita datas invalidas ou invertidas", () => {
    expect(resolveOperationalDateRange("custom", { from: "2026-10-19", to: "2026-11-18" }))
      .toEqual({ start: "2026-10-19", end: "2026-11-18" });
    expect(resolveOperationalDateRange("custom", { from: "2026-11-19", to: "2026-11-18" })).toEqual({ invalid: true });
    expect(resolveOperationalDateRange("custom", { from: "", to: "2026-11-18" })).toEqual({ invalid: true });
    expect(validDateKey("2026-02-31")).toBe("");
  });

  it("filtra tarefas pelo prazo individual, e nao pelo mes de referencia", () => {
    const cycle = { periodo_inicio: "2026-11-01", periodo_fim: "2026-11-30", mes_referencia: "2026-11" };
    const task = { prazo: "2026-11-02", ciclo_mensal_id: "cycle" };
    expect(recordMatchesDateRange(task, "7d", { today, cycle })).toBe(false);
    expect(recordMatchesDateRange({ ...task, prazo: "2026-11-16" }, "7d", { today, cycle })).toBe(true);
    expect(recordMatchesDateRange(task, "30d", { today, cycle })).toBe(true);
  });

  it("filtra entregaveis publicados pela data real e demais pecas por prazo previsto", () => {
    const published = { status_da_peca: "publicado", data_publicacao_prevista: "2026-10-01", data_publicacao_real: "2026-11-16" };
    expect(recordMatchesDateRange(published, "7d", { today, kind: "piece" })).toBe(true);
    const planned = { status_da_peca: "aprovado", data_publicacao_prevista: "2026-11-23" };
    expect(recordMatchesDateRange(planned, "7d", { today, kind: "piece" })).toBe(false);
    expect(recordMatchesDateRange(planned, "custom", { from: "2026-11-19", to: "2026-11-30", kind: "piece" })).toBe(true);
  });

  it("ciclos e projetos antigos sem prazo individual usam intervalo so como fallback", () => {
    const piece = { status_da_peca: "producao" };
    const cycle = { periodo_inicio: "2026-10-19", periodo_fim: "2026-11-18" };
    expect(recordMatchesDateRange(piece, "7d", { today, cycle, kind: "piece" })).toBe(true);
    expect(recordMatchesDateRange(piece, "custom", { from: "2026-09-01", to: "2026-09-30", cycle, kind: "piece" })).toBe(false);
    expect(recordMatchesDateRange(piece, "7d", { today, cycle: { mes_referencia: "2026-11" }, kind: "piece" })).toBe(true);
    expect(recordMatchesDateRange(piece, "7d", { today, project: { data_inicio: "2026-11-17" }, kind: "piece" })).toBe(true);
  });
});
