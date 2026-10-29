import { describe, expect, it } from "vitest";
import { isDisposableTerminationPenalty } from "@/services/contratos/contract-delete-eligibility";

describe("isDisposableTerminationPenalty", () => {
  it("reconhece multa técnica criada pelo encerramento sem baixa", () => {
    expect(isDisposableTerminationPenalty({
      contrato_id: "contract-1",
      registro_financeiro: "RESCISAO | contract-1 | 2026-10-29",
      origem_lancamento: "contrato",
      natureza: "conta_receber",
      categoria: "Multa rescisória",
      status_pagamento: "pendente",
      total_baixado: 0,
      data_pagamento: "",
      baixa_id: "",
      comprovante_url: "",
      financeiro_origem_id: "",
      projeto_id: "",
      ciclo_mensal_id: "",
    }, "contract-1")).toBe(true);
  });

  it("não trata parcela real ou multa já movimentada como descartável", () => {
    expect(isDisposableTerminationPenalty({
      contrato_id: "contract-1",
      registro_financeiro: "Mensalidade 1/3",
      origem_lancamento: "contrato",
      natureza: "conta_receber",
      categoria: "Mensalidade",
      status_pagamento: "pendente",
      total_baixado: 0,
    }, "contract-1")).toBe(false);

    expect(isDisposableTerminationPenalty({
      contrato_id: "contract-1",
      registro_financeiro: "RESCISAO | contract-1 | 2026-10-29",
      origem_lancamento: "contrato",
      natureza: "conta_receber",
      categoria: "Multa rescisória",
      status_pagamento: "parcial",
      total_baixado: 10,
    }, "contract-1")).toBe(false);
  });
});
