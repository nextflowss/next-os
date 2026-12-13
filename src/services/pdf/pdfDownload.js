import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import { toast } from "sonner";
import { PdfPreviewDialog } from "@/components/os/PdfPreviewDialog";
import { NEXT_OS_PDF_WORDMARK } from "@/lib/next-os-pdf-logo";

const SOURCE_WIDTH_PX = 794;
const PDF_SIDE_MARGIN_PT = 36;
const PDF_TOP_MARGIN_PT = 36;
const PDF_BOTTOM_MARGIN_PT = 36;
const PDF_FOOTER_SPACE_PT = 34;
const PDF_COMPACT_SIDE_MARGIN_PT = 16;
const PDF_COMPACT_TOP_MARGIN_PT = 16;
const PDF_COMPACT_BOTTOM_MARGIN_PT = 16;
const PDF_COMPACT_FOOTER_SPACE_PT = 24;
const PDF_EXPLICIT_SIDE_MARGIN_PT = 26;
const PDF_EXPLICIT_TOP_MARGIN_PT = 26;
const PDF_EXPLICIT_BOTTOM_MARGIN_PT = 26;
const PDF_EXPLICIT_FOOTER_SPACE_PT = 22;
const MIN_PAGE_FRAGMENT_PX = 24;
const PAGE_TOLERANCE_PX = 2;
const ASSET_TIMEOUT_MS = 10_000;
const PDF_FOOTER_LOGO_WIDTH_PT = 58;
const PDF_FOOTER_LOGO_HEIGHT_PT = 12.1;
const PDF_FOOTER_BRAND_GAP_PT = 8;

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
  previewContainer.style.pointerEvents = "auto";
  previewContainer.style.position = "relative";
  previewContainer.style.zIndex = "2147483000";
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

function notifyPdfAction(callback) {
  if (typeof callback !== "function") return;
  Promise.resolve(callback()).catch(() => undefined);
}

function compactPdfMargins(root) {
  const compact = root?.getAttribute?.("data-pdf-layout") === "compact";
  return compact
    ? {
      side: PDF_COMPACT_SIDE_MARGIN_PT,
      top: PDF_COMPACT_TOP_MARGIN_PT,
      bottom: PDF_COMPACT_BOTTOM_MARGIN_PT,
      footer: PDF_COMPACT_FOOTER_SPACE_PT,
    }
    : {
      side: PDF_SIDE_MARGIN_PT,
      top: PDF_TOP_MARGIN_PT,
      bottom: PDF_BOTTOM_MARGIN_PT,
      footer: PDF_FOOTER_SPACE_PT,
    };
}

function shareFileForPdf(blob, title) {
  if (!blob || typeof File !== "function") return null;
  return new File([blob], safeFileName(title), { type: "application/pdf" });
}

function canSharePdf(blob, title) {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function") return false;
  const file = shareFileForPdf(blob, title);
  if (!file) return false;
  if (typeof navigator.canShare !== "function") return true;
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

async function sharePdfFile(blob, title, callback) {
  const file = shareFileForPdf(blob, title);
  if (!file || !canSharePdf(blob, title)) return false;
  try {
    await navigator.share({ files: [file] });
    notifyPdfAction(callback);
    return true;
  } catch (error) {
    if (error?.name !== "AbortError") toast.error("Não foi possível compartilhar o PDF.");
    return false;
  }
}

function downloadActivePdf(title, callback) {
  if (!activeObjectUrl) return;
  const link = document.createElement("a");
  link.href = activeObjectUrl;
  link.download = safeFileName(title);
  document.body.appendChild(link);
  try {
    link.click();
    toast.success("PDF baixado com sucesso.");
    notifyPdfAction(callback);
  } finally {
    link.remove();
  }
}

export async function downloadPdfHtmlDirect(options = {}) {
  const { title = "documento", fileName = "" } = options;
  const blob = await buildPdfBlobFromHtml(options);
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = safeFileName(fileName || title);
  document.body.appendChild(link);
  try {
    link.click();
    toast.success("PDF baixado com sucesso.");
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
  }
  return true;
}

function printActivePdf(callback) {
  if (!activeObjectUrl) return;
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none;";
  frame.addEventListener("load", () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      notifyPdfAction(callback);
    } finally {
      window.setTimeout(() => frame.remove(), 1_000);
    }
  }, { once: true });
  frame.src = activeObjectUrl;
  document.body.appendChild(frame);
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

