import capture from "html2canvas/dist/html2canvas.esm.js";

function geometry(doc) {
  function rect(node) {
    const r = node.getBoundingClientRect();
    return [r.top, r.left, r.width, r.height, node.offsetTop, node.offsetHeight];
  }
  return {
    viewport: [doc.defaultView.innerWidth, doc.defaultView.innerHeight, doc.documentElement.clientWidth],
    mode: doc.compatMode,
    body: rect(doc.body),
    main: rect(doc.querySelector("main.content")),
    tables: Array.from(doc.querySelectorAll("table.proposal-table"), (table) => ({
      container: rect(table),
      head: rect(table.tHead),
      rows: Array.from(table.tBodies[0].rows, rect),
      font: doc.defaultView.getComputedStyle(table.tBodies[0].rows[0].cells[1]).fontFamily,
    })),
  };
}

export default function captureWithGeometry(target, options = {}) {
  const before = geometry(target.ownerDocument);
  return capture(target, {
    ...options,
    async onclone(doc, element) {
      await options.onclone?.(doc, element);
      (window.__nextPdfQaGeometry ||= []).push({
        target: target.tagName,
        crop: { y: options.y, width: options.width, height: options.height, windowWidth: options.windowWidth, windowHeight: options.windowHeight },
        source: before,
        clone: geometry(doc),
      });
    },
  });
}
