import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import { toast } from "sonner";
import { PdfPreviewDialog } from "@/components/os/PdfPreviewDialog";

const SOURCE_WIDTH_PX = 794;
const PDF_MARGIN_PT = 36;
const PDF_FOOTER_SPACE_PT = 34;
const MIN_PAGE_FRAGMENT_PX = 24;
const ASSET_TIMEOUT_MS = 10_000;

let running = false;
let previewRoot;
let previewContainer;
let activeObjectUrl;

function safeFileName(title = "documento") {
  const normalized = String(title || "documento")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9 _-]/g, "")
    .trim()
    .replace(/\s+/g, "-") || "documento";
  return normalized.toLowerCase().endsWith(".pdf") ? normalized : `${normalized}.pdf`;
}

function sanitizePdfHtml(html) {
  const parsed = new DOMParser().parseFromString(String(html || ""), "text/html");
  parsed.querySelectorAll("script, iframe, object, embed").forEach((element) => element.remove());
  parsed.querySelectorAll("*").forEach((element) => {
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim().toLowerCase();
      if (name.startsWith("on") || (["href", "src"].includes(name) && value.startsWith("javascript:"))) {
        element.removeAttribute(attribute.name);
      }
    }
  });
  return `<!doctype html>${parsed.documentElement.outerHTML}`;
}

function ensurePreviewRoot() {
  if (previewRoot && previewContainer) return;
  previewContainer = document.createElement("div");
  previewContainer.dataset.pdfPreviewHost = "true";
  document.body.appendChild(previewContainer);
  previewRoot = createRoot(previewContainer);
}

function renderPreview(props) {
  ensurePreviewRoot();
  flushSync(() => {
    previewRoot.render(createElement(PdfPreviewDialog, props));
  });
}

function revokeActiveObjectUrl() {
  if (!activeObjectUrl) return;
  URL.revokeObjectURL(activeObjectUrl);
  activeObjectUrl = undefined;
}

function disposePreview({ deferUnmount = false } = {}) {
  revokeActiveObjectUrl();
  const root = previewRoot;
  const container = previewContainer;
  previewRoot = undefined;
  previewContainer = undefined;
  if (!root || !container) return;

  const unmount = () => {
    root.unmount();
    container.remove();
  };
  if (deferUnmount) queueMicrotask(unmount);
  else unmount();
}

export function closePdfPreview() {
  disposePreview({ deferUnmount: true });
}

function downloadActivePdf(title) {
  if (!activeObjectUrl) return;
  const link = document.createElement("a");
  link.href = activeObjectUrl;
  link.download = safeFileName(title);
  document.body.appendChild(link);
  try {
    link.click();
    toast.success("PDF baixado com sucesso.");
  } finally {
    link.remove();
  }
}

async function createRenderFrame(html) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-100000px;top:0;width:${SOURCE_WIDTH_PX}px;height:1123px;border:0;pointer-events:none;background:#fff;`;

  const loaded = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Tempo esgotado ao preparar o documento.")), 5_000);
    frame.addEventListener("load", () => {
      clearTimeout(timeout);
      resolve();
    }, { once: true });
  });

  frame.srcdoc = sanitizePdfHtml(html);
  document.body.appendChild(frame);
  try {
    await loaded;
    const doc = frame.contentDocument;
    if (!doc?.body) throw new Error("Documento PDF inválido.");
    return { frame, root: doc.body };
  } catch (error) {
    frame.remove();
    throw error;
  }
}

function waitForImage(image) {
  if (image.complete) return Promise.resolve();
  return new Promise((resolve) => {
    image.addEventListener("load", resolve, { once: true });
    image.addEventListener("error", resolve, { once: true });
  });
}