function positionWithinRoot(element, root) {
  let top = 0;
  let left = 0;
  let current = element;
  const visited = new Set();
  while (current && current !== root && !visited.has(current)) {
    visited.add(current);
    top += Number(current.offsetTop) || 0;
    left += Number(current.offsetLeft) || 0;
    current = current.offsetParent;
  }
  return { top, left };
}

function minimumLinkedFragmentHeight(element, root) {
  const height = Number(element.offsetHeight) || 0;
  if (height <= 0) return 0;
  const top = positionWithinRoot(element, root).top;
  const lineHeight = lineHeightFor(element) || 18;
  let structuralHeight = 0;

  if (element.tagName === "TABLE") {
    const header = element.tHead || element.querySelector?.("thead");
    const firstRow = Array.from(element.tBodies || []).flatMap((body) => Array.from(body.rows || []))[0];
    const edge = firstRow || header;
    if (edge) structuralHeight = (positionWithinRoot(edge, root).top + (Number(edge.offsetHeight) || 0)) - top;
  } else if (["UL", "OL"].includes(element.tagName)) {
    const items = Array.from(element.children || []).filter((child) => child.tagName === "LI").slice(0, 2);
    const edge = items[items.length - 1];
    if (edge) structuralHeight = (positionWithinRoot(edge, root).top + (Number(edge.offsetHeight) || 0)) - top;
  } else if (isStructuralElement(element)) {
    const firstChild = Array.from(element.children || []).find((child) => !["SCRIPT", "STYLE"].includes(child.tagName));
    if (firstChild) structuralHeight = (positionWithinRoot(firstChild, root).top + (Number(firstChild.offsetHeight) || 0)) - top;
  }

  return Math.min(height, Math.max(84, lineHeight * 4, structuralHeight));
}

function elementMetric(element, root) {
  const { top, left } = positionWithinRoot(element, root);
  const height = Number(element.offsetHeight) || 0;
  const width = Number(element.offsetWidth) || Number(root.clientWidth) || SOURCE_WIDTH_PX;
  let keepWithNextHeight;
  const pageBreakGutter = Math.max(0, Number.parseFloat(element.getAttribute("data-pdf-break-gutter") || "") || 0);
  if (element.hasAttribute("data-pdf-keep-with-next") && element.nextElementSibling) {
    const nextElement = element.nextElementSibling;
    const nextTop = positionWithinRoot(nextElement, root).top;
    const nextHeight = Number(nextElement.offsetHeight) || 0;
    const requestedLines = Math.max(1, Number.parseInt(element.getAttribute("data-pdf-keep-with-next-lines") || "4", 10) || 4);
    const nextLineHeight = lineHeightFor(nextElement) || lineHeightFor(element) || 18;
    const linkedFragmentHeight = minimumLinkedFragmentHeight(nextElement, root);
    const minimumNextFragment = Math.min(nextHeight, Math.max(84, nextLineHeight * requestedLines, linkedFragmentHeight));
    keepWithNextHeight = Math.max(height, (nextTop - top) + minimumNextFragment);
  }
  return { element, top, left, width, height, keepWithNextHeight, pageBreakGutter };
}

function isStructuralElement(element) {
  return Array.from(element.children || []).some((child) => (
    ["ARTICLE", "DIV", "MAIN", "OL", "SECTION", "TABLE", "UL"].includes(child.tagName)
  ));
}

function lineHeightFor(element) {
  const view = element.ownerDocument?.defaultView;
  const style = view?.getComputedStyle?.(element);
  const lineHeight = Number.parseFloat(style?.lineHeight || "");
  if (Number.isFinite(lineHeight) && lineHeight > 0) return lineHeight;
  const fontSize = Number.parseFloat(style?.fontSize || "");
  return Number.isFinite(fontSize) && fontSize > 0 ? fontSize * 1.25 : undefined;
}

