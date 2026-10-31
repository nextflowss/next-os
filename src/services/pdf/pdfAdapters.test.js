import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const adapterMocks = vi.hoisted(() => ({ previewPdfHtml: vi.fn() }));

vi.mock("@/services/pdf/pdfDownload", () => ({
  previewPdfHtml: adapterMocks.previewPdfHtml,
}));
vi.mock("@/commands/ia/conversa-ia.commands", () => ({
  arquivarConversaIA: vi.fn(),
  atualizarConversaIA: vi.fn(),
  criarConversaIA: vi.fn(),
  criarMensagemIA: vi.fn(),
  excluirConversaIALogicamente: vi.fn(),
}));
vi.mock("@/services/core/command-result", () => ({ unwrapCommandResult: (value) => value }));
vi.mock("@/services/ia/conversa-ia.service", () => ({ conversaIAService: {} }));
vi.mock("@/services/ia/mensagem-ia.service", () => ({ mensagemIAService: {} }));

import { exportRelatorioPDF } from "@/features/os/centralIA/exportRelatorioPDF";
import { exportFinanceiroPDF } from "@/features/os/financeiro/exportFinanceiroPDF";
import { exportDrePDF } from "@/features/os/financeiro/exportDrePDF";
import { exportPropostaPDF } from "@/features/os/propostas/exportPropostaPDF";
import { exportPDFCliente, exportPDFVideomaker } from "@/features/os/roteiros/exportRoteirosPDF";
import { printRoteiroCliente, printRoteiroVideomaker } from "@/features/os/roteiros/RoteiroCard";
import { downloadConversationText } from "@/features/os/roteiros/conversaIAService";

const structuredRoteiro = `
## Vídeo 1
**Título do vídeo:** Apresentação da campanha
**Objetivo:** Conversão
**Take 1:**
- **Imagem:** Produto em destaque
- **Fala:** Conheça nossa solução
- **Tempo:** 5 segundos
`;

