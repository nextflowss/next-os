import { describe, expect, it } from "vitest";
import { calculatePdfPageSlices } from "@/services/pdf/pdfDownload";
import { CONTRACT_TEMPLATE_VERSION, contractDocumentToHtml } from "@/features/os/contratos/contractPdfTemplate";

function snapshot(overrides = {}) {
  return {
    contrato_id: "contract-1",
    cliente_id: "client-1",
    numero_contrato: "CTR-2027-ABC12345",
    nome_contrato: "Serviços de Marketing",
    document_version: "20270110120000-12345678",
    template_version: CONTRACT_TEMPLATE_VERSION,
    generated_at: "2027-01-10T12:00:00Z",
    document_hash: "abc123",
    contratada_snapshot: {
      razao_social: "Next Teste Ltda.", nome_fantasia: "Next Teste", cpf_cnpj: "00.000.000/0000-00",
      endereco: "Rua da Next", numero: "10", cidade: "São Paulo", uf: "SP", cep: "00000-000",
      representante_nome: "Representante Next", foro_padrao: "São Paulo/SP",
    },
    contratante_snapshot: {
      tipo_pessoa: "pj", nome_legal: "Cliente Teste Ltda.", nome_fantasia: "Cliente Teste",
      cpf_cnpj: "00.000.000/0000-01", endereco: "Rua do Cliente", numero: "20",
      cidade: "Campinas", uf: "SP", cep: "00000-001", representante_legal_nome: "Representante Cliente",
    },
    scope_snapshot: {
      servico_principal: "Plano Teste", objeto: "Gestão de conteúdo digital.",
      deliverables: [{ description: "Vídeos", quantity: 2, unit: "unidade" }],
      nao_inclui: ["Verba de mídia"], ajustes: "Conforme escopo aprovado.",
    },
    financial_snapshot: {
      tipo_valor: "mensal", valor: 2500, forma_pagamento: "pix",
      condicoes_pagamento: "Pagamento mensal.", dia_vencimento: 10, verba_anuncio: 0,
    },
    term_snapshot: {
      data_inicio: "2027-01-10", data_fim: "2027-07-10", duracao_minima_meses: 6,
      regra_renovacao: "mediante_novo_acordo",
    },
    clauses_options_snapshot: {
      autorizacao_uso_portfolio: "nao_autorizado", regra_propriedade_intelectual: "licenca_uso",
      foro: "São Paulo/SP", inclui_trafego_pago: false, inclui_audiovisual: false,
      revisoes: "Conforme escopo aprovado.",
    },
    ...overrides,
  };
}

describe("contractDocumentToHtml", () => {
  it("renderiza as 17 cláusulas, moeda pt-BR, metadados e assinaturas", () => {
    const html = contractDocumentToHtml(snapshot());
    expect(html).toContain("1. Identificação das partes");
    expect(html).toContain("17. Assinaturas");
    expect(html).toMatch(/R\$\s*2\.500,00/);
    expect(html).toContain("next_contract_v1");
    expect(html).toContain("CTR-2027-ABC12345");
    expect(html).toContain("Representante Next");
    expect(html).toContain(".signature span { display: block; }");
    expect(html).not.toContain("undefined");
  });

  it("não inclui obrigações de tráfego ou audiovisual quando não contratadas", () => {
    const html = contractDocumentToHtml(snapshot());
    expect(html).not.toContain("Quando houver gestão de tráfego pago");
    expect(html).not.toContain("Quando houver produção audiovisual");

    const conditional = contractDocumentToHtml(snapshot({
      clauses_options_snapshot: {
        ...snapshot().clauses_options_snapshot,
        inclui_trafego_pago: true,
        inclui_audiovisual: true,
      },
    }));
    expect(conditional).toContain("Quando houver gestão de tráfego pago");
    expect(conditional).toContain("Quando houver produção audiovisual");
  });

  it.each([
    ["autorizado", "autoriza expressamente"],
    ["nao_autorizado", "não autoriza"],
    ["personalizado", "Uso limitado à campanha cadastrada."],
  ])("reflete a opção de portfólio %s sem presumir autorização", (choice, expected) => {
    const html = contractDocumentToHtml(snapshot({
      clauses_options_snapshot: {
        ...snapshot().clauses_options_snapshot,
        autorizacao_uso_portfolio: choice,
        texto_personalizado_uso_portfolio: "Uso limitado à campanha cadastrada.",
      },
    }));
    expect(html).toContain(expected);
  });

  it("escapa conteúdo cadastrado e preserva tabela longa de serviços", () => {
    const deliverables = Array.from({ length: 40 }, (_, index) => ({ description: `Entrega ${index + 1} <script>`, quantity: index + 1, unit: "unidade" }));
    const html = contractDocumentToHtml(snapshot({ scope_snapshot: { ...snapshot().scope_snapshot, deliverables } }));
    expect(html).toContain("Entrega 40 &lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect((html.match(/<tr>/g) || []).length).toBe(41);
  });

  it("rejeita versão de template não suportada", () => {
    expect(() => contractDocumentToHtml(snapshot({ template_version: "next_contract_v2" }))).toThrow(/não suportada/i);
  });
});

describe("paginação compartilhada aplicada ao contrato", () => {
  it("divide conteúdo sintético em 2 e 5 páginas sem fragmentos vazios", () => {
    const two = calculatePdfPageSlices({ contentHeight: 1900, pageHeight: 1000, blocks: [] });
    const five = calculatePdfPageSlices({ contentHeight: 4900, pageHeight: 1000, blocks: [] });
    expect(two).toHaveLength(2);
    expect(five).toHaveLength(5);
    expect([...two, ...five].every((page) => page.end > page.start)).toBe(true);
  });

  it("mantém bloco de assinaturas próximo da quebra quando cabe na página seguinte", () => {
    const pages = calculatePdfPageSlices({
      contentHeight: 1800,
      pageHeight: 1000,
      blocks: [{ top: 900, height: 300, kind: "prefer-page" }],
    });
    expect(pages[0].end).toBe(900);
    expect(pages[1]).toMatchObject({ start: 900, end: 1800 });
  });
});