function textSafeBreaksFor(element, root) {
  const doc = element.ownerDocument;
  if (!doc?.createRange || typeof element.getBoundingClientRect !== "function") return [];
  try {
    const range = doc.createRange();
    range.selectNodeContents(element);
    const getRects = range.getClientRects?.bind(range);
    if (!getRects) return [];
    const rects = Array.from(getRects())
      .filter((rect) => rect && rect.height > 0 && rect.width > 0)
      .sort((a, b) => a.top - b.top || a.left - b.left);
    if (rects.length < 2) return [];

    const lines = [];
    for (const rect of rects) {
      const current = lines[lines.length - 1];
      if (current && Math.abs(current.top - rect.top) <= 1.5) {
        current.bottom = Math.max(current.bottom, rect.bottom);
      } else {
        lines.push({ top: rect.top, bottom: rect.bottom });
      }
    }
    if (lines.length < 2) return [];

    const metricTop = positionWithinRoot(element, root).top;
    const elementRect = element.getBoundingClientRect();
    const breaks = [];
    for (let index = 1; index < lines.length; index += 1) {
      const previous = lines[index - 1];
      const next = lines[index];
      const viewportCut = next.top > previous.bottom
        ? previous.bottom + ((next.top - previous.bottom) / 2)
        : next.top;
      const rootCut = metricTop + (viewportCut - elementRect.top);
      if (rootCut > metricTop + PAGE_TOLERANCE_PX) breaks.push(rootCut);
    }
    return breaks;
  } catch {
    return [];
  }
}

function collectOversizedChildren(element, root, pageHeight, explicitSet, blocks) {
  for (const child of Array.from(element.children || [])) {
    if (["SCRIPT", "STYLE"].includes(child.tagName) || explicitSet.has(child)) continue;
    const metric = elementMetric(child, root);
    if (metric.height <= 0) continue;
    if (!isStructuralElement(child)) {
      blocks.push({
        ...metric,
        kind: metric.height <= pageHeight ? "atomic" : "divisible-text",
        lineHeight: lineHeightFor(child),
        safeBreaks: metric.height > pageHeight ? textSafeBreaksFor(child, root) : [],
      });
      continue;
    }
    collectOversizedChildren(child, root, pageHeight, explicitSet, blocks);
  }
}

function collectTableLayout(table, root, pageHeight, tableIndex, blocks) {
  const tableMetric = elementMetric(table, root);
  const headerElement = table.tHead || table.querySelector("thead");
  const header = headerElement ? elementMetric(headerElement, root) : null;
  const rowElements = Array.from(table.tBodies || []).flatMap((body) => Array.from(body.rows || []));
  const rows = rowElements.map((row) => {
    const metric = elementMetric(row, root);
    const rowBlock = {
      ...metric,
      bottom: metric.top + metric.height,
      kind: metric.height <= pageHeight ? "atomic" : "divisible-text",
      lineHeight: lineHeightFor(row),
      safeBreaks: metric.height > pageHeight ? textSafeBreaksFor(row, root) : [],
    };
    blocks.push(rowBlock);
    return rowBlock;
  }).filter((row) => row.height > 0);

  if (header?.height > 0) {
    blocks.push({ ...header, kind: "atomic" });
    const firstRow = rows[0];
    if (firstRow) {
      blocks.push({
        top: header.top,
        height: firstRow.bottom - header.top,
        kind: "atomic",
      });
    }
  }

  return {
    id: tableIndex,
    top: tableMetric.top,
    bottom: tableMetric.top + tableMetric.height,
    bodyTop: rows[0]?.top ?? (header ? header.top + header.height : tableMetric.top),
    header: header ? { ...header, tableId: tableIndex } : null,
    rows,
  };
}

function collectPdfLayout(root, pageHeight) {
  const explicit = Array.from(root.querySelectorAll("[data-pdf-block]"));
  const elements = explicit.length
    ? explicit
    : Array.from(root.children).filter((element) => !["STYLE", "SCRIPT"].includes(element.tagName));
  const explicitSet = new Set(elements);
  const blocks = [];
  const tables = [];
  const explicitMetrics = [];

  for (const element of elements) {
    const metric = elementMetric(element, root);
    if (metric.height <= 0) continue;
    explicitMetrics.push(metric);

    if (element.tagName === "TABLE") {
      tables.push(collectTableLayout(element, root, pageHeight, tables.length, blocks));
      continue;
    }

    const divisible = element.hasAttribute("data-pdf-split") || ["OL", "UL"].includes(element.tagName);
    if (!divisible) {
      const headingPageGuard = element.hasAttribute("data-pdf-keep-with-next")
        ? Math.max(metric.height, pageHeight * 0.2)
        : 0;
      blocks.push({
        ...metric,
        keepWithNextHeight: Math.max(Number(metric.keepWithNextHeight) || 0, headingPageGuard),
        kind: element.hasAttribute("data-pdf-prefer-page") ? "prefer-page" : "atomic",
      });
    }

    if (element.hasAttribute("data-pdf-keep-with-previous") && element.previousElementSibling) {
      const previousTop = positionWithinRoot(element.previousElementSibling, root).top;
      blocks.push({
        top: previousTop,
        height: (metric.top + metric.height) - previousTop,
        kind: "atomic",
      });
    }

    if (divisible) {
      for (const child of Array.from(element.children || [])) {
        const childMetric = elementMetric(child, root);
        if (childMetric.height > 0) blocks.push({ ...childMetric, kind: "atomic" });
      }
    }
    if (metric.height > pageHeight) {
      collectOversizedChildren(element, root, pageHeight, explicitSet, blocks);
    }
  }

  const childBottom = Array.from(root.children)
    .filter((element) => !["STYLE", "SCRIPT"].includes(element.tagName))
    .reduce((max, element) => Math.max(max, positionWithinRoot(element, root).top + (Number(element.offsetHeight) || 0)), 0);
  const explicitBottom = explicitMetrics.reduce((max, block) => Math.max(max, block.top + block.height), 0);
  const measuredBottom = explicit.length ? explicitBottom : childBottom;
  const contentHeight = Math.ceil(measuredBottom > 0 ? measuredBottom : Number(root.scrollHeight) || 1);
  return { blocks, tables, contentHeight };
}

