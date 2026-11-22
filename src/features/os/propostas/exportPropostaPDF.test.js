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
  proposalCompanyLogoUrl,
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

  it("usa logo cadastrado e aplica fallback oficial somente para a Next", () => {
    expect(proposalCompanyLogoUrl({ nome_fantasia: "Next", cpf_cnpj: "51.057.096/0001-65" })).toBe("/next-logo-black.webp");
    expect(proposalCompanyLogoUrl({ nome_fantasia: "Outra Empresa", cpf_cnpj: "00.000.000/0001-00" })).toBe("");
    expect(proposalCompanyLogoUrl({ nome_fantasia: "Outra Empresa", logo_url: "https://cdn.test/logo.png" })).toBe("https://cdn.test/logo.png");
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
    expect(payload.html).toContain('src="/next-logo-black.webp"');
    expect(payload.html).toContain("CNPJ 00.000.000/0001-00 | Proposta gerada");
  });
});
