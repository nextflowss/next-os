import { describe, expect, it } from "vitest";
import { calculatePdfPageSlices } from "@/services/pdf/pdfDownload";
import { CONTRACT_RENDERERS, CONTRACT_TEMPLATE_VERSION, contractDocumentToHtml, contractDocumentWithAcceptanceToHtml } from "@/features/os/contratos/contractPdfTemplate";
import { ACTIVE_CONTRACT_TEMPLATE_VERSION } from "../../../../base44/shared/contract-template-registry";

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
      razao_social: "Next Teste Ltda.", nome_fantasia: "Next Teste", cpf_cnpj: "11.222.333/0001-81",
      endereco: "Rua da Next", numero: "10", cidade: "São Paulo", uf: "SP", cep: "01001-000",
      representante_nome: "Representante Next", foro_padrao: "São Paulo/SP",
    },
    contratante_snapshot: {
      tipo_pessoa: "pj", nome_legal: "Cliente Teste Ltda.", nome_fantasia: "Cliente Teste",
      cpf_cnpj: "11.444.777/0001-61", endereco: "Rua do Cliente", numero: "20",
      cidade: "Campinas", uf: "SP", cep: "13010-000", representante_legal_nome: "Representante Cliente",
    },
    scope_snapshot: {
      servico_principal: "Plano Teste", tipo_contrato: "recorrencia", objeto: "Gestão de conteúdo digital.",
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

  it("aplica multa proporcional de 30% em assinatura/projeto e exclui One-Demand", () => {
    const recurring = contractDocumentToHtml(snapshot());
    expect(recurring).toContain("multa correspondente a 30% do valor proporcional");
    expect(recurring).toContain("proporcionalmente aos dias restantes");

    const oneDemand = contractDocumentToHtml(snapshot({
      scope_snapshot: { ...snapshot().scope_snapshot, tipo_contrato: "one-demand" },
    }));
    expect(oneDemand).toContain("One-Demand não há multa rescisória automática");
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

  it("marca parágrafos jurídicos como blocos indivisíveis sem recuar a quebra sobre a linha anterior", () => {
    const html = contractDocumentToHtml(snapshot());
    const paragraphs = html.match(/<p[^>]*>/g) || [];
    expect(paragraphs.length).toBeGreaterThan(10);
    expect(paragraphs.every((tag) => tag.includes("data-pdf-block"))).toBe(true);
    expect(paragraphs.every((tag) => !tag.includes("data-pdf-break-gutter"))).toBe(true);
    expect(html).toContain('<p data-pdf-block>A rescisão deverá ser comunicada por escrito.');
    expect(html).toContain('<body data-pdf-layout="compact">');
    expect(html).not.toContain('<section class="clause" data-pdf-block');
  });

  it("rejeita versão de template não suportada", () => {
    expect(() => contractDocumentToHtml(snapshot({ template_version: "next_contract_v2" }))).toThrow(/não suportada/i);
  });

  it("usa o registro compartilhado e preserva a estrutura numerada da v1", () => {
    expect(CONTRACT_TEMPLATE_VERSION).toBe(ACTIVE_CONTRACT_TEMPLATE_VERSION);
    expect(Object.keys(CONTRACT_RENDERERS)).toEqual(["next_contract_v1"]);
    const html = contractDocumentToHtml(snapshot());
    expect(Array.from(html.matchAll(/<h2[^>]*>(\d+)\./g), (match) => Number(match[1]))).toEqual(
      Array.from({ length: 17 }, (_, index) => index + 1),
    );
  });

  it("anexa comprovante de aceite eletrônico sem alterar o contrato quando não há aceite", () => {
    const base = contractDocumentWithAcceptanceToHtml(snapshot(), null);
    expect(base).not.toContain("COMPROVANTE DE ACEITE ELETRÔNICO");

    const accepted = contractDocumentWithAcceptanceToHtml(snapshot(), {
      signerName: "Cliente Teste",
      signerDocument: "11.444.777/0001-61",
      acceptedAt: "2027-01-10T15:30:00Z",
      authMethod: "portal_pin_v1",
      evidenceHash: "evidence123",
    });
    expect(accepted).toContain("COMPROVANTE DE ACEITE ELETRÔNICO");
    expect(accepted).toContain("Cliente Teste");
    expect(accepted).toContain("PIN do Portal do Cliente");
    expect(accepted).toContain("evidence123");
    expect(accepted).toContain("abc123");
  });

  it("renderiza o logotipo da empresa no cabeçalho e preserva o wordmark legado", () => {
    const custom = contractDocumentToHtml(snapshot({
      contratada_snapshot: {
        ...snapshot().contratada_snapshot,
        logo_url: "https://empresa.example.test/logo.png",
        logo_asset_snapshot: { strategy: "company_logo_url_v1", url: "https://empresa.example.test/logo.png", label: "Empresa" },
      },
    }));
    expect(custom).toContain('src="https://empresa.example.test/logo.png"');
    expect(custom).not.toContain('src="/next-logo-black.webp"');

    const legacy = contractDocumentToHtml(snapshot({
      contratada_snapshot: {
        ...snapshot().contratada_snapshot,
        logo_url: "",
        logo_asset_snapshot: { strategy: "wordmark_v1", label: "NEXT." },
      },
    }));
    expect(legacy).toContain('<img class="brand" src="/next-logo-black.webp" alt="Next" />');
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