export async function waitForPdfAssets(root) {
  const doc = root.ownerDocument || root;
  const fontsReady = doc.fonts?.ready
    ? Promise.resolve(doc.fonts.ready).catch(() => undefined)
    : Promise.resolve();
  const imagesReady = Promise.all(Array.from(root.querySelectorAll?.("img") || []).map(waitForImage));
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(resolve, ASSET_TIMEOUT_MS);
  });
  await Promise.race([Promise.all([fontsReady, imagesReady]), timeout]);
  clearTimeout(timer);
}

export function removePdfHtmlFooters(root) {
  root.querySelectorAll?.("[data-pdf-footer]").forEach((footer) => footer.remove());
}

function offsetWithinRoot(element, root) {
  let top = 0;
  let current = element;
  const visited = new Set();
  while (current && current !== root && !visited.has(current)) {
    visited.add(current);
    top += Number(current.offsetTop) || 0;
    current = current.offsetParent;
  }
  return top;
}

function elementMetric(element, root) {
  const top = offsetWithinRoot(element, root);
  const height = Number(element.offsetHeight) || 0;
  let keepWithNextHeight;
  if (element.hasAttribute("data-pdf-keep-with-next") && element.nextElementSibling) {
    const nextTop = offsetWithinRoot(element.nextElementSibling, root);
    const nextHeight = Number(element.nextElementSibling.offsetHeight) || 0;
    keepWithNextHeight = Math.max(height, (nextTop + nextHeight) - top);
  }
  return { top, height, keepWithNextHeight };
}

function collectPdfLayout(root) {
  const explicit = Array.from(root.querySelectorAll("[data-pdf-block]"));
  const elements = explicit.length
    ? explicit
    : Array.from(root.children).filter((element) => !["STYLE", "SCRIPT"].includes(element.tagName));
  const blocks = elements.map((element) => elementMetric(element, root)).filter((metric) => metric.height > 0);
  const childBottom = Array.from(root.children)
    .filter((element) => !["STYLE", "SCRIPT"].includes(element.tagName))
    .reduce((max, element) => Math.max(max, offsetWithinRoot(element, root) + (Number(element.offsetHeight) || 0)), 0);
  const blockBottom = blocks.reduce((max, block) => Math.max(max, block.top + block.height), 0);
  const measuredBottom = Math.max(childBottom, blockBottom);
  const contentHeight = Math.ceil(measuredBottom > 0 ? measuredBottom : Number(root.scrollHeight) || 1);
  return { blocks, contentHeight };
}

export function calculatePdfPageSlices({ contentHeight, pageHeight, blocks = [] }) {
  const totalHeight = Math.max(1, Number(contentHeight) || 1);
  const availableHeight = Math.max(1, Number(pageHeight) || 1);
  const normalizedBlocks = blocks
    .map((block) => {
      const top = Math.max(0, Number(block.top) || 0);
      const baseHeight = Math.max(0, Number(block.height) || 0);
      const preferredHeight = Math.max(baseHeight, Number(block.keepWithNextHeight) || 0);
      const height = preferredHeight <= availableHeight ? preferredHeight : baseHeight;
      return { top, height, bottom: top + height };
    })
    .filter((block) => block.height > 0)
    .sort((a, b) => a.top - b.top || b.height - a.height);

  const pages = [];
  let start = 0;
  let guard = 0;

  while (start < totalHeight - 0.5 && guard < 10_000) {
    guard += 1;
    const idealEnd = Math.min(totalHeight, start + availableHeight);
    if (idealEnd >= totalHeight - 0.5) {
      pages.push({ start, end: totalHeight });
      break;
    }

    const moveWholeBlock = normalizedBlocks.find((block) => (
      block.height <= availableHeight
      && block.top >= start + MIN_PAGE_FRAGMENT_PX
      && block.top < idealEnd - 0.5
      && block.bottom > idealEnd + 0.5
    ));
    const end = moveWholeBlock?.top || idealEnd;
    pages.push({ start, end });
    start = end;
  }

  return pages.length ? pages : [{ start: 0, end: totalHeight }];
}