function repeatedTableHeader(start, tables) {
  return tables.find((table) => (
    table.header?.height > 0
    && start > table.bodyTop + PAGE_TOLERANCE_PX
    && start < table.bottom - PAGE_TOLERANCE_PX
  ))?.header || null;
}

function snapDivisibleTextEnd(start, idealEnd, blocks) {
  const containing = blocks.find((block) => (
    block.kind === "divisible-text"
    && block.top < idealEnd - PAGE_TOLERANCE_PX
    && block.top + block.height > idealEnd + PAGE_TOLERANCE_PX
  ));
  if (!containing) return idealEnd;

  const safeBreaks = Array.isArray(containing.safeBreaks)
    ? containing.safeBreaks
      .map((value) => Number(value))
      .filter((value) => Number.isFinite(value)
        && value >= start + MIN_PAGE_FRAGMENT_PX
        && value <= idealEnd - PAGE_TOLERANCE_PX)
      .sort((a, b) => a - b)
    : [];
  if (safeBreaks.length) return safeBreaks[safeBreaks.length - 1];

  if (!(containing.lineHeight > 0)) return idealEnd;
  const lineCount = Math.floor((idealEnd - containing.top) / containing.lineHeight);
  const snapped = containing.top + (lineCount * containing.lineHeight);
  return snapped >= start + MIN_PAGE_FRAGMENT_PX ? snapped : idealEnd;
}

export function calculatePdfPageSlices({ contentHeight, pageHeight, blocks = [], tables = [] }) {
  const totalHeight = Math.max(1, Number(contentHeight) || 1);
  const availableHeight = Math.max(1, Number(pageHeight) || 1);
  const normalizedBlocks = blocks
    .map((block) => {
      const top = Math.max(0, Number(block.top) || 0);
      const baseHeight = Math.max(0, Number(block.height) || 0);
      const preferredHeight = Math.max(baseHeight, Number(block.keepWithNextHeight) || 0);
      const height = preferredHeight <= availableHeight ? preferredHeight : baseHeight;
      return { ...block, top, height, bottom: top + height };
    })
    .filter((block) => block.height > 0)
    .sort((a, b) => a.top - b.top || b.height - a.height);

  const pages = [];
  let start = 0;
  let guard = 0;

  while (start < totalHeight - PAGE_TOLERANCE_PX && guard < 10_000) {
    guard += 1;
    const tableHeader = repeatedTableHeader(start, tables);
    const pageCapacity = Math.max(1, availableHeight - (Number(tableHeader?.height) || 0));
    const idealEnd = Math.min(totalHeight, start + pageCapacity);
    if (idealEnd >= totalHeight - PAGE_TOLERANCE_PX) {
      pages.push({
        start,
        end: totalHeight,
        ...(tableHeader ? { repeatTableHeaderId: tableHeader.tableId } : {}),
      });
      break;
    }

    const moveWholeBlock = normalizedBlocks.find((block) => (
      ["atomic", "prefer-page"].includes(block.kind || "atomic")
      && block.height <= pageCapacity
      && block.top >= start + MIN_PAGE_FRAGMENT_PX
      && block.top < idealEnd - PAGE_TOLERANCE_PX
      && block.bottom > idealEnd + PAGE_TOLERANCE_PX
    ));
    const moveWholeBlockEnd = moveWholeBlock
      ? Math.max(start + MIN_PAGE_FRAGMENT_PX, moveWholeBlock.top)
      : null;
    const end = moveWholeBlockEnd || snapDivisibleTextEnd(start, idealEnd, normalizedBlocks);
    pages.push({
      start,
      end,
      ...(tableHeader ? { repeatTableHeaderId: tableHeader.tableId } : {}),
    });
    start = end;
  }

  if (start < totalHeight && pages.length) pages[pages.length - 1].end = totalHeight;
  const meaningfulPages = pages.filter((page) => page.end - page.start > PAGE_TOLERANCE_PX);
  return meaningfulPages.length ? meaningfulPages : [{ start: 0, end: totalHeight }];
}

