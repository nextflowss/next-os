import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn() },
  html2canvas: vi.fn(),
  pdf: {
    internal: { pageSize: { getWidth: vi.fn(() => 100), getHeight: vi.fn(() => 100) } },
    addImage: vi.fn(),
    addPage: vi.fn(),
    output: vi.fn(() => new Blob(["pdf"], { type: "application/pdf" })),
  },
}));

vi.mock("html2canvas", () => ({ default: mocks.html2canvas }));
vi.mock("jspdf", () => ({ jsPDF: vi.fn(function PdfMock() { return mocks.pdf; }) }));
vi.mock("sonner", () => ({ toast: mocks.toast }));

const canvas = {
  height: 200,
  width: 100,
  toDataURL: vi.fn(() => "data:image/jpeg;base64,mocked"),
};

describe("downloadPdfHtml", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    document.body.innerHTML = "";
    mocks.html2canvas.mockResolvedValue(canvas);
    mocks.pdf.output.mockReturnValue(new Blob(["pdf"], { type: "application/pdf" }));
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

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("mostra o overlay, bloqueia clique duplicado e fecha automaticamente", async () => {
    let resolveCanvas;
    mocks.html2canvas.mockImplementationOnce(() => new Promise((resolve) => { resolveCanvas = resolve; }));
    const { downloadPdfHtml } = await import("./pdfDownload");

    const first = downloadPdfHtml({ html: "<p>conteúdo</p>", title: "relatorio" });
    expect(document.body.textContent).toContain("Preparando PDF");
    await expect(downloadPdfHtml({ html: "<p>duplicado</p>" })).resolves.toBe(false);
    expect(mocks.html2canvas).toHaveBeenCalledTimes(1);

    resolveCanvas(canvas);
    await expect(first).resolves.toBe(true);
    expect(document.body.textContent).not.toContain("Preparando PDF");
  });

  it("gera Blob em memória, aciona download e revoga a object URL", async () => {
    const { downloadPdfHtml } = await import("./pdfDownload");

    await expect(downloadPdfHtml({ html: "<p>teste</p>", title: "proposta" })).resolves.toBe(true);

    expect(mocks.pdf.output).toHaveBeenCalledWith("blob");
    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    expect(mocks.pdf.addImage).toHaveBeenCalled();
    expect(mocks.pdf.addPage).toHaveBeenCalled();
    expect(mocks.toast.success).toHaveBeenCalledWith("PDF baixado com sucesso.");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:nextos-pdf");
  });

  it("preserva scroll e página atual sem abrir outra janela", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const hrefBefore = window.location.href;
    const historyBefore = window.history.length;
    const scrollBefore = { x: window.scrollX, y: window.scrollY };
    const { downloadPdfHtml } = await import("./pdfDownload");

    await downloadPdfHtml({ html: "<p>histórico</p>" });

    expect(open).not.toHaveBeenCalled();
    expect(window.location.href).toBe(hrefBefore);
    expect(window.history.length).toBe(historyBefore);
    expect({ x: window.scrollX, y: window.scrollY }).toEqual(scrollBefore);
  });

  it("mostra erro e remove modal e fonte temporária após falha", async () => {
    mocks.html2canvas.mockRejectedValueOnce(new Error("falha interna"));
    const { downloadPdfHtml } = await import("./pdfDownload");

    await expect(downloadPdfHtml({ html: "<p>falha</p>" })).resolves.toBe(false);

    expect(mocks.toast.error).toHaveBeenCalledWith("Não foi possível gerar o PDF.");
    expect(mocks.toast.success).not.toHaveBeenCalled();
    expect(document.body.children).toHaveLength(0);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("revoga a object URL e remove o link se o clique falhar", async () => {
    HTMLAnchorElement.prototype.click.mockImplementationOnce(() => {
      throw new Error("download bloqueado");
    });
    const { downloadPdfHtml } = await import("./pdfDownload");

    await expect(downloadPdfHtml({ html: "<p>falha no clique</p>" })).resolves.toBe(false);

    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:nextos-pdf");
    expect(document.body.children).toHaveLength(0);
    expect(mocks.toast.error).toHaveBeenCalled();
  });
});
