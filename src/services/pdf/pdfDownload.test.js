import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
  html2canvas: vi.fn(),
  pdf: {
    internal: { pageSize: { getWidth: vi.fn(() => 595), getHeight: vi.fn(() => 842) } },
    addImage: vi.fn(),
    addPage: vi.fn(),
    output: vi.fn(() => new Blob(["pdf"], { type: "application/pdf" })),
    setDrawColor: vi.fn(),
    setLineWidth: vi.fn(),
    line: vi.fn(),
    setFontSize: vi.fn(),
    setTextColor: vi.fn(),
    text: vi.fn(),
  },
}));

vi.mock("html2canvas", () => ({ default: mocks.html2canvas }));
vi.mock("jspdf", () => ({ jsPDF: vi.fn(function PdfMock() { return mocks.pdf; }) }));
vi.mock("sonner", () => ({ toast: mocks.toast }));

function metric(element, { top, height, parent, left = 0, width = 794 }) {
  Object.defineProperties(element, {
    offsetTop: { configurable: true, value: top },
    offsetLeft: { configurable: true, value: left },
    offsetHeight: { configurable: true, value: height },
    offsetWidth: { configurable: true, value: width },
    offsetParent: { configurable: true, value: parent },
  });
}

function renderRoot({ blocks = [], footer } = {}) {
  const root = document.createElement("div");
  const contentHeight = blocks.reduce((max, block) => Math.max(max, block.top + block.height), 1);
  Object.defineProperties(root, {
    scrollWidth: { configurable: true, value: 794 },
    clientWidth: { configurable: true, value: 794 },
    scrollHeight: { configurable: true, value: Math.max(contentHeight, footer ? footer.top + footer.height : 1) },
  });
  for (const block of blocks) {
    const element = document.createElement(block.tag || "section");
    element.setAttribute("data-pdf-block", "");
    if (block.keepWithNext) element.setAttribute("data-pdf-keep-with-next", "");
    metric(element, { ...block, parent: root });
    root.appendChild(element);
  }
  if (footer) {
    const element = document.createElement("footer");
    element.setAttribute("data-pdf-footer", "");
    metric(element, { ...footer, parent: root });
    root.appendChild(element);
  }
  document.body.appendChild(root);
  return root;
}

function renderTableRoot({ tableTop = 0, headerHeight = 50, rowHeights = [] } = {}) {
  const root = document.createElement("div");
  const table = document.createElement("table");
  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");
  headRow.innerHTML = "<th>Serviço</th><th>Entrega</th>";
  thead.appendChild(headRow);
  const tbody = document.createElement("tbody");
  table.append(thead, tbody);
  table.setAttribute("data-pdf-block", "");
  table.setAttribute("data-pdf-split", "");
  const tableHeight = headerHeight + rowHeights.reduce((sum, height) => sum + height, 0);
  metric(table, { top: tableTop, height: tableHeight, parent: root, left: 40, width: 714 });
  metric(thead, { top: 0, height: headerHeight, parent: table, width: 714 });
  let rowTop = headerHeight;
  rowHeights.forEach((height, index) => {
    const row = document.createElement("tr");
    row.innerHTML = `<td>Item ${index + 1}</td><td>Texto que pode quebrar dentro da célula</td>`;
    metric(row, { top: rowTop, height, parent: table, width: 714 });
    tbody.appendChild(row);
    rowTop += height;
  });
  Object.defineProperties(root, {
    scrollWidth: { configurable: true, value: 794 },
    clientWidth: { configurable: true, value: 794 },
    scrollHeight: { configurable: true, value: tableTop + tableHeight },
  });
  root.appendChild(table);
  document.body.appendChild(root);
  return { root, table, thead };
}

function button(label) {
  return Array.from(document.querySelectorAll("button")).find((item) => item.textContent.includes(label));
}

