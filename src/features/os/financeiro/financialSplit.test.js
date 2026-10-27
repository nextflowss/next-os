import { describe, expect, it } from "vitest";
import { SPLIT_ROLES, SPLIT_PRESETS, presetForProduct, calculateFinancialSplit, validateFinancialSplit } from "@/lib/financial-split";
import * as backendSplit from "../../../../base44/shared/financial-split.ts";

const makeSimulation = (percentages = [25,30,15]) => ({
  titulo: "Produção com drone",
  valor_bruto: 1000,
  reserva_percentual: 14.5,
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
  it("mantem o runtime frontend em paridade com a regra autoritativa do backend", () => {
    expect(SPLIT_ROLES).toEqual(backendSplit.SPLIT_ROLES);
    expect(SPLIT_PRESETS).toEqual(backendSplit.SPLIT_PRESETS);
    const sample = makeSimulation([25, 28, 17]);
    expect(calculateFinancialSplit(sample)).toEqual(backendSplit.calculateFinancialSplit(sample));
    expect(validateFinancialSplit(sample)).toEqual(backendSplit.validateFinancialSplit(sample));
    expect(presetForProduct({ nome_produto: "Sistema/App Personalizado" })).toBe(backendSplit.presetForProduct({ nome_produto: "Sistema/App Personalizado" }));
  });

  it("usa o novo padrao audiovisual 25/28/17 somado a reserva e impostos de 30%", () => {
    const presets = SPLIT_PRESETS.audiovisual.lines;
    expect(presets.map((line) => line[1])).toEqual([25, 28, 17]);
    const result = validateFinancialSplit(makeSimulation([25, 28, 17]));
    expect(result.percentual_equipes).toBe(70);
    expect(result.caixa_operacional).toBe(0);
    expect(result.equipe).toBe(700);
  });

  it("distribui 100% do contrato bruto sem descontar ferramentas gerais", () => {
    const summary = validateFinancialSplit({ ...makeSimulation(), valor_bruto: 1290 });
    expect(summary.bruto).toBe(1290);
    expect(summary.reserva).toBe(187.05);
    expect(summary.base_operacional).toBe(1290);
    expect(summary.imposto).toBe(199.95);
    expect(summary.ferramentas).toBe(0);
    expect(summary.linhas.map(x => x.valor)).toEqual([322.5, 387, 193.5]);
    expect(summary.equipe).toBe(903);
    expect(summary.caixa_operacional).toBe(0);
    expect(summary.caixa_reserva).toBe(187.05);
    expect(summary.caixa_total).toBe(187.05);
  });

  it("preserva o caixa sem captação aérea", () => {
    const simulation = makeSimulation([25,30,15]);
    const summary = calculateFinancialSplit(simulation);
    expect(summary.equipe).toBe(700);
    expect(summary.caixa_total).toBe(145);
  });

  it("admite percentuais personalizados sem amarrar ao audiovisual", () => {
    const simulation = { ...makeSimulation([40,15]), reserva_percentual: 20, aliquota_imposto: 10, custo_ferramentas: 0 };
    const summary = validateFinancialSplit(simulation);
    expect(summary.base_operacional).toBe(1000);
    expect(summary.equipe).toBe(550);
    expect(summary.caixa_total).toBe(350);
  });

  it("bloqueia percentual excessivo ou caixa negativo", () => {
    expect(() => validateFinancialSplit(makeSimulation([45,45,15,15]))).toThrow(/100%/);
    expect(() => validateFinancialSplit(makeSimulation([30,30,15]))).toThrow(/100%/);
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
    expect(SPLIT_PRESETS.audiovisual.lines).toEqual([
      ["Videomaker", 25], ["Editor de vídeo", 28], ["Estratégia e operação", 17],
    ]);
  });
});
