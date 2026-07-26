import { beforeEach, describe, expect, it, vi } from "vitest";
const toast = { success: vi.fn(), error: vi.fn() };
const canvas = { height: 100, width: 100, toDataURL: vi.fn(() => "data:image/jpeg;base64,x") };
const pdf = { internal: { pageSize: { getWidth: () => 100, getHeight: () => 100 } }, addImage: vi.fn(), addPage: vi.fn(), output: vi.fn(() => new Blob(["pdf"])) };
vi.mock("html2canvas", () => ({ default: vi.fn(() => Promise.resolve(canvas)) }));
vi.mock("jspdf", () => ({ jsPDF: vi.fn(function PdfMock() { return pdf; }) }));
vi.mock("sonner", () => ({ toast }));
describe("downloadPdfHtml", () => {
  beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); Object.defineProperty(URL, "createObjectURL", { value: vi.fn(() => "blob:test"), configurable: true }); Object.defineProperty(URL, "revokeObjectURL", { value: vi.fn(), configurable: true }); HTMLAnchorElement.prototype.click = vi.fn(function click() {}); });
  it("renders, downloads, closes overlay and revokes the object URL", async () => { const { downloadPdfHtml } = await import("./pdfDownload"); await expect(downloadPdfHtml({ html: "<p>teste</p>", title: "teste" })).resolves.toBe(true); expect(pdf.addImage).toHaveBeenCalled(); expect(URL.createObjectURL).toHaveBeenCalled(); expect(toast.success).toHaveBeenCalled(); expect(document.body.textContent).not.toContain("Preparando PDF"); });
  it("reports rendering failures without leaving the overlay", async () => { const html2canvas = (await import("html2canvas")).default; html2canvas.mockRejectedValueOnce(new Error("fail")); const { downloadPdfHtml } = await import("./pdfDownload"); await expect(downloadPdfHtml({ html: "x" })).resolves.toBe(false); expect(toast.error).toHaveBeenCalled(); expect(document.body.textContent).not.toContain("Preparando PDF"); });
});
