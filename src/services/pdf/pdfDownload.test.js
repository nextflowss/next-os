import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn() },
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

function metric(element, { top, height, parent }) {
  Object.defineProperties(element, {
    offsetTop: { configurable: true, value: top },
    offsetHeight: { configurable: true, value: height },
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
    expect(mocks.pdf.text).toHaveBeenCalledWith("Página 1 de 1", expect.any(Number), expect.any(Number), { align: "right" });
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

    expect(document.body.textContent).toContain("Confira o arquivo real antes de baixar.");
    expect(document.querySelector("object")?.getAttribute("data")).toBe("blob:nextos-pdf");
    expect(document.body.textContent).toContain("Não foi possível exibir a prévia, mas o arquivo está pronto para baixar.");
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
    expect(onSave).toHaveBeenCalledWith(pdfBlob, "ciclo-1");
    await act(async () => {
      resolveSave({ fileId: "file-1", webViewLink: "https://drive.test/file-1", savedAt: "now", updatedExisting: false });
      await Promise.resolve();
    });
    expect(document.body.textContent).toContain("PDF salvo no Drive.");
    expect(document.querySelector("[data-pdf-preview-dialog]")).not.toBeNull();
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

    await act(async () => { button("Criar estrutura do Drive").click(); await Promise.resolve(); });

    expect(onEnsure).toHaveBeenCalledWith("ciclo-1");
    expect(onSave).toHaveBeenCalledWith(pdfBlob, "ciclo-1");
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
