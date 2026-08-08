import { describe, expect, it } from "vitest";
import { suggestedContractTitle } from "./contract-titles";

describe("suggestedContractTitle", () => {
  it("classifica os planos recorrentes de marketing", () => {
    expect(suggestedContractTitle({ nome_produto: "Plano Essentials (Legado)", tipo_contrato: "recorrencia" }))
      .toBe("Contrato de Presta??o de Servi?os de Marketing e Comunica??o");
  });

  it("separa audiovisual, desenvolvimento e automa??o", () => {
    expect(suggestedContractTitle({ nome_produto: "Reels Premium" })).toBe("Contrato de Produ??o Audiovisual");
    expect(suggestedContractTitle({ nome_produto: "Setup Web Start" })).toBe("Contrato de Desenvolvimento de Sites, Sistemas e Aplicativos");
    expect(suggestedContractTitle({ nome_produto: "Setup Next AI Engine" })).toBe("Contrato de Automa??o e Servi?os Digitais");
  });

  it("usa um t?tulo gen?rico v?lido quando o produto n?o ? reconhecido", () => {
    expect(suggestedContractTitle({ nome_produto: "Produto futuro" })).toBe("Contrato de Presta??o de Servi?os Digitais");
  });
});

