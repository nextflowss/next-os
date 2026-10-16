import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PerformanceMetricsPanel } from "./PerformanceMetricsPanel";
import { clearPerformanceMetrics, recordPerformanceMetric, setPerformanceScope } from "@/services/diagnostics/performance-metrics.service";

beforeEach(() => {
  window.history.replaceState({}, "", "/os/config/eventos");
  setPerformanceScope("tenant-1", "user-1");
  clearPerformanceMetrics();
});
afterEach(() => {
  setPerformanceScope("");
  sessionStorage.clear();
});

describe("painel local de desempenho", () => {
  it("mostra amostras reais da sessao e permite atualizar sem rede", () => {
    recordPerformanceMetric({ kind: "screen", operation: "tarefas.primeiros_dados", elapsedMs: 180 });
    recordPerformanceMetric({ kind: "gateway", operation: "nextosAuthorizedData.list_resources", elapsedMs: 480, rateLimits: 1, retries: 2 });
    render(<PerformanceMetricsPanel />);
    expect(screen.getByText("Tarefas · primeiros dados")).toBeTruthy();
    expect(screen.getByText("Respostas 429 observadas")).toBeTruthy();
    const rowsBefore = screen.getAllByRole("row").length;
    recordPerformanceMetric({ kind: "screen", operation: "ciclos.primeiros_dados", elapsedMs: 200 });
    fireEvent.click(screen.getByRole("button", { name: /Atualizar métricas/i }));
    expect(screen.getByText("Ciclos · primeiros dados")).toBeTruthy();
    expect(screen.getAllByRole("row").length).toBe(rowsBefore + 1);
  });

  it("botao limpar remove os dados locais sem interromper o painel", () => {
    recordPerformanceMetric({ kind: "screen", operation: "tarefas.primeiros_dados", elapsedMs: 180 });
    render(<PerformanceMetricsPanel />);
    fireEvent.click(screen.getByRole("button", { name: /Limpar medições/i }));
    expect(screen.getByText(/Ainda não há medições neste acesso/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Limpar medições/i }).disabled).toBe(true);
  });
});
