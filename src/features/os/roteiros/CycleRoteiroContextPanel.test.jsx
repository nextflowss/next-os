import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CycleRoteiroContextPanel } from "./CycleRoteiroContextPanel";

const cycle = {
  id: "cycle-zephones",
  mes_referencia: "2026-10",
  periodo_inicio: "2026-10-01",
  periodo_fim: "2026-10-31",
  briefing_mensal: "**Objetivo:** aniversário da loja e compra de iPhones.",
  pautas_mes: "1. Aniversário da loja\n2. Câmera\n3. Bateria\n4. Garantia\n5. Upgrade\n6. Preços\n7. Demonstração",
};

describe("Planejamento mensal acima do chat", () => {
  it("mostra nome completo, mês, contadores separados e ações em áreas próprias", () => {
    const onGenerate = vi.fn();
    render(<CycleRoteiroContextPanel
      ciclo={cycle} clienteNome="Zéphones · Gilielton Sousa Silva"
      plan={{ mode: "task", total: 8, generated: 0, pendingCount: 8, canGenerate: true }}
      onGenerate={onGenerate}
    />);
    expect(screen.getByText("Planejamento do período")).toBeTruthy();
    expect(screen.getByText("Zéphones · Gilielton Sousa Silva").textContent).toBe("Zéphones · Gilielton Sousa Silva");
    expect(screen.getByText("01/10 a 31/10")).toBeTruthy();
    expect(screen.getByText("7 pautas; 0 gerados · 8 pendentes")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Gerar 8 roteiros do mês" }).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Ver contexto do ciclo" }));
    expect(screen.getByText(/Objetivo:/)).toBeTruthy();
    expect(screen.getByText(/Demonstração/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Gerar 8 roteiros do mês" }));
    expect(onGenerate).toHaveBeenCalledTimes(1);
  });

  it("permite gerar roteiros sem briefing ou pautas quando a meta do ciclo está definida", () => {
    const onGenerate = vi.fn();
    render(<CycleRoteiroContextPanel
      ciclo={{ id: "cycle-flex", mes_referencia: "2026-10", briefing_mensal: "", pautas_mes: "" }}
      clienteNome="Cliente Flexível"
      plan={{ mode: "task", total: 4, generated: 1, pendingCount: 3, canGenerate: true }}
      onGenerate={onGenerate}
    />);

    expect(screen.getByText("Sem briefing · opcional")).toBeTruthy();
    expect(screen.getByText(/Você pode gerar normalmente/)).toBeTruthy();
    const button = screen.getByRole("button", { name: "Gerar 3 roteiros do mês" });
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect(onGenerate).toHaveBeenCalledTimes(1);
  });

  it("não afirma sem briefing quando o ciclo não pôde ser consultado", () => {
    render(<CycleRoteiroContextPanel
      ciclo={null}
      plan={{ mode: "unknown", total: 0, generated: 0, pendingCount: 0, canGenerate: false }}
      error="Não foi possível consultar todos os dados do ciclo."
      onRetry={vi.fn()}
    />);
    expect(screen.getByText("Dados indisponíveis")).toBeTruthy();
    expect(screen.queryByText("Sem briefing")).toBeNull();
    expect(screen.getByText("Pautas").previousSibling?.textContent).toBe("—");
    expect(screen.getByRole("button", { name: "Gerar 0 roteiros do mês" }).disabled).toBe(true);
  });

  it("não apresenta 0 como pendência quando o histórico está indisponível", () => {
    render(<CycleRoteiroContextPanel ciclo={cycle}
      plan={{ mode: "task", total: 8, generated: 0, pendingCount: 8, canGenerate: true }}
      error="Falha temporária" onRetry={vi.fn()}
    />);
    expect(screen.getByText(/contagem indisponível/)).toBeTruthy();
    expect(screen.queryByText(/0 gerados · 8 pendentes/)).toBeNull();
    expect(screen.getByRole("button", { name: "Gerar 8 roteiros do mês" }).disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Tentar novamente" })).toBeTruthy();
  });
});