function drawPdfFooter(pdf, pageIndex, pageCount, title) {
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  const footerY = height - 18;
  pdf.setDrawColor?.(210, 210, 215);
  pdf.setLineWidth?.(0.5);
  pdf.line?.(PDF_MARGIN_PT, footerY - 10, width - PDF_MARGIN_PT, footerY - 10);
  pdf.setFontSize?.(8);
  pdf.setTextColor?.(90, 90, 98);
  pdf.text?.(String(title || "Next OS"), PDF_MARGIN_PT, footerY);
  pdf.text?.(`Página ${pageIndex + 1} de ${pageCount}`, width - PDF_MARGIN_PT, footerY, { align: "right" });
}

/**
 * @param {{ html?: string, title?: string, renderRoot?: HTMLElement }} [options]
 */
export async function buildPdfBlobFromHtml(options = {}) {
  const { html = "", title = "documento", renderRoot } = options;
  let frame;
  let root = renderRoot;
  try {
    if (!root) {
      const renderDocument = await createRenderFrame(html);
      frame = renderDocument.frame;
      root = renderDocument.root;
    }

    removePdfHtmlFooters(root);
    await waitForPdfAssets(root);

    const pdf = new jsPDF({ unit: "pt", format: "a4", compress: true });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const contentWidthPt = pageWidth - (PDF_MARGIN_PT * 2);
    const contentHeightPt = pageHeight - (PDF_MARGIN_PT * 2) - PDF_FOOTER_SPACE_PT;
    const sourceWidth = Math.max(SOURCE_WIDTH_PX, Number(root.scrollWidth) || 0, Number(root.clientWidth) || 0);
    const pageHeightPx = contentHeightPt * sourceWidth / contentWidthPt;
    const layout = collectPdfLayout(root);
    const pages = calculatePdfPageSlices({
      contentHeight: layout.contentHeight,
      pageHeight: pageHeightPx,
      blocks: layout.blocks,
    });

    for (let index = 0; index < pages.length; index += 1) {
      const page = pages[index];
      if (index > 0) pdf.addPage();
      const sliceHeight = Math.max(1, Math.ceil(page.end - page.start));
      const canvas = await html2canvas(root, {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        backgroundColor: "#ffffff",
        logging: false,
        x: 0,
        y: Math.floor(page.start),
        width: sourceWidth,
        height: sliceHeight,
        windowWidth: sourceWidth,
        windowHeight: Math.ceil(layout.contentHeight),
        scrollX: 0,
        scrollY: 0,
      });
      const renderedHeight = Math.min(contentHeightPt, canvas.height * contentWidthPt / canvas.width);
      pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", PDF_MARGIN_PT, PDF_MARGIN_PT, contentWidthPt, renderedHeight);
      drawPdfFooter(pdf, index, pages.length, title);
    }

    return pdf.output("blob");
  } finally {
    frame?.remove();
  }
}

/**
 * @param {{ html?: string, title?: string, renderRoot?: HTMLElement, buildPdfBlob?: (options: unknown) => Promise<Blob>, driveSave?: unknown }} [options]
 */
export async function previewPdfHtml(options = {}) {
  if (running) return false;
  running = true;
  const { title = "documento", buildPdfBlob } = options;

  try {
    disposePreview();
    renderPreview({ status: "preparing", title });
    const blob = buildPdfBlob
      ? await buildPdfBlob(options)
      : await buildPdfBlobFromHtml(options);
    activeObjectUrl = URL.createObjectURL(blob);
    renderPreview({
      status: "ready",
      objectUrl: activeObjectUrl,
      title,
      pdfBlob: blob,
      driveSave: options.driveSave,
      onDownload: () => downloadActivePdf(title),
      onClose: closePdfPreview,
    });
    return true;
  } catch {
    disposePreview();
    toast.error("Não foi possível gerar o PDF.");
    return false;
  } finally {
    running = false;
  }
}

// Compatibilidade temporária para consumidores externos ainda não migrados.
export const downloadPdfHtml = previewPdfHtml;