describe("paginação PDF", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    document.body.innerHTML = "";
    mocks.html2canvas.mockImplementation(async (_root, options) => ({
      height: options.height * 2,
      width: options.width * 2,
      toDataURL: vi.fn(() => "data:image/jpeg;base64,mocked"),
    }));
    mocks.pdf.output.mockReturnValue(new Blob(["pdf"], { type: "application/pdf" }));
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { ready: Promise.resolve() },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("um roteiro que cabe gera exatamente uma página", async () => {
    const root = renderRoot({ blocks: [{ top: 0, height: 900 }] });
    const { buildPdfBlobFromHtml } = await import("./pdfDownload");

    await expect(buildPdfBlobFromHtml({ title: "Roteiro", renderRoot: root })).resolves.toBeInstanceOf(Blob);

    expect(mocks.html2canvas).toHaveBeenCalledTimes(1);
    expect(mocks.pdf.addPage).not.toHaveBeenCalled();
    expect(mocks.pdf.addImage).toHaveBeenCalledWith(expect.any(String), "JPEG", 36, 36, expect.any(Number), expect.any(Number));
    expect(mocks.pdf.addImage.mock.calls.some((call) => (
      String(call[0]).startsWith("data:image/jpeg;base64,") && call[1] === "JPEG"
    ))).toBe(true);
    expect(mocks.pdf.addImage.mock.calls.some((call) => call[1] === "WEBP")).toBe(false);
    expect(mocks.pdf.text).toHaveBeenCalledWith("Página 1 de 1", expect.any(Number), expect.any(Number), { align: "right" });
  });

  it("usa margens compactas quando o documento solicita melhor aproveitamento da página", async () => {
    const root = renderRoot({ blocks: [{ top: 0, height: 900 }] });
    root.setAttribute("data-pdf-layout", "compact");
    const { buildPdfBlobFromHtml } = await import("./pdfDownload");

    await buildPdfBlobFromHtml({ title: "Contrato", renderRoot: root });

    expect(mocks.pdf.addImage).toHaveBeenCalledWith(expect.any(String), "JPEG", 16, 16, expect.any(Number), expect.any(Number));
    expect(mocks.pdf.line).toHaveBeenCalledWith(16, 810, 579, 810);
  });

  it("folhas explícitas geram uma página física por folha sem cortes nem página extra", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, {
      scrollWidth: { configurable: true, value: 794 },
      clientWidth: { configurable: true, value: 794 },
      scrollHeight: { configurable: true, value: 2_400 },
    });
    for (let index = 0; index < 2; index += 1) {
      const page = document.createElement("section");
      page.setAttribute("data-pdf-page", "");
      Object.defineProperties(page, {
        offsetWidth: { configurable: true, value: 794 },
        scrollWidth: { configurable: true, value: 794 },
        offsetHeight: { configurable: true, value: 1_180 },
        scrollHeight: { configurable: true, value: 1_180 },
      });
      root.appendChild(page);
    }
    document.body.appendChild(root);
    const { buildPdfBlobFromHtml } = await import("./pdfDownload");

    await expect(buildPdfBlobFromHtml({ title: "Roteiros", renderRoot: root })).resolves.toBeInstanceOf(Blob);

    expect(mocks.html2canvas).toHaveBeenCalledTimes(2);
    expect(mocks.pdf.addPage).toHaveBeenCalledTimes(1);
    expect(mocks.pdf.text).toHaveBeenCalledWith("Página 1 de 2", expect.any(Number), expect.any(Number), { align: "right" });
    expect(mocks.pdf.text).toHaveBeenCalledWith("Página 2 de 2", expect.any(Number), expect.any(Number), { align: "right" });
  });

  it("proposta e relatório longos geram múltiplas páginas sem página final vazia", async () => {
    const root = renderRoot({ blocks: [
      { top: 0, height: 1_000 },
      { top: 1_000, height: 1_000 },
      { top: 2_000, height: 300 },
    ] });
    const { buildPdfBlobFromHtml } = await import("./pdfDownload");

    await buildPdfBlobFromHtml({ title: "Documento longo", renderRoot: root });

    expect(mocks.html2canvas).toHaveBeenCalledTimes(3);
    expect(mocks.pdf.addPage).toHaveBeenCalledTimes(2);
    expect(mocks.pdf.text).toHaveBeenCalledWith("Página 3 de 3", expect.any(Number), expect.any(Number), { align: "right" });
  });

  it("move um bloco inteiro para a próxima página quando ele cabe", async () => {
    const { calculatePdfPageSlices } = await import("./pdfDownload");
    const pages = calculatePdfPageSlices({
      contentHeight: 1_500,
      pageHeight: 1_000,
      blocks: [{ top: 800, height: 600 }],
    });

    expect(pages).toEqual([
      { start: 0, end: 800 },
      { start: 800, end: 1_500 },
    ]);
  });

  it("mantém título junto do primeiro conteúdo", async () => {
    const { calculatePdfPageSlices } = await import("./pdfDownload");
    const pages = calculatePdfPageSlices({
      contentHeight: 1_300,
      pageHeight: 1_000,
      blocks: [{ top: 900, height: 50, keepWithNextHeight: 260 }],
    });

    expect(pages[0]).toEqual({ start: 0, end: 900 });
  });

  it("quebra exatamente antes do bloco movido sem cortar a linha anterior", async () => {
    const { calculatePdfPageSlices } = await import("./pdfDownload");
    const pages = calculatePdfPageSlices({
      contentHeight: 1_300,
      pageHeight: 1_000,
      blocks: [{ top: 900, height: 260, kind: "atomic", pageBreakGutter: 8 }],
    });

    expect(pages[0]).toEqual({ start: 0, end: 900 });
    expect(pages[1]).toMatchObject({ start: 900, end: 1_300 });
  });

  it("não deixa título órfão quando o parágrafo seguinte é maior que a página", async () => {
    const root = renderRoot({ blocks: [
      { top: 0, height: 850 },
      { top: 900, height: 45, keepWithNext: true, tag: "h2" },
      { top: 950, height: 1_100, tag: "p" },
    ] });
    const { buildPdfBlobFromHtml } = await import("./pdfDownload");

    await buildPdfBlobFromHtml({ title: "Contrato com cláusula longa", renderRoot: root });

    const pageSlices = mocks.html2canvas.mock.calls
      .filter(([element]) => element === root)
      .map(([, options]) => ({ y: options.y, height: options.height }));
    expect(pageSlices[0].height).toBe(900);
    expect(pageSlices[1].y).toBe(900);
  });

  it("divide tabela por linha, repete o cabeçalho e não corta células", async () => {
    const { root, thead } = renderTableRoot({ headerHeight: 50, rowHeights: [300, 300, 300, 300, 300] });
    const { buildPdfBlobFromHtml } = await import("./pdfDownload");

    await buildPdfBlobFromHtml({ title: "Escopo e Entregáveis", renderRoot: root });

    expect(mocks.pdf.addPage).toHaveBeenCalledTimes(1);
    expect(mocks.html2canvas).toHaveBeenCalledTimes(3);
    expect(mocks.html2canvas.mock.calls[1][0]).toBe(thead);
    const pageSlices = mocks.html2canvas.mock.calls.filter(([element]) => element === root).map(([, options]) => ({ y: options.y, height: options.height }));
    expect(pageSlices).toEqual([
      { y: 0, height: 950 },
      { y: 950, height: 600 },
    ]);
    expect(mocks.pdf.text).toHaveBeenCalledWith("Página 2 de 2", expect.any(Number), expect.any(Number), { align: "right" });
  });

  it("mantém a largura útil do body quando o clone perde a barra de rolagem", async () => {
    const { root, thead } = renderTableRoot({ headerHeight: 50, rowHeights: [300, 300, 300, 300, 300] });
    const sourceBody = document.createElement("body");
    sourceBody.appendChild(root);
    vi.spyOn(sourceBody, "getBoundingClientRect").mockReturnValue({ width: 779 });
    const clones = [];
    mocks.html2canvas.mockImplementation(async (_element, options) => {
      const clonedDocument = document.implementation.createHTMLDocument();
      vi.spyOn(clonedDocument.body, "getBoundingClientRect").mockReturnValue({ width: 794 });
      options.onclone(clonedDocument);
      clones.push(clonedDocument.body);
      return { width: options.width * 2, height: options.height * 2, toDataURL: () => "data:image/jpeg;base64,mocked" };
    });
    const { buildPdfBlobFromHtml } = await import("./pdfDownload");
    await buildPdfBlobFromHtml({ title: "Escopo", renderRoot: sourceBody });
    expect(mocks.html2canvas.mock.calls[1][0]).toBe(thead);
    expect(clones).toHaveLength(3);
    for (const body of clones) {
      expect(body.style.width).toBe("779px");
      expect(body.style.boxSizing).toBe("border-box");
    }
    expect(sourceBody.style.width).toBe("");
  });

  it("não move uma tabela inteira e evita o grande vazio antes das linhas", async () => {
    const { calculatePdfPageSlices } = await import("./pdfDownload");
    const rows = [350, 600, 850, 1_100].map((top) => ({ top, height: 250, kind: "atomic" }));
    const pages = calculatePdfPageSlices({
      contentHeight: 1_350,
      pageHeight: 1_000,
      blocks: [{ top: 300, height: 300, kind: "atomic" }, ...rows],
      tables: [{ id: 0, bodyTop: 350, bottom: 1_350, header: { height: 50, tableId: 0 } }],
    });

    expect(pages[0].end).toBe(850);
    expect(pages[0].end).toBeGreaterThan(300);
  });

  it("leva conteúdo anterior com o card final para não isolar a assinatura", async () => {
    const { calculatePdfPageSlices } = await import("./pdfDownload");
    const pages = calculatePdfPageSlices({
      contentHeight: 950,
      pageHeight: 850,
      blocks: [
        { top: 700, height: 100, kind: "atomic" },
        { top: 800, height: 150, kind: "prefer-page" },
        { top: 700, height: 250, kind: "atomic" },
      ],
    });

    expect(pages).toEqual([
      { start: 0, end: 700 },
      { start: 700, end: 950 },
    ]);
  });

  it("pagina roteiro com muitos takes somente entre blocos completos", async () => {
    const { calculatePdfPageSlices } = await import("./pdfDownload");
    const pages = calculatePdfPageSlices({
      contentHeight: 1_600,
      pageHeight: 600,
      blocks: [
        { top: 0, height: 1_600, kind: "prefer-page" },
        { top: 0, height: 200, keepWithNextHeight: 550, kind: "atomic" },
        { top: 200, height: 350, kind: "atomic" },
        { top: 550, height: 350, kind: "atomic" },
        { top: 900, height: 350, kind: "atomic" },
        { top: 1_250, height: 350, kind: "atomic" },
      ],
    });

    expect(pages.map((page) => page.start)).toEqual([0, 550, 900, 1_250]);
    expect(pages.map((page) => page.end)).toEqual([550, 900, 1_250, 1_600]);
  });

  it("prefere cortes reais entre linhas de texto quando o bloco precisa ser dividido", async () => {
    const { calculatePdfPageSlices } = await import("./pdfDownload");
    const pages = calculatePdfPageSlices({
      contentHeight: 1_500,
      pageHeight: 1_000,
      blocks: [{
        top: 200,
        height: 1_200,
        kind: "divisible-text",
        lineHeight: 24,
        safeBreaks: [320, 440, 560, 680, 800, 920, 1_040],
      }],
    });

    expect(pages[0].end).toBe(920);
    expect(pages[1]).toMatchObject({ start: 920, end: 1_500 });
  });

  it("absorve tolerância final sem criar página vazia e reserva distância do rodapé", async () => {
    const root = renderRoot({ blocks: [{ top: 0, height: 1_001 }] });
    const { buildPdfBlobFromHtml, calculatePdfPageSlices } = await import("./pdfDownload");

    expect(calculatePdfPageSlices({ contentHeight: 1_001, pageHeight: 1_000 })).toEqual([{ start: 0, end: 1_001 }]);
    await buildPdfBlobFromHtml({ title: "Sem página vazia", renderRoot: root });

    expect(mocks.pdf.addPage).not.toHaveBeenCalled();
    const contentImage = mocks.pdf.addImage.mock.calls[0];
    expect(contentImage[3] + contentImage[5]).toBeLessThanOrEqual(772);
    expect(mocks.pdf.line).toHaveBeenCalledWith(36, 810, 559, 810);
  });

  it("remove o rodapé HTML do conteúdo e desenha o rodapé pelo jsPDF", async () => {
    const root = renderRoot({
      blocks: [{ top: 0, height: 900 }],
      footer: { top: 900, height: 500 },
    });
    const { buildPdfBlobFromHtml } = await import("./pdfDownload");

    await buildPdfBlobFromHtml({ title: "Sem página de rodapé", renderRoot: root });

    expect(root.querySelector("[data-pdf-footer]")).toBeNull();
    expect(mocks.html2canvas).toHaveBeenCalledTimes(1);
    expect(mocks.pdf.addPage).not.toHaveBeenCalled();
    expect(mocks.pdf.line).toHaveBeenCalled();
  });

  it("aguarda fontes e imagens carregarem ou falharem", async () => {
    let resolveFonts;
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { ready: new Promise((resolve) => { resolveFonts = resolve; }) },
    });
    const root = document.createElement("div");
    const image = document.createElement("img");
    Object.defineProperty(image, "complete", { configurable: true, value: false });
    root.appendChild(image);
    document.body.appendChild(root);
    const { waitForPdfAssets } = await import("./pdfDownload");

    let completed = false;
    const waiting = waitForPdfAssets(root).then(() => { completed = true; });
    await Promise.resolve();
    expect(completed).toBe(false);
    resolveFonts();
    image.dispatchEvent(new Event("error"));
    await waiting;
    expect(completed).toBe(true);
  });
});

