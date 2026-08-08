import { describe, expect, it } from "vitest";
import { suggestedContractTitle } from "./contract-titles";

describe("suggestedContractTitle", () => {
  it("classifica os planos recorrentes de marketing", () => {
    expect(suggestedContractTitle({ nome_produto: "Plano Essentials (Legado)", tipo_contrato: "recorrencia" }))
      .toBe("Contrato de Prestação de Serviços de Marketing e Comunicação");
  });

  it("separa audiovisual, desenvolvimento e automação", () => {
    expect(suggestedContractTitle({ nome_produto: "Reels Premium" })).toBe("Contrato de Produção Audiovisual");
    expect(suggestedContractTitle({ nome_produto: "Setup Web Start" })).toBe("Contrato de Desenvolvimento de Sites, Sistemas e Aplicativos");
    expect(suggestedContractTitle({ nome_produto: "Setup Next AI Engine" })).toBe("Contrato de Automação e Serviços Digitais");
  });

  it("usa um título genérico válido quando o produto não é reconhecido", () => {
    expect(suggestedContractTitle({ nome_produto: "Produto futuro" })).toBe("Contrato de Prestação de Serviços Digitais");
  });
});
