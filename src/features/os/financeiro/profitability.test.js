import { describe, expect, it } from "vitest";
import { calculateManagerialBalance, calculateProfitability, profitabilityTotals } from "./profitability";

describe("rentabilidade financeira", () => {
  const items = [
    { id: "r1", cliente_id: "c1", projeto_id: "p1", ciclo_mensal_id: "cy1", natureza: "conta_receber", status_pagamento: "pago", tipo_movimento: "entrada", total_previsto: 1000 },
    { id: "s1", cliente_id: "c1", projeto_id: "p1", ciclo_mensal_id: "cy1", natureza: "conta_pagar", status_pagamento: "pago", tipo_movimento: "saida", total_previsto: 300 },
  ];

  it("calcula receita, custo, resultado e margem por cliente no Start", () => {
    const rows = calculateProfitability(items, { dimension: "cliente", clientes: [{ id: "c1", nome: "Cliente A" }], hasCashAccess: false });
    expect(rows[0]).toMatchObject({ label: "Cliente A", receita: 1000, custos: 300, resultado: 700 });
    expect(rows[0].margem).toBe(70);
    expect(profitabilityTotals(rows)).toMatchObject({ receita: 1000, custos: 300, resultado: 700, margem: 70 });
  });

  it("calcula balanço gerencial com caixa e contas em aberto", () => {
    const balance = calculateManagerialBalance([
      { natureza: "entrada_avulsa", status_pagamento: "pago", tipo_movimento: "entrada", total_previsto: 1500 },
      { natureza: "saida_avulsa", status_pagamento: "pago", tipo_movimento: "saida", total_previsto: 400 },
      { natureza: "conta_receber", status_pagamento: "pendente", tipo_movimento: "entrada", total_previsto: 600 },
      { natureza: "conta_pagar", status_pagamento: "atrasado", tipo_movimento: "saida", total_previsto: 250 },
    ], { hasCashAccess: true });
    expect(balance).toEqual({ caixa: 1100, contas_receber: 600, imobilizado: 0, ativo_total: 1700, contas_pagar: 250, passivo_total: 250, patrimonio_liquido: 1450 });
  });

  it("inclui bens ativos líquidos de depreciação no balanço", () => {
    const balance = calculateManagerialBalance([], {
      hasCashAccess: true,
      patrimonios: [
        { status: "ativo", valor_aquisicao: 5000, depreciacao_acumulada: 1200, valor_residual: 500 },
        { status: "ativo", valor_aquisicao: 1000, depreciacao_acumulada: 950, valor_residual: 200 },
        { status: "vendido", valor_aquisicao: 9000, depreciacao_acumulada: 0, valor_residual: 0 },
      ],
    });
    expect(balance.imobilizado).toBe(4000);
    expect(balance.ativo_total).toBe(4000);
    expect(balance.patrimonio_liquido).toBe(4000);
  });
});
