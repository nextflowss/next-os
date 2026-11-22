import { afterEach, describe, expect, it, vi } from "vitest";
import { paginateProposalPdf } from "./pdfFlowPages";

function makeSource(contents) {
  const root = document.createElement("div");
  root.innerHTML = '<div class="page">'
    + '<div class="brand-strip"></div>'
    + '<section class="cover"><div class="company">Next | CNPJ de teste</div><h1>Proposta</h1></section>'
    + '<main class="content">' + contents + '</main>'
    + '</div>';
  document.body.appendChild(root);
  return root;
}

function emulateDomGeometry(capacity) {
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function clientHeight() {
    return this.classList?.contains("proposal-page-body") ? capacity : 0;
  });
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function scrollHeight() {
    if (!this.classList?.contains("proposal-page-body")) return 0;
    const heightOf = (element) => {
      if (element.hasAttribute?.("data-oversized")) return capacity * 2;
      if (element.tagName === "TABLE") return 3 + (element.tBodies?.[0]?.rows.length || 0) * 4;
      if (["UL", "OL"].includes(element.tagName)) return element.children.length * 3;
      if (/^H[123]$/.test(element.tagName)) return 3;
      return 2;
    };
    return Array.from(this.children).reduce((sum, child) => sum + heightOf(child), 0);
  });
}

describe("paginação editorial específica de propostas", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("gera folhas explícitas preservando conteúdo e remove o fluxo original", () => {
    emulateDomGeometry(40);
    const root = makeSource('<h2>Escopo</h2><p>Introdução</p><ul><li>Um</li><li>Dois</li></ul>');
    expect(paginateProposalPdf(root)).toBe(true);
    expect(root.querySelector(".page")).toBeNull();
    expect(root.querySelectorAll("[data-pdf-page]")).toHaveLength(1);
    expect(root.querySelector(".proposal-print-page .cover h1")?.textContent).toBe("Proposta");
    expect(root.querySelectorAll(".proposal-page-body li")).toHaveLength(2);
  });

  it("divide tabelas apenas entre linhas com cabeçalho repetido", () => {
    emulateDomGeometry(11);
    const root = makeSource(
      '<h2>Escopo e Entregáveis</h2><p>Introdução</p>'
      + '<table><thead><tr><th>Item</th></tr></thead><tbody>'
      + ['A', 'B', 'C', 'D', 'E'].map((letter) => '<tr><td>' + letter + '</td></tr>').join("")
      + '</tbody></table>',
    );
    expect(paginateProposalPdf(root)).toBe(true);
    const sheets = Array.from(root.querySelectorAll("[data-pdf-page]"));
    expect(sheets.length).toBeGreaterThan(1);
    expect(root.querySelectorAll("tbody tr")).toHaveLength(5);
    const tableSheets = sheets.filter((page) => page.querySelector("table"));
    expect(tableSheets.length).toBeGreaterThan(1);
    expect(tableSheets.every((page) => page.querySelectorAll("thead th").length === 1)).toBe(true);
  });

  it("não abandona título no fim da folha", () => {
    emulateDomGeometry(7);
    const root = makeSource("<h2>Apresentação</h2><p>Uma linha</p><h2>Investimento</h2><p>Valor informado</p>");
    expect(paginateProposalPdf(root)).toBe(true);
    const pages = Array.from(root.querySelectorAll("[data-pdf-page]"));
    expect(pages).toHaveLength(2);
    expect(pages[0].querySelector("h2:last-child")).toBeNull();
    expect(pages[1].querySelector(".proposal-page-body > h2")?.textContent).toBe("Investimento");
  });

  it("reverte sem perder texto se algum bloco não couber numa folha", () => {
    emulateDomGeometry(8);
    const root = makeSource('<div data-oversized data-pdf-block>Conteúdo indivisível maior que a página</div>');
    expect(paginateProposalPdf(root)).toBe(false);
    expect(root.querySelectorAll("[data-pdf-page]")).toHaveLength(0);
    expect(root.querySelector(".page .content")?.textContent).toContain("Conteúdo indivisível");
  });
});
