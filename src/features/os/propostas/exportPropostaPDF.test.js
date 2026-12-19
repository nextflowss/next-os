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
  it("preserva integralmente a capa, o logotipo, a identificacao e o rodape antigos", async () => {
    await exportPropostaPDF(proposal, "Proposta", {
      nome_fantasia: "Next", cpf_cnpj: "51.057.096/0001-65",
      email: "contato@next.test", telefone: "(98) 99999-9999",
    }, "PROP-01");
    const html = mocks.previewPdfHtml.mock.calls[0][0].html;
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelector(".brand-strip")).not.toBeNull();
    expect(doc.querySelector(".cover .topbar .brand .logo-wrap img.logo")?.getAttribute("src")).toBe("/next-logo-black.webp");
    expect(doc.querySelector(".cover .date-card")?.textContent).toContain("PROP-01");
    expect(doc.querySelector(".cover h1")?.textContent).toBe("Proposta Comercial — Cliente Teste");
    expect(doc.querySelector(".footer")?.hasAttribute("data-pdf-footer")).toBe(true);
    expect(doc.querySelector(".signature")?.textContent).toContain("contato@next.test");
    expect(doc.querySelector(".signature")?.textContent).toContain("(98) 99999-9999");
    expect(html).toContain("min-height: 148px"); // Capa original
    expect(html).toContain("linear-gradient(135deg, #FFFFFF 0%, #FBF7FF 48%, #FFF3FB 100%)");
    expect(html).toContain(".footer { margin-top: 28px; padding-top: 13px;");
    expect(doc.body.hasAttribute("data-pdf-flow-pages")).toBe(false);
  });

  it("converte Markdown em titulos reais, listas ordenadas, subtitulos e blocos sem paragrafos invalidos", async () => {
    const content = [
      "# Proposta Comercial — Teste",
      "## 1. Apresentação",
      "Uma apresentação curta.",
      "### Tópico técnico",
      "Uma descrição.",
      "**Resumo de execução**",
      "Texto de apoio.",
      "## 2. Escopo",
      "- Primeiro item",
      "- Segundo item",
      "## 3. Metodologia",
      "1. Primeiro passo",
      "2. Segundo passo",
      "## 4. Encerramento",
      "Final.",
    ].join("\n");
    await exportPropostaPDF(content, "Proposta", { nome_fantasia: "Next", cpf_cnpj: "51.057.096/0001-65" });
    const doc = new DOMParser().parseFromString(mocks.previewPdfHtml.mock.calls[0][0].html, "text/html");
    expect(doc.querySelectorAll(".cover h1")).toHaveLength(1);
    expect(doc.querySelectorAll(".content > h1")).toHaveLength(0);
    expect(doc.querySelectorAll(".content > h2")).toHaveLength(4);
    expect(doc.querySelectorAll(".content > h3")).toHaveLength(2);
    expect(doc.querySelectorAll(".content > p > h2, .content > p > table")).toHaveLength(0);
    expect(doc.querySelectorAll(".content > ul > li")).toHaveLength(2);
    expect(doc.querySelectorAll(".content > ol > li")).toHaveLength(2);
    expect(Array.from(doc.querySelectorAll(".content > h2, .content > h3")).every(
      (heading) => heading.hasAttribute("data-pdf-keep-with-next") && heading.hasAttribute("data-pdf-block"),
    )).toBe(true);
  });

  it("interpreta as tabelas de 4 e 3 colunas sem engolir o titulo seguinte", async () => {
    const content = [
      "# Proposta Comercial — Teste",
      "## 1. Escopo",
      "| SETOR | ENTREGÁVEL | DESCRIÇÃO | FREQUÊNCIA/PRAZO |",
      "|---|---|---|---|",
      "| IA | Conexão individual | Regras de envio e recebimento | Até 26/11/2026 |",
      "| IA | Testes de funcionamento | Testes com 8 e 9 dígitos | Em operação |",
      "## 2. Cronograma",
      "| FASE | ATIVIDADE | PRAZO |",
      "|:---|:---|---:|",
      "| Piloto | Preparar o laboratório | 22/11/2026 |",
      "## 3. Investimento",
      "| SERVIÇO/PACOTE | DESCRIÇÃO | VALOR |",
      "|---|---|---|",
      "| Implantação | Integração com UAZAPI | **R$ 4.000,00** |",
      "## 4. Encerramento",
      "Obrigado.",
    ].join("\n");
    await exportPropostaPDF(content, "Proposta", { nome_fantasia: "Next", cpf_cnpj: "51.057.096/0001-65" });
    const html = mocks.previewPdfHtml.mock.calls[0][0].html;
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelectorAll(".content > table.proposal-table")).toHaveLength(3);
    expect(doc.querySelector("table.proposal-table-4 thead")?.querySelectorAll("th")).toHaveLength(4);
    expect(doc.querySelector("table.proposal-table-4 tbody")?.querySelectorAll("tr")).toHaveLength(2);
    expect(doc.querySelector("table.proposal-table-timeline")).not.toBeNull();
    expect(doc.querySelector("table.proposal-table-investment")).not.toBeNull();
    expect(doc.querySelectorAll(".content > h2")).toHaveLength(4);
    expect(doc.querySelector(".content > h2:last-of-type")?.textContent).toContain("Encerramento");
    expect(Array.from(doc.querySelectorAll("table")).every(
      (table) => table.hasAttribute("data-pdf-split") && table.hasAttribute("data-pdf-block"),
    )).toBe(true);
    expect(html).toContain("table.proposal-table { width: calc(100% + 24px); margin: 8px -12px 12px;");
    expect(html).toContain(".proposal-table-4 th:nth-child(3) { width: 38%; }");
    expect(html).toContain(".content { padding: 18px 30px 19px; }");
  });

  it("aceita tabelas Markdown sem barras externas e preserva avisos importantes como paragrafos", async () => {
    const content = [
      "# Proposta Comercial — Teste",
      "## 1. Escopo",
      "Setor | Entregável | Descrição",
      "--- | --- | ---",
      "IA | Integração | Conexões e testes",
      "IA | Validação | Homologação",
      "## 2. Condições comerciais",
      "**As horas não utilizadas expiram ao final do ciclo.**",
      "## 3. Próximos Passos",
      "Aprovar a proposta.",
    ].join("\n");
    await exportPropostaPDF(content, "Proposta", { nome_fantasia: "Next", cpf_cnpj: "51.057.096/0001-65" });
    const doc = new DOMParser().parseFromString(mocks.previewPdfHtml.mock.calls[0][0].html, "text/html");
    expect(doc.querySelectorAll("table tbody tr")).toHaveLength(2);
    expect(doc.querySelectorAll(".content > h2")).toHaveLength(3);
    const text = Array.from(doc.querySelectorAll(".content > p")).find(
      (node) => node.textContent.includes("As horas não utilizadas"),
    );
    expect(text?.querySelector("strong")?.textContent).toContain("expiram ao final");
    expect(doc.querySelectorAll(".content > h3")).toHaveLength(0);
  });

  it("compacta datas nas tabelas e mantém intervalos na mesma linha sem alterar as datas fora delas", async () => {
    const content = [
      "# Proposta Comercial — Snipp Lab",
      "## 1. Cronograma",
      "A implantação está prevista entre 21/11/2026 e 22/11/2026.",
      "| FASE | ATIVIDADE | PRAZO |",
      "|---|---|---|",
      "| Testes | Conexão de números | De 21/11/2026 a 22/11/2026 |",
      "| Acompanhamento | Monitoramento | 27/11/2026 até 26/12/2026 |",
      "| Implantação | Configuração | Até 26/11/2026 |",
      "| Concluído | Análise | 18/11/2026 — realizado |",
      "## 2. Investimento",
      "O preço não muda.",
      "## 3. Encerramento",
      "Próximos passos.",
    ].join("\n");
    await exportPropostaPDF(content, "Proposta", { nome_fantasia: "Next", cpf_cnpj: "51.057.096/0001-65" });
    const html = mocks.previewPdfHtml.mock.calls[0][0].html;
    const doc = new DOMParser().parseFromString(html, "text/html");
    const table = doc.querySelector("table.proposal-table-timeline");
    const dates = Array.from(table.querySelectorAll("tbody td:last-child"));
    expect(dates.map((td) => td.textContent)).toEqual([
      "21/11/26 - 22/11/26",
      "27/11/26 - 26/12/26",
      "Até 26/11/26",
      "18/11/26 — realizado",
    ]);
    expect(dates[0].querySelector(".proposal-table-date-range")?.textContent).toBe("21/11/26 - 22/11/26");
    expect(dates[1].querySelector(".proposal-table-date-range")?.textContent).toBe("27/11/26 - 26/12/26");
    expect(html).toContain(".proposal-table-date-range { white-space: nowrap;");
    expect(doc.querySelector(".content > p")?.textContent)
      .toContain("A implantação está prevista entre 21/11/2026 e 22/11/2026.");
    expect(doc.querySelector(".cover h1")?.textContent).toBe("Proposta Comercial — Snipp Lab");
    expect(doc.querySelector(".footer")?.hasAttribute("data-pdf-footer")).toBe(true);
    expect(doc.querySelector(".brand-strip")).not.toBeNull();
  });

  it("preenche a última célula de uma linha encerrada por barras sem quebrar a tabela", async () => {
    const content = [
      "# Proposta Comercial — Teste",
      "## Escopo",
      "| Fase | Prazo | Entrega |",
      "| --- | --- | --- |",
      "| 01 | 14/12/2026 | Briefing |",
      "| 02 | 17/12/2026 |",
      "| 03 | 18/12/2026 | Montagem |",
      "Nota | confirme a disponibilidade da equipe.",
      "## Investimento",
      "Valores sob consulta.",
      "## Próximos passos",
      "Aprovar a proposta.",
    ].join("\n");
    await exportPropostaPDF(content, "Proposta", { nome_fantasia: "Estúdio Teste", cpf_cnpj: "00.000.000/0001-00" });
    const doc = new DOMParser().parseFromString(mocks.previewPdfHtml.mock.calls[0][0].html, "text/html");
    const rows = Array.from(doc.querySelectorAll(".content > table tbody tr"), (row) =>
      Array.from(row.cells, (cell) => cell.textContent));
    expect(rows).toEqual([
      ["01", "14/12/26", "Briefing"],
      ["02", "17/12/26", ""],
      ["03", "18/12/26", "Montagem"],
    ]);
    expect(doc.querySelector(".content > p")?.textContent).toBe("Nota | confirme a disponibilidade da equipe.");
  });

  it("preserva texto relevante, células vazias e limites de tabelas consecutivas", async () => {
    const content = [
      "# Proposta Comercial — Teste",
      "## Apresentação",
      "Proposta Comercial sujeita à revisão.",
      "## Escopo",
      "Item | Entrega | Detalhe",
      "--- | --- | ---",
      String.raw`Item |  | Texto \| literal\|`,
      "Fase | Atividade | Prazo",
      "--- | --- | ---",
      "Piloto | Setup | 20/11/2026",
      "## Investimento",
      "<b>Texto literal</b>",
      "## Próximos passos",
      "✅Confirmar a aprovação.",
    ].join("\n");
    await exportPropostaPDF(content, "Proposta", { nome_fantasia: "Next", cpf_cnpj: "51.057.096/0001-65" });
    const doc = new DOMParser().parseFromString(mocks.previewPdfHtml.mock.calls[0][0].html, "text/html");
    expect(doc.querySelectorAll(".content > table")).toHaveLength(2);
    expect(Array.from(doc.querySelectorAll("table:first-of-type tbody td"), node => node.textContent)).toEqual(
      ["Item", "", "Texto | literal|"],
    );
    expect(doc.querySelector(".content > p")?.textContent).toBe("Proposta Comercial sujeita à revisão.");
    expect(doc.querySelector(".content > p > b")).toBeNull();
    expect(doc.querySelector(".content > p:last-of-type")?.textContent).toBe("<b>Texto literal</b>");
    expect(doc.querySelector(".content > ul > li")?.textContent).toBe("Confirmar a aprovação.");
  });

});
