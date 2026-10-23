import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("recharts", () => {
  const Layout = ({ children }) => <div>{children}</div>;
  const Empty = () => null;
  return {
    ResponsiveContainer: Layout, BarChart: Layout, LineChart: Layout, PieChart: Layout,
    CartesianGrid: Empty, XAxis: Empty, YAxis: Empty, Cell: Empty,
    Bar: Layout, Line: Empty, Pie: Layout,
    Tooltip: ({ cursor, contentStyle, itemStyle, labelStyle }) =>
      <output data-testid="tooltip-style"
        data-cursor={String(cursor)}
        data-bg={contentStyle?.background}
        data-itemcolor={itemStyle?.color}
        data-labelcolor={labelStyle?.color} />,
  };
});

import { CycleHealthChart, DeadlineTrendChart, PipelineChart, TeamWorkloadChart } from "./ManagementCharts";

afterEach(cleanup);

describe("graficos legiveis no tema escuro", () => {
  const cases = [
    { chart: <DeadlineTrendChart hasData items={[{ semana: "19/10", previstos: 3, publicados: 2 }]} /> },
    { chart: <CycleHealthChart items={[{ status: "saudavel", label: "Saudaveis", quantidade: 2 }]} /> },
    { chart: <PipelineChart items={[{ status: "Publicadas", quantidade: 30 }]} /> },
    { chart: <TeamWorkloadChart items={[{ name: "Joao", openTasks: 3, overdue: 0 }]} /> },
  ];

  it.each(cases)("mantem tooltip escuro e sem faixa de selecao", ({ chart }) => {
    const { container } = render(chart);
    const tooltip = screen.getByTestId("tooltip-style");
    expect(tooltip.getAttribute("data-cursor")).toBe("false");
    expect(tooltip.getAttribute("data-bg")).toBe("#111318");
    expect(tooltip.getAttribute("data-itemcolor")).toBe("#f8fafc");
    expect(tooltip.getAttribute("data-labelcolor")).toBe("#cbd5e1");
    expect(container.querySelector(".os-management-chart")).toBeTruthy();
  });
});
