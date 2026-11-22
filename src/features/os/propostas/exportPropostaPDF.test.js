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
    expect(payload.html).toContain('data-pdf-flow-pages="proposal"');
    expect(payload.html).not.toContain('class="signature"');
  });
  it("gera titulos e tabelas como blocos HTML reais para a paginacao", async () => {
    const content = `# Proposta Comercial — Snipp Lab
**Aos cuidados de:** Cliente
## 1. Apresentação
Texto da apresentação.
## 2. Escopo e Entregáveis
| SETOR | ENTREGÁVEL | DESCRIÇÃO |
|---|---|---|
| Sistemas | Integração | Validação operacional |
| Sistemas | Testes | Testes de mensagens |
## 3. Próximos Passos
- Validar em laboratório.
- Acompanhar o funcionamento.`;
    await exportPropostaPDF(content, "Proposta", {
      nome_fantasia: "Next",
      cpf_cnpj: "51.057.096/0001-65",
    });

    const html = mocks.previewPdfHtml.mock.calls[0][0].html;
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelectorAll(".cover h1")).toHaveLength(1);
    expect(doc.querySelectorAll(".content > h1")).toHaveLength(0);
    expect(doc.querySelectorAll(".content > h2")).toHaveLength(3);
    expect(doc.querySelectorAll(".content > p > h2")).toHaveLength(0);
    expect(doc.querySelectorAll(".content > table")).toHaveLength(1);
    expect(doc.querySelectorAll("table thead th")).toHaveLength(3);
    expect(doc.querySelectorAll("table tbody tr")).toHaveLength(2);
    expect(doc.querySelectorAll(".content > ul > li")).toHaveLength(2);
    expect(Array.from(doc.querySelectorAll(".content > h2")).every(
      (heading) => heading.hasAttribute("data-pdf-block") && heading.hasAttribute("data-pdf-keep-with-next"),
    )).toBe(true);
    expect(doc.body.getAttribute("data-pdf-layout")).toBe("compact");
    expect(doc.querySelector(".signature")).toBeNull();
    expect(doc.querySelectorAll(".proposal-heading .section-index")).toHaveLength(3);
  });

  it("preserva titulo de secao, lista ordenada e texto simples sem criar paragrafos invalidos", async () => {
    const content = `Proposta Comercial — Cliente
Aos cuidados de: Teste
## Apresentação
Texto principal.
## Escopo
1. Levantar requisitos
2. Validar resultados
## Investimento
R$ 1.000
## Encerramento
Obrigado.`;
    await exportPropostaPDF(content, "Proposta", {
      nome_fantasia: "Next",
      cpf_cnpj: "51.057.096/0001-65",
    });
    const doc = new DOMParser().parseFromString(mocks.previewPdfHtml.mock.calls[0][0].html, "text/html");
    expect(doc.querySelectorAll(".content > h2")).toHaveLength(3);
    expect(doc.querySelectorAll(".proposal-closing-panel > h2")).toHaveLength(1);
    expect(doc.querySelectorAll(".content > ol > li")).toHaveLength(2);
    expect(doc.querySelector(".proposal-facts")?.textContent).toContain("Aos cuidados de: Teste");
    expect(doc.querySelector(".content")?.textContent?.match(/Proposta Comercial — Cliente/g)).toBeNull();
  });

  it("conserva investimento e total junto do titulo em um bloco indivisivel", async () => {
    const content = [
      "# Proposta Comercial — Teste",
      "## Escopo",
      "Implantação.",
      "## Cronograma",
      "Validar em operação.",
      "## 8. Investimento",
      "O investimento total é de R$ 14.500,00.",
      "| Serviço | Descrição | Valor |",
      "|---|---|---|",
      "| Implantação | Configuração | R$ 4.000,00 |",
      "| Mensalidade | Acompanhamento | R$ 3.500,00 |",
      "| **Total do período** | 3 meses | **R$ 14.500,00** |",
      "## Próximos Passos",
      "Aprovar.",
    ].join("\n");
    await exportPropostaPDF(content, "Proposta", {
      nome_fantasia: "Next",
      cpf_cnpj: "51.057.096/0001-65",
    });
    const html = mocks.previewPdfHtml.mock.calls[0][0].html;
    const doc = new DOMParser().parseFromString(html, "text/html");
    const module = doc.querySelector(".proposal-investment-module");
    expect(module?.hasAttribute("data-pdf-block")).toBe(true);
    expect(module?.querySelectorAll("h2")).toHaveLength(1);
    expect(module?.querySelectorAll("tbody tr")).toHaveLength(3);
    expect(module?.querySelector("table")?.dataset.role).toBe("investment");
    expect(module?.querySelectorAll(".proposal-total-row")).toHaveLength(1);
    expect(module?.textContent).toContain("R$ 14.500,00");
    expect(doc.querySelector(".proposal-closing-panel")).toBeNull();
  });

});