function drawPdfFooter(pdf, pageIndex, pageCount, title, sideMargin = PDF_SIDE_MARGIN_PT) {
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  const footerY = height - 18;
  const brandX = sideMargin;
  const brandY = footerY - PDF_FOOTER_LOGO_HEIGHT_PT + 2.5;

  pdf.setDrawColor?.(220, 220, 224);
  pdf.setLineWidth?.(0.45);
  pdf.line?.(sideMargin, footerY - 14, width - sideMargin, footerY - 14);

  pdf.addImage?.(
    NEXT_OS_PDF_WORDMARK,
    "JPEG",
    brandX,
    brandY,
    PDF_FOOTER_LOGO_WIDTH_PT,
    PDF_FOOTER_LOGO_HEIGHT_PT,
    undefined,
    "FAST",
  );

  const titleX = brandX + PDF_FOOTER_LOGO_WIDTH_PT + PDF_FOOTER_BRAND_GAP_PT;
  const availableTitleWidth = Math.max(60, width - sideMargin - titleX - 92);
  const titleText = String(title || "Documento");
  const titleLines = pdf.splitTextToSize?.(titleText, availableTitleWidth) || [titleText];

  pdf.setFontSize?.(7.4);
  pdf.setTextColor?.(105, 105, 112);
  pdf.text?.(String(titleLines[0] || titleText), titleX, footerY);
  pdf.text?.(`Página ${pageIndex + 1} de ${pageCount}`, width - sideMargin, footerY, { align: "right" });
}