describe("adaptadores de PDF", () => {
  beforeEach(() => {
    adapterMocks.previewPdfHtml.mockReset().mockResolvedValue(true);
    vi.spyOn(window, "alert").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("Central IA chama o serviço central com relatório e título", async () => {
    await exportRelatorioPDF("## Diagnóstico\nConteúdo suficiente para o relatório.", "Relatório Teste");

    expect(adapterMocks.previewPdfHtml).toHaveBeenCalledTimes(1);
    expect(adapterMocks.previewPdfHtml).toHaveBeenCalledWith(expect.objectContaining({
      title: "Relatório Teste",
      html: expect.stringContaining("Conteúdo suficiente para o relatório"),
    }));
    expect(adapterMocks.previewPdfHtml.mock.calls[0][0].html).toContain("data-pdf-block");
  });

  it("Central IA usa o logo e o nome da empresa no relatório", async () => {
    await exportRelatorioPDF("## Diagnóstico\nConteúdo suficiente para o relatório.", "Relatório Teste", "", {
      nome_fantasia: "Agência Cliente",
      logo_url: "https://cdn.test/agencia.png",
    });

    const html = adapterMocks.previewPdfHtml.mock.calls[0][0].html;
    expect(html).toContain("https://cdn.test/agencia.png");
    expect(html).toContain("Central IA · Agência Cliente");
    expect(html).not.toContain("/next-logo-black.webp");
  });

  it("relatórios financeiros e DRE usam a identidade da empresa", async () => {
    await exportFinanceiroPDF({
      view: "receber",
      items: [],
      company: { nome_fantasia: "Agência Cliente", logo_url: "https://cdn.test/agencia.png" },
    });
    exportDrePDF({
      dre: {
        receita_bruta: 0, receita_liquida: 0, custos: 0, lucro_bruto: 0, despesas_operacionais: 0,
        resultado_operacional: 0, outras_receitas: 0, outras_despesas: 0, lucro_liquido: 0,
        breakdown: { deducao_receita: {}, custo: {}, despesa_operacional: {}, outra_receita: {}, outra_despesa: {} },
      },
      period: { start: "2026-10-01", end: "2026-10-31" },
      company: { nome_fantasia: "Agência Cliente", logo_url: "https://cdn.test/agencia.png" },
    });

    const financeiroHtml = adapterMocks.previewPdfHtml.mock.calls[0][0].html;
    const dreHtml = adapterMocks.previewPdfHtml.mock.calls[1][0].html;
    expect(financeiroHtml).toContain("https://cdn.test/agencia.png");
    expect(financeiroHtml).toContain("Histórico financeiro de Agência Cliente");
    expect(dreHtml).toContain("https://cdn.test/agencia.png");
    expect(dreHtml).toContain("resultado de Agência Cliente");
  });

  it("normaliza relatório histórico embrulhado em JSON antes de montar o PDF", async () => {
    await exportRelatorioPDF(JSON.stringify({ content: "## Histórico\nTexto legado legível." }), "Histórico");

    const html = adapterMocks.previewPdfHtml.mock.calls[0][0].html;
    expect(html).toContain("Texto legado legível.");
    expect(html).not.toContain("&quot;content&quot;");
  });

  it("Propostas IA chama o serviço central para uma proposta válida", async () => {
    const proposal = `
# Proposta Comercial — Cliente
## Escopo
| Serviço | Entrega |
|---|---|
| Planejamento | Planejamento e execução. |
## Cronograma
Entrega em quatro semanas.
## Investimento
Conforme condições comerciais.
`;

    await exportPropostaPDF(proposal, "Proposta Teste", {
      nome_fantasia: "Next Teste",
      cpf_cnpj: "00.000.000/0001-00",
    });

    expect(adapterMocks.previewPdfHtml).toHaveBeenCalledTimes(1);
    expect(adapterMocks.previewPdfHtml).toHaveBeenCalledWith(expect.objectContaining({
      html: expect.stringContaining("Planejamento e execução"),
    }));
    expect(adapterMocks.previewPdfHtml.mock.calls[0][0].html).toContain("data-pdf-block");
    expect(adapterMocks.previewPdfHtml.mock.calls[0][0].html).toContain("data-pdf-split");
  });

  it("PDF Cliente e PDF Produção estruturados chamam o serviço central", () => {
    exportPDFCliente(structuredRoteiro, "Cliente", "Instagram");
    exportPDFVideomaker(structuredRoteiro, "Cliente", "Instagram");

    expect(adapterMocks.previewPdfHtml).toHaveBeenCalledTimes(2);
    expect(adapterMocks.previewPdfHtml.mock.calls[0][0]).toEqual(expect.objectContaining({
      title: "Roteiros — Versão Cliente",
      html: expect.stringContaining("Apresentação da campanha"),
    }));
    expect(adapterMocks.previewPdfHtml.mock.calls[1][0]).toEqual(expect.objectContaining({
      title: "Roteiros — Produção",
      html: expect.stringContaining("Apresentação da campanha"),
    }));
    expect(adapterMocks.previewPdfHtml.mock.calls[0][0].html).toContain("pdf-sheet");
    expect(adapterMocks.previewPdfHtml.mock.calls[0][0].html).toContain("Cliente · Aprovação");
    expect(adapterMocks.previewPdfHtml.mock.calls[0][0].html).toContain("O que vamos comunicar");
    expect(adapterMocks.previewPdfHtml.mock.calls[1][0].html).toContain("prod-card");
    expect(adapterMocks.previewPdfHtml.mock.calls[1][0].html).toContain(">Gravação<");
    expect(adapterMocks.previewPdfHtml.mock.calls[1][0].html).toContain(">Edição<");
  });

  it("Videomaker omite take inexistente e mantém o último take real junto do CTA", () => {
    const roteiroDoisTakes = `
## Vídeo 1
**Título do vídeo:** Oferta rápida
**Objetivo:** Conversão
**Gancho:** Promoção por tempo limitado
**Take 1:**
- **Imagem:** Produto na vitrine
- **Fala:** Olha essa condição
- **Tempo:** 4 segundos
**Take 2:**
- **Imagem:** Produto na mão
- **Fala:** Consulte os modelos disponíveis
- **Tempo:** 8 segundos
**CTA final:**
- **Imagem:** Vendedor com o celular
- **Fala:** Chama no WhatsApp
- **CTA:** Enviar mensagem
`;

    exportPDFVideomaker(roteiroDoisTakes, "Cliente", "Instagram");

    const html = adapterMocks.previewPdfHtml.mock.calls[0][0].html;
    expect(html).toContain("T1");
    expect(html).toContain("T2");
    expect(html).not.toContain("T3");
    expect(html).not.toContain("Não necessário");
    expect(html).toContain("take-row");
    expect(html.indexOf("T2")).toBeLessThan(html.indexOf("Fechamento</strong>"));
  });

  it("Cliente omite execução técnica e mantém conceito, chamada e aprovação", () => {
    const roteiroCliente = `
## Vídeo 1
**Título do vídeo:** Aprovação simples
**Objetivo:** Conversão
**Take 1:**
- **Imagem:** Produto na vitrine
- **Fala:** Olha essa condição
**Take 2:**
- **Imagem:** Produto na mão
- **Fala:** Consulte os modelos
**CTA final:**
- **Imagem:** Vendedor com o celular
- **Fala:** Chama no WhatsApp
- **CTA:** Enviar mensagem
**Versão resumida para enviar ao cliente:** Vídeo curto apresentando a promoção e finalizando com chamada para o WhatsApp.
`;

    exportPDFCliente(roteiroCliente, "Cliente", "Instagram");

    const html = adapterMocks.previewPdfHtml.mock.calls[0][0].html;
    expect(html).not.toContain("Cena 1");
    expect(html).not.toContain("Cena 2");
    expect(html).toContain("pdf-sheet");
    expect(html).toContain("client-card");
    expect(html).toContain("O que vamos comunicar");
    expect(html).toContain("Fechamento");
    expect(html).toContain("Roteiro para estudar");
    expect(html).toContain("Aprovar:");
    expect(html).not.toContain("Fala:");
    expect(html).not.toContain("Narração:");
  });

  it("quatro vídeos são agrupados em duas páginas lógicas com dois vídeos por página", () => {
    const fourVideos = Array.from({ length: 4 }, (_, index) => `
## Vídeo ${index + 1}
**Título do vídeo:** Vídeo ${index + 1}
**Duração alvo:** 40s
**Gancho:** Gancho ${index + 1}
**Ideia central:** Mensagem ${index + 1}
**Take 1:**
- **Imagem:** Cena ${index + 1}
- **Fala:** Fala ${index + 1}
- **Tempo:** 8 segundos
**CTA final:**
- **Imagem:** Fechamento ${index + 1}
- **Fala:** Encerramento ${index + 1}
- **CTA:** Ação ${index + 1}
`).join("\n");

    exportPDFCliente(fourVideos, "Cliente", "Instagram");
    exportPDFVideomaker(fourVideos, "Cliente", "Instagram");

    const clientHtml = adapterMocks.previewPdfHtml.mock.calls[0][0].html;
    const productionHtml = adapterMocks.previewPdfHtml.mock.calls[1][0].html;
    expect((clientHtml.match(/<section class="pdf-sheet"/g) || [])).toHaveLength(2);
    expect((productionHtml.match(/<section class="pdf-sheet"/g) || [])).toHaveLength(2);
    expect(clientHtml).toContain("Página 1 de 2");
    expect(clientHtml).toContain("Página 2 de 2");
    expect(productionHtml).toContain("Página 1 de 2");
    expect(productionHtml).toContain("Página 2 de 2");
  });

  it("CTA do cliente não captura seções internas de editor ou publicação", () => {
    const roteiro = `
## Vídeo 1
**Título do vídeo:** Limpeza de comunicação
**Gancho:** Comece aqui
**Ideia central:** Mensagem clara para o cliente
**Take 1:**
- **Imagem:** Cena simples
- **Fala:** Fala principal
**CTA final:**
- **Imagem:** Cena final
- **Fala:** Chama no WhatsApp
- **CTA:** Enviar mensagem
### Editor — pós-produção
**Textos na tela:**
- Take 1: Texto interno
**Orientação de edição:** Corte seco
### Roteirista — publicação
**Legenda para publicação:** Legenda interna
**Versão resumida para enviar ao cliente:** Vídeo claro e direto.
`;

    exportPDFCliente(roteiro, "Cliente", "Instagram");
    const html = adapterMocks.previewPdfHtml.mock.calls[0][0].html;
    const body = html.slice(html.indexOf("<body>"));
    expect(body).toContain("Chama no WhatsApp");
    expect(body).not.toContain("Texto interno");
    expect(body).not.toContain("Corte seco");
    expect(body).not.toContain("Legenda interna");
  });

  it("cards de roteiro Cliente e Videomaker chamam o serviço central", async () => {
    const ideias = [{
      titulo: "Campanha",
      objetivo: "Conversão",
      takes: [{ imagem: "Produto", fala: "Conheça", duracao: "5s" }],
    }];

    await printRoteiroCliente(ideias, { cliente: "Cliente" });
    await printRoteiroVideomaker(ideias, { cliente: "Cliente" });

    expect(adapterMocks.previewPdfHtml).toHaveBeenCalledTimes(2);
    expect(adapterMocks.previewPdfHtml).toHaveBeenNthCalledWith(1, expect.objectContaining({
      title: "Roteiros — Versão Cliente",
      fileName: "Roteiros - Cliente - Cliente - Sem competencia.pdf",
    }));
    expect(adapterMocks.previewPdfHtml).toHaveBeenNthCalledWith(2, expect.objectContaining({
      title: "Roteiros — Produção",
      fileName: "Roteiros - Producao - Cliente - Sem competencia.pdf",
    }));
  });
});

describe("download do histórico", () => {
  beforeEach(() => {
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:historico"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("gera Blob textual, baixa na página atual e revoga a URL", async () => {
    const hrefBefore = window.location.href;
    downloadConversationText([
      { role: "user", content: "Olá" },
      { role: "assistant", content: "Como posso ajudar?" },
    ], "Minha conversa");

    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    expect(window.location.href).toBe(hrefBefore);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:historico");
  });
});

describe("proteções contra navegação nos fluxos de PDF", () => {
  const sources = [
    "./pdfDownload.js",
    "../../components/os/PdfPreviewDialog.jsx",
    "../../features/os/centralIA/exportRelatorioPDF.js",
    "../../features/os/propostas/exportPropostaPDF.js",
    "../../features/os/roteiros/exportRoteirosPDF.js",
    "../../features/os/roteiros/RoteiroCard.jsx",
    "../../features/os/roteiros/conversaIAService.js",
  ];

  it.each(sources)("%s não usa nova janela, target blank ou document.write", (relativePath) => {
    const source = readFileSync(new URL(relativePath, import.meta.url), "utf8");

    expect(source).not.toMatch(/window\.open\s*\(/);
    expect(source).not.toMatch(/target\s*=\s*["']_blank["']/);
    expect(source).not.toMatch(/document\.write\s*\(/);
  });
});
