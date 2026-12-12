import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MetricGrid } from "./MetricGrid";

afterEach(cleanup);
describe("Indicadores responsivos por quantidade e largura do valor", () => {
  it("quatro contadores pequenos cabem em uma linha no mobile", () => {
    render(<MetricGrid items={[
      { label: "Total", value: 8 },
      { label: "Produção", value: 3 },
      { label: "Aguardando cliente", value: 2 },
      { label: "Publicadas", value: 3 },
    ]} />);
    expect(screen.getByTestId("os-metric-grid").className).toContain("grid-cols-4");
    expect(screen.getByText("Aguardando")).toBeTruthy();
    expect(screen.getByTitle("Aguardando cliente")).toBeTruthy();
  });
  it("seis contadores usam tres por linha", () => {
    const labels = ["Total", "Leads", "Ativos", "Pausados", "Encerrados", "Com contratos"];
    render(<MetricGrid items={labels.map((label, index) => ({ label, value: index }))} />);
    expect(screen.getByTestId("os-metric-grid").className).toContain("grid-cols-3");
    expect(screen.getByTitle("Com contratos")).toBeTruthy();
  });
  it("seis valores longos mantêm duas colunas e rótulos sem truncamento", () => {
    render(<MetricGrid items={Array.from({length:6},(_,i)=>({label:"Indicador "+i,value:"R$ 1.234.567,89"}))} />);
    expect(screen.getByTestId("os-metric-grid").className).toContain("grid-cols-2");
    expect(screen.getByText("Indicador 0").className).not.toContain("line-clamp");
  });
  it("quatro valores monetarios longos nao sao espremidos", () => {
    render(<MetricGrid items={[
      { label: "Receita", value: "R$ 125.890,00" },
      { label: "Caixa", value: "R$ 32.000,00" },
      { label: "Saida", value: "R$ 10.000,00" },
      { label: "Saldo", value: "R$ 22.000,00" },
    ]} />);
    expect(screen.getByTestId("os-metric-grid").className).toContain("grid-cols-2");
  });
});
