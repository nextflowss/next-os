import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearPerformanceMetrics, getPerformanceMetrics, recordPerformanceMetric, setPerformanceScope } from "./performance-metrics.service";

beforeEach(() => {
  vi.useFakeTimers();
  window.history.replaceState({}, "", "/os/tarefas");
  setPerformanceScope("");
  sessionStorage.clear();
  setPerformanceScope("tenant-1", "user-1");
});
afterEach(() => {
  clearPerformanceMetrics();
  setPerformanceScope("");
  vi.useRealTimers();
  sessionStorage.clear();
});

describe("monitoramento leve de desempenho do Next OS", () => {
  it("agrega latencias percentis, falhas, 429 e retries sem chamadas externas", () => {
    for (const elapsedMs of [100, 200, 300, 400, 900]) {
      recordPerformanceMetric({ kind: "gateway", operation: "nextosAuthorizedData.list_resources",
        elapsedMs, rateLimits: elapsedMs === 900 ? 2 : 0, retries: elapsedMs === 900 ? 2 : 0, failed: elapsedMs === 900 });
    }
    const summary = getPerformanceMetrics();
    expect(summary.totals).toEqual({ requests: 5, rateLimits: 2, errors: 1, retries: 2 });
    expect(summary.rows[0]).toMatchObject({ p50: 300, p95: 900, count: 5 });
    expect(sessionStorage.getItem("nextos:performance-session:v1")).toBeNull();
    vi.advanceTimersByTime(650);
    expect(sessionStorage.getItem("nextos:performance-session:v1")).toContain("list_resources");
  });

  it("nao coleta metricas antes da autorizacao ou em pagina publica", () => {
    window.history.replaceState({}, "", "/acompanhar/token-secreto");
    recordPerformanceMetric({ kind: "gateway", operation: "nextosAuthorizedData.list_resources", elapsedMs: 123 });
    expect(getPerformanceMetrics().rows).toHaveLength(0);
    window.history.replaceState({}, "", "/os/tarefas");
    setPerformanceScope("");
    recordPerformanceMetric({ kind: "gateway", operation: "nextosAuthorizedData.list_resources", elapsedMs: 456 });
    expect(getPerformanceMetrics().rows).toHaveLength(0);
  });

  it("rejeita IDs e URLs fornecidos como nome da metrica e preserva so operacoes permitidas", () => {
    recordPerformanceMetric({ kind: "gateway", operation: "https://empresa.test?senha=SECRET", elapsedMs: 100 });
    recordPerformanceMetric({ kind: "external", operation: "query", elapsedMs: 100 });
    recordPerformanceMetric({ kind: "screen", operation: "tarefas.primeiros_dados", elapsedMs: 750 });
    expect(getPerformanceMetrics().rows).toHaveLength(1);
    vi.advanceTimersByTime(650);
    const raw = sessionStorage.getItem("nextos:performance-session:v1");
    expect(raw).not.toContain("SECRET");
    expect(raw).toContain("tarefas.primeiros_dados");
  });

  it("troca de empresa ou usuario apaga a sessao anterior sem misturar medições", () => {
    recordPerformanceMetric({ kind: "screen", operation: "ciclos.primeiros_dados", elapsedMs: 500 });
    vi.advanceTimersByTime(650);
    expect(getPerformanceMetrics().rows).toHaveLength(1);
    setPerformanceScope("tenant-2", "user-1");
    expect(getPerformanceMetrics().rows).toHaveLength(0);
    expect(sessionStorage.getItem("nextos:performance-session:v1")).toBeNull();
    recordPerformanceMetric({ kind: "screen", operation: "tarefas.primeiros_dados", elapsedMs: 200 });
    setPerformanceScope("tenant-2", "user-2");
    expect(getPerformanceMetrics().rows).toHaveLength(0);
  });

  it("nao dispara persistencias infinitas e limpar metricas cancela escrita pendente", () => {
    for (let i = 0; i < 180; i++) {
      recordPerformanceMetric({ kind: "screen", operation: "tarefas.primeiros_dados", elapsedMs: i });
    }
    expect(getPerformanceMetrics().rows[0].count).toBe(180);
    expect(getPerformanceMetrics().rows[0].p95).toBe(176);
    clearPerformanceMetrics();
    vi.advanceTimersByTime(2000);
    expect(sessionStorage.getItem("nextos:performance-session:v1")).toBeNull();
  });
});
