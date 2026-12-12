import { describe, expect, it } from "vitest";
import { verifyPersistedContractFields } from "@/services/contratos/contrato.service";

describe("verifyPersistedContractFields", () => {
  it("aceita quando a Base44 devolve os campos financeiros e jurídicos salvos", () => {
    const payload = {
      tipo_valor: "mensal",
      forma_pagamento: "pix",
      condicoes_pagamento: "50% no ato e 50% em 15 dias.",
      numero_parcelas: 2,
      regra_renovacao: "mediante_novo_acordo",
      autorizacao_uso_portfolio: "autorizado",
      regra_propriedade_intelectual: "cessao_apos_pagamento",
    };
    expect(verifyPersistedContractFields({ id: "contract-1", ...payload }, payload)).toMatchObject(payload);
  });

  it("exige confirmação da origem comercial antes de declarar sucesso", () => {
    const payload={proposta_conversa_id:"proposal-1"};
    expect(() => verifyPersistedContractFields({id:"c",...payload},payload)).toThrow(/codigo_proposta_origem/);
    expect(verifyPersistedContractFields({id:"c",...payload,codigo_proposta_origem:"PROP-1"},payload)).toMatchObject(payload);
  });

  it("interrompe o falso sucesso quando o schema remoto descarta campos", () => {
    expect(() => verifyPersistedContractFields(
      { id: "contract-1", forma_pagamento: undefined },
      { forma_pagamento: "pix", condicoes_pagamento: "50% no ato e 50% em 15 dias." },
    )).toThrow(/Campos não persistidos: forma_pagamento, condicoes_pagamento/);
  });
});
