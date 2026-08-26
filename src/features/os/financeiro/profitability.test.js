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
    expect(balance).toEqual({ caixa: 1100, contas_receber: 600, ativo_total: 1700, contas_pagar: 250, passivo_total: 250, patrimonio_liquido: 1450 });
  });
});