async function renderExplicitPdfPages({ pdf, root, pageElements, title }) {
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const contentWidthPt = pageWidth - (PDF_EXPLICIT_SIDE_MARGIN_PT * 2);
  const contentHeightPt = pageHeight
    - PDF_EXPLICIT_TOP_MARGIN_PT
    - PDF_EXPLICIT_BOTTOM_MARGIN_PT
    - PDF_EXPLICIT_FOOTER_SPACE_PT;
  const sourceWidth = Math.max(SOURCE_WIDTH_PX, Number(root.scrollWidth) || 0, Number(root.clientWidth) || 0);

  for (let index = 0; index < pageElements.length; index += 1) {
    const element = pageElements[index];
    if (index > 0) pdf.addPage();
    const width = Math.max(1, Number(element.scrollWidth) || Number(element.offsetWidth) || sourceWidth);
    const height = Math.max(1, Number(element.scrollHeight) || Number(element.offsetHeight) || 1);
    const canvas = await html2canvas(element, {
      scale: 2,
      useCORS: true,
      allowTaint: false,
      backgroundColor: "#ffffff",
      logging: false,
      width,
      height,
      windowWidth: sourceWidth,
      windowHeight: height,
      scrollX: 0,
      scrollY: 0,
    });
    const scale = Math.min(contentWidthPt / canvas.width, contentHeightPt / canvas.height);
    const renderedWidth = canvas.width * scale;
    const renderedHeight = canvas.height * scale;
    const x = PDF_EXPLICIT_SIDE_MARGIN_PT + ((contentWidthPt - renderedWidth) / 2);
    pdf.addImage(
      canvas.toDataURL("image/jpeg", 0.92),
      "JPEG",
      x,
      PDF_EXPLICIT_TOP_MARGIN_PT,
      renderedWidth,
      renderedHeight,
    );
    drawPdfFooter(pdf, index, pageElements.length, title, PDF_EXPLICIT_SIDE_MARGIN_PT);
  }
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
    const explicitPages = Array.from(root.children || []).filter((element) => element.hasAttribute?.("data-pdf-page"));
    if (explicitPages.length) {
      await renderExplicitPdfPages({ pdf, root, pageElements: explicitPages, title });
      return pdf.output("blob");
    }

    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const margins = compactPdfMargins(root);
    const contentWidthPt = pageWidth - (margins.side * 2);
    const contentHeightPt = pageHeight - margins.top - margins.bottom - margins.footer;
    const sourceWidth = Math.max(SOURCE_WIDTH_PX, Number(root.scrollWidth) || 0, Number(root.clientWidth) || 0);
    const pageHeightPx = contentHeightPt * sourceWidth / contentWidthPt;
    const layout = collectPdfLayout(root, pageHeightPx);
    const pages = calculatePdfPageSlices({
      contentHeight: layout.contentHeight,
      pageHeight: pageHeightPx,
      blocks: layout.blocks,
      tables: layout.tables,
    });
    const sourceToPdfScale = contentWidthPt / sourceWidth;
    // html2canvas clones the document in a scrollbar-free iframe. A desktop
    // scrollbar can make the source body narrower than that clone even when
    // both viewports have the same size. Keep the measured wrapping for every
    // crop, without changing the source document or explicit-page exports.
    const measuredBodyWidth = root.tagName === "BODY" ? root.getBoundingClientRect().width : 0;
    const alignCloneWidth = (clonedDocument) => {
      const body = clonedDocument.body;
      if (!body || !(measuredBodyWidth > 0)
        || Math.abs(body.getBoundingClientRect().width - measuredBodyWidth) < 0.5) return;
      body.style.setProperty("box-sizing", "border-box", "important");
      body.style.setProperty("width", `${measuredBodyWidth}px`, "important");
    };
    const tableHeaderCanvases = new Map();

    for (let index = 0; index < pages.length; index += 1) {
      const page = pages[index];
      if (index > 0) pdf.addPage();
      const repeatedHeader = page.repeatTableHeaderId === undefined
        ? null
        : layout.tables.find((table) => table.id === page.repeatTableHeaderId)?.header;
      let repeatedHeaderHeightPt = 0;
      if (repeatedHeader?.element) {
        let headerCanvas = tableHeaderCanvases.get(repeatedHeader.tableId);
        if (!headerCanvas) {
          headerCanvas = await html2canvas(repeatedHeader.element, {
            scale: 2,
            useCORS: true,
            allowTaint: false,
            backgroundColor: "#ffffff",
            logging: false,
            width: Math.max(1, Math.ceil(repeatedHeader.width)),
            height: Math.max(1, Math.ceil(repeatedHeader.height)),
            windowWidth: sourceWidth,
            scrollX: 0,
            scrollY: 0,
            onclone: alignCloneWidth,
          });
          tableHeaderCanvases.set(repeatedHeader.tableId, headerCanvas);
        }
        const headerWidthPt = Math.min(contentWidthPt, repeatedHeader.width * sourceToPdfScale);
        repeatedHeaderHeightPt = repeatedHeader.height * sourceToPdfScale;
        pdf.addImage(
          headerCanvas.toDataURL("image/jpeg", 0.92),
          "JPEG",
          margins.side + (repeatedHeader.left * sourceToPdfScale),
          margins.top,
          headerWidthPt,
          repeatedHeaderHeightPt,
        );
      }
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
        onclone: alignCloneWidth,
      });
      const availableSliceHeightPt = Math.max(1, contentHeightPt - repeatedHeaderHeightPt);
      const renderedHeight = Math.min(availableSliceHeightPt, canvas.height * contentWidthPt / canvas.width);
      pdf.addImage(
        canvas.toDataURL("image/jpeg", 0.92),
        "JPEG",
        margins.side,
        margins.top + repeatedHeaderHeightPt,
        contentWidthPt,
        renderedHeight,
      );
      drawPdfFooter(pdf, index, pages.length, title, margins.side);
    }

    return pdf.output("blob");
  } finally {
    frame?.remove();
  }
}

/**
 * @param {{ html?: string, title?: string, fileName?: string, renderRoot?: HTMLElement, buildPdfBlob?: (options: unknown) => Promise<Blob>, driveSave?: unknown, onDownload?: () => unknown, onPrint?: () => unknown, onShare?: () => unknown, onClose?: () => unknown }} [options]
 */
export async function previewPdfHtml(options = {}) {
  if (running) return false;
  running = true;
  const { title = "documento", fileName = "", buildPdfBlob } = options;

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
      onShare: canSharePdf(blob, fileName || title)
        ? () => sharePdfFile(blob, fileName || title, options.onShare)
        : undefined,
      onDownload: () => downloadActivePdf(fileName || title, options.onDownload),
      onPrint: () => printActivePdf(options.onPrint),
      onClose: () => {
        closePdfPreview();
        notifyPdfAction(options.onClose);
      },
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