describe("prévia PDF", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    document.body.innerHTML = "";
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:nextos-pdf"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  });

  afterEach(async () => {
    const { closePdfPreview } = await import("./pdfDownload");
    closePdfPreview();
    await act(async () => { await Promise.resolve(); });
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("abre a prévia real sem baixar automaticamente", async () => {
    const { previewPdfHtml } = await import("./pdfDownload");

    await act(async () => {
      await previewPdfHtml({ title: "Proposta", buildPdfBlob: async () => new Blob(["pdf"], { type: "application/pdf" }) });
    });

    expect(document.body.textContent).toContain("Confira o arquivo real antes de baixar ou compartilhar.");
    expect(document.querySelector("object")?.getAttribute("data")).toBe("blob:nextos-pdf");
    expect(document.querySelector("[data-pdf-preview-host]")?.style.pointerEvents).toBe("auto");
    expect(document.querySelector("[data-pdf-preview-object]")?.getAttribute("tabindex")).toBe("0");
    expect(document.querySelector("[data-pdf-preview-viewport]")?.className).toContain("overflow-hidden");
    expect(document.querySelector("[data-pdf-preview-object]")?.className).toContain("min-h-0");
    expect(document.querySelector("[data-pdf-preview-object]")?.className).not.toContain("min-h-[20rem]");
    expect(document.querySelector("[data-pdf-preview-actions]")?.className).toContain("flex-shrink-0");
    expect(document.body.textContent).toContain("Não foi possível exibir a prévia, mas o arquivo está pronto para baixar.");
    expect(document.body.textContent).toContain("Imprimir PDF");
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });

  it("Baixar PDF executa o download somente sob clique", async () => {
    const { previewPdfHtml } = await import("./pdfDownload");
    await act(async () => {
      await previewPdfHtml({ title: "Relatório Teste", buildPdfBlob: async () => new Blob(["pdf"]) });
    });

    button("Baixar PDF").click();

    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    expect(mocks.toast.success).toHaveBeenCalledWith("PDF baixado com sucesso.");
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });

  it("prévia e download compartilham o mesmo Blob e a mesma object URL", async () => {
    const pdfBlob = new Blob(["mesmo-pdf"], { type: "application/pdf" });
    const { previewPdfHtml } = await import("./pdfDownload");
    await act(async () => {
      await previewPdfHtml({ title: "Mesmo arquivo", buildPdfBlob: async () => pdfBlob });
    });

    expect(URL.createObjectURL).toHaveBeenCalledWith(pdfBlob);
    expect(document.querySelector("object")?.getAttribute("data")).toBe("blob:nextos-pdf");
    button("Baixar PDF").click();
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    expect(HTMLAnchorElement.prototype.click.mock.contexts[0].href).toBe("blob:nextos-pdf");
  });

  it("Compartilhar PDF envia o arquivo sem incluir a URL blob", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const canShare = vi.fn(() => true);
    Object.defineProperty(navigator, "share", { configurable: true, value: share });
    Object.defineProperty(navigator, "canShare", { configurable: true, value: canShare });
    try {
      const pdfBlob = new Blob(["pdf-compartilhado"], { type: "application/pdf" });
      const { previewPdfHtml } = await import("./pdfDownload");
      await act(async () => {
        await previewPdfHtml({ title: "Contrato Teste", buildPdfBlob: async () => pdfBlob });
      });

      expect(document.body.textContent).toContain("Compartilhar PDF");
      await act(async () => {
        button("Compartilhar PDF").click();
        await Promise.resolve();
      });

      expect(share).toHaveBeenCalledTimes(1);
      const payload = share.mock.calls[0][0];
      expect(payload.url).toBeUndefined();
      expect(payload.files).toHaveLength(1);
      expect(payload.files[0]).toBeInstanceOf(File);
      expect(payload.files[0].name).toBe("Contrato-Teste.pdf");
      expect(payload.files[0].type).toBe("application/pdf");
    } finally {
      delete navigator.share;
      delete navigator.canShare;
    }
  });

  it("Fechar revoga a object URL e remove a prévia", async () => {
    const { previewPdfHtml } = await import("./pdfDownload");
    await act(async () => {
      await previewPdfHtml({ title: "Roteiro", buildPdfBlob: async () => new Blob(["pdf"]) });
    });

    button("Fechar").click();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:nextos-pdf");
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector("[data-pdf-preview-dialog]")).toBeNull();
  });

  it("mostra Preparando prévia, bloqueia duplicação e preserva scroll sem nova aba", async () => {
    let resolveBlob;
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const scrollBefore = { x: window.scrollX, y: window.scrollY };
    const { previewPdfHtml } = await import("./pdfDownload");

    let first;
    await act(async () => {
      first = previewPdfHtml({ buildPdfBlob: () => new Promise((resolve) => { resolveBlob = resolve; }) });
      await Promise.resolve();
    });
    expect(document.body.textContent).toContain("Preparando prévia...");
    await expect(previewPdfHtml({ buildPdfBlob: async () => new Blob(["duplicado"]) })).resolves.toBe(false);
    await act(async () => {
      resolveBlob(new Blob(["pdf"]));
      await first;
    });

    expect(open).not.toHaveBeenCalled();
    expect({ x: window.scrollX, y: window.scrollY }).toEqual(scrollBefore);
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  });

  it("remove a interface temporária e informa falha de geração", async () => {
    const { previewPdfHtml } = await import("./pdfDownload");

    await act(async () => {
      await expect(previewPdfHtml({ buildPdfBlob: async () => { throw new Error("falha interna"); } })).resolves.toBe(false);
    });

    expect(document.querySelector("[data-pdf-preview-dialog]")).toBeNull();
    expect(mocks.toast.error).toHaveBeenCalledWith("Não foi possível gerar o PDF.");
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("salva manualmente no Drive sem fechar a prévia e bloqueia clique duplo", async () => {
    const pdfBlob = new Blob(["pdf"], { type: "application/pdf" });
    let resolveSave;
    const onSave = vi.fn(() => new Promise((resolve) => { resolveSave = resolve; }));
    const { previewPdfHtml } = await import("./pdfDownload");
    await act(async () => {
      await previewPdfHtml({
        title: "Roteiro",
        buildPdfBlob: async () => pdfBlob,
        driveSave: {
          clienteId: "cliente-1",
          cycleId: "ciclo-1",
          cycles: [{ id: "ciclo-1", nome_ciclo: "Março", driveRoteirosFolderId: "scripts" }],
          onEnsure: vi.fn(),
          onSave,
        },
      });
    });

    const saveButton = button("Salvar no Drive");
    await act(async () => {
      saveButton.click();
      saveButton.click();
      await Promise.resolve();
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith(pdfBlob, { clienteId: "cliente-1", cycleId: "ciclo-1", pieceId: "" });
    await act(async () => {
      resolveSave({ fileId: "file-1", webViewLink: "https://drive.test/file-1", savedAt: "now", updatedExisting: false });
      await Promise.resolve();
    });
    expect(document.body.textContent).toContain("PDF salvo no Drive.");
    expect(document.querySelector("[data-pdf-preview-dialog]")).not.toBeNull();
  });

  it("mostra o destino correto para PDF Cliente e PDF Produção", async () => {
    const { previewPdfHtml } = await import("./pdfDownload");

    await act(async () => {
      await previewPdfHtml({
        buildPdfBlob: async () => new Blob(["pdf-cliente"]),
        driveSave: {
          clienteId: "cliente-1",
          cycleId: "ciclo-1",
          fileRole: "cliente",
          cycles: [{ id: "ciclo-1", nome_ciclo: "Março", driveRoteirosFolderId: "scripts" }],
          onEnsure: vi.fn(),
          onSave: vi.fn(),
        },
      });
    });
    expect(document.body.textContent).toContain("Salvar manualmente na pasta 01_ROTEIROS do ciclo vinculado.");

    await act(async () => {
      await previewPdfHtml({
        buildPdfBlob: async () => new Blob(["pdf-producao"]),
        driveSave: {
          clienteId: "cliente-1",
          cycleId: "ciclo-1",
          fileRole: "producao",
          cycles: [{ id: "ciclo-1", nome_ciclo: "Março", driveRoteirosFolderId: "scripts" }],
          onEnsure: vi.fn(),
          onSave: vi.fn(),
        },
      });
    });
    expect(document.body.textContent).toContain("Salvar manualmente na pasta 02_ROTEIROS_PRODUCAO do ciclo vinculado.");
  });

  it("cria a estrutura e continua o upload sem perder o Blob", async () => {
    const pdfBlob = new Blob(["pdf-retido"], { type: "application/pdf" });
    const onEnsure = vi.fn().mockResolvedValue({ ciclo: { driveRoteirosFolderId: "scripts" } });
    const onSave = vi.fn().mockResolvedValue({ fileId: "file-1", webViewLink: "https://drive.test/file-1" });
    const { previewPdfHtml } = await import("./pdfDownload");
    await act(async () => {
      await previewPdfHtml({
        buildPdfBlob: async () => pdfBlob,
        driveSave: {
          clienteId: "cliente-1",
          cycleId: "ciclo-1",
          cycles: [{ id: "ciclo-1", nome_ciclo: "Março" }],
          onEnsure,
          onSave,
        },
      });
    });

    await act(async () => { button("Salvar no Drive").click(); await Promise.resolve(); });

    expect(onEnsure).toHaveBeenCalledWith({ clienteId: "cliente-1", cycleId: "ciclo-1", pieceId: "" });
    expect(onSave).toHaveBeenCalledWith(pdfBlob, { clienteId: "cliente-1", cycleId: "ciclo-1", pieceId: "" });
  });

  it("pede cliente e ciclo somente ao salvar uma conversa avulsa e preserva o mesmo Blob", async () => {
    const pdfBlob = new Blob(["pdf-avulso"], { type: "application/pdf" });
    const onEnsure = vi.fn().mockResolvedValue({ ciclo: { id: "ciclo-1", driveRoteirosFolderId: "scripts" } });
    const onSave = vi.fn().mockResolvedValue({ fileId: "file-1", webViewLink: "https://drive.test/file-1" });
    const { previewPdfHtml } = await import("./pdfDownload");
    await act(async () => {
      await previewPdfHtml({
        buildPdfBlob: async () => pdfBlob,
        driveSave: {
          clienteId: "",
          cycleId: "",
          pieceId: "",
          clients: [{ id: "cliente-1", nome: "Cliente" }],
          cycles: [{ id: "ciclo-1", cliente_id: "cliente-1", nome_ciclo: "Março" }],
          pieces: [{ id: "peca-1", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", nome_peca: "Peça" }],
          onEnsure,
          onSave,
        },
      });
    });

    expect(document.querySelector("[data-pdf-drive-context-selector]")).toBeNull();
    fireEvent.click(button("Salvar no Drive"));
    expect(document.querySelector("[data-pdf-drive-context-selector]")).not.toBeNull();
    const selects = document.querySelectorAll("[data-pdf-drive-context-selector] select");
    fireEvent.change(selects[0], { target: { value: "cliente-1" } });
    fireEvent.change(selects[1], { target: { value: "ciclo-1" } });
    fireEvent.change(selects[2], { target: { value: "peca-1" } });
    await act(async () => { fireEvent.click(button("Criar estrutura e salvar")); await Promise.resolve(); });

    const context = { clienteId: "cliente-1", cycleId: "ciclo-1", pieceId: "peca-1" };
    expect(onEnsure).toHaveBeenCalledWith(context);
    expect(onSave).toHaveBeenCalledWith(pdfBlob, context);
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  });

  it("arquivo já salvo exige confirmação para atualizar e falha preserva a prévia", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const onSave = vi.fn().mockRejectedValue(new Error("falha no upload"));
    const { previewPdfHtml } = await import("./pdfDownload");
    await act(async () => {
      await previewPdfHtml({
        buildPdfBlob: async () => new Blob(["pdf"]),
        driveSave: {
          clienteId: "cliente-1",
          cycleId: "ciclo-1",
          cycles: [{ id: "ciclo-1", nome_ciclo: "Março", driveRoteirosFolderId: "scripts" }],
          existingUrl: "https://drive.test/existing",
          onEnsure: vi.fn(),
          onSave,
        },
      });
    });

    button("Atualizar arquivo").click();
    expect(onSave).not.toHaveBeenCalled();
    await act(async () => { button("Atualizar arquivo").click(); await Promise.resolve(); });

    expect(confirm).toHaveBeenCalledTimes(2);
    expect(document.body.textContent).toContain("falha no upload");
    expect(document.querySelector("[data-pdf-preview-dialog]")).not.toBeNull();
  });
});
