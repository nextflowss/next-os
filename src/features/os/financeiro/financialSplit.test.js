import { describe, expect, it } from "vitest";
import { SPLIT_ROLES, SPLIT_PRESETS, presetForProduct, calculateFinancialSplit, validateFinancialSplit } from "../../../../base44/shared/financial-split.ts";

const makeSimulation = (percentages = [25,25,15,15]) => ({
  titulo: "Produção com drone",
  valor_bruto: 1000,
  reserva_percentual: 30,
  aliquota_imposto: 15.5,
  custo_ferramentas: 60,
  outras_despesas: 0,
  ciclo_mensal_id: "cycle-01",
  projeto_id: "",
  data_vencimento: "2026-10-15",
  linhas: percentages.map((percentual, index) => ({
    id: `line-${index}`,
    cargo: ["Videomaker", "Editor de vídeo", "Estratégia e operação", "Piloto de drone"][index] || "Profissional",
    percentual,
    profissional: `Profissional ${index+1}`,
  })),
});

describe("simulador de divisão financeira", () => {
  it("calcula impostos sobre bruto e comissão sobre 70%, não sobre bruto", () => {
    const summary = validateFinancialSplit(makeSimulation());
    expect(summary.bruto).toBe(1000);
    expect(summary.reserva).toBe(300);
    expect(summary.base_operacional).toBe(700);
    expect(summary.imposto).toBe(155);
    expect(summary.ferramentas).toBe(60);
    expect(summary.linhas.map(x => x.valor)).toEqual([175,175,105,105]);
    expect(summary.equipe).toBe(560);
    expect(summary.caixa_operacional).toBe(140);
    expect(summary.caixa_reserva).toBe(85);
    expect(summary.caixa_total).toBe(225);
  });

  it("preserva o caixa sem captação aérea", () => {
    const simulation = makeSimulation([25,25,15]);
    const summary = calculateFinancialSplit(simulation);
    expect(summary.equipe).toBe(455);
    expect(summary.caixa_total).toBe(330);
  });

  it("admite percentuais personalizados sem amarrar ao audiovisual", () => {
    const simulation = { ...makeSimulation([40,15]), reserva_percentual: 20, aliquota_imposto: 10, custo_ferramentas: 0 };
    const summary = validateFinancialSplit(simulation);
    expect(summary.base_operacional).toBe(800);
    expect(summary.equipe).toBe(440);
    expect(summary.caixa_total).toBe(460);
  });

  it("bloqueia percentual excessivo ou caixa negativo", () => {
    expect(() => validateFinancialSplit(makeSimulation([45,45,15,15]))).toThrow(/100%/);
    expect(() => validateFinancialSplit({ ...makeSimulation(), custo_ferramentas: 300 })).toThrow(/ultrapassam/);
  });

  it("não libera criação das contas sem favorecido e vencimento", () => {
    const simulation = makeSimulation();
    simulation.linhas[0].profissional = "";
    expect(() => validateFinancialSplit(simulation, { forLaunch: true })).toThrow(/favorecido/);
    const valid = makeSimulation();
    valid.data_vencimento = "";
    expect(() => validateFinancialSplit(valid, { forLaunch: true })).toThrow(/vencimento/);
  });

  it("não permite ciclo e projeto na mesma divisão", () => {
    expect(() => validateFinancialSplit({ ...makeSimulation(), projeto_id: "project-01" })).toThrow(/ciclo ou um projeto/);
  });

  it("seleciona templates condizentes com o catálogo Next", () => {
    expect(presetForProduct({ nome_produto: "Skyline Capture" })).toBe("audiovisual_drone");
    expect(presetForProduct({ nome_produto: "Plano Authority", servicos_incluidos: ["reuniao_mensal", "captacao_lote", "edicao_profissional"] })).toBe("audiovisual");
    expect(presetForProduct({ nome_produto: "Sistema/App Personalizado", servicos_incluidos: ["IA e automação opcional"] })).toBe("sistemas");
    expect(presetForProduct({ nome_produto: "Identidade Visual" })).toBe("design");
    expect(presetForProduct({ nome_produto: "Gestão de Mídia Paga" })).toBe("trafego");
    expect(presetForProduct({ nome_produto: "Next AI Engine" })).toBe("automacoes");
    expect(presetForProduct({ nome_produto: "Sites & Landing Pages" })).toBe("sites");
    expect(presetForProduct({ nome_produto: "Implantação & Consultoria de Sistemas" })).toBe("implantacao");
    expect(SPLIT_ROLES).toContain("Desenvolvedor");
    expect(SPLIT_PRESETS.audiovisual_drone.lines).toHaveLength(4);
  });
});
