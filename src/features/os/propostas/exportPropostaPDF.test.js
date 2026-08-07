import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  previewPdfHtml: vi.fn(),
}));

vi.mock("@/services/pdf/pdfDownload", () => ({
  previewPdfHtml: (...args) => mocks.previewPdfHtml(...args),
}));

import {
  exportPropostaPDF,
  formatProposalCompanyLabel,
  hasCompleteProposalCompanyIdentity,
} from "./exportPropostaPDF";

const proposal = `# Proposta Comercial — Cliente Teste
## Apresentação
Contexto.
## Escopo
Entrega.
## Investimento
Sob consulta.
## Próximos passos
Aprovação.`;

describe("identidade juridica da proposta", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("alert", vi.fn());
  });

  it("nao inventa fallback quando a configuracao esta incompleta", async () => {
    expect(hasCompleteProposalCompanyIdentity({ nome_fantasia: "Next" })).toBe(false);
    expect(formatProposalCompanyLabel({ nome_fantasia: "Next" })).toBe("");

    await exportPropostaPDF(proposal, "Proposta", { nome_fantasia: "Next" });

    expect(globalThis.alert).toHaveBeenCalledWith("Cadastre a identificação jurídica da empresa antes de exportar a proposta.");
    expect(mocks.previewPdfHtml).not.toHaveBeenCalled();
  });

  it("usa exclusivamente nome e CNPJ recebidos da configuracao autorizada", async () => {
    const identity = {
      razao_social: "Next Teste Ltda",
      nome_fantasia: "Next Teste",
      cpf_cnpj: "00.000.000/0001-00",
    };
    expect(formatProposalCompanyLabel(identity)).toBe("Next Teste | CNPJ 00.000.000/0001-00");

    await exportPropostaPDF(proposal, "Proposta", identity);

    expect(mocks.previewPdfHtml).toHaveBeenCalledTimes(1);
    const payload = mocks.previewPdfHtml.mock.calls[0][0];
    expect(payload.html).toContain("Next Teste | CNPJ 00.000.000/0001-00");
    expect(payload.html).toContain("CNPJ 00.000.000/0001-00 | Proposta gerada");
  });
});
