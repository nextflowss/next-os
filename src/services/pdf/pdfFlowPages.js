// Paginação opt-in para propostas: mede os blocos no DOM antes de rasterizar.
// Nenhum serviço, entidade, contrato ou outro exportador usa este fluxo.
const SHEET_HEIGHT_PX = 1100;
const TOLERANCE = 2;
const overflows = (body) => body.scrollHeight > body.clientHeight + TOLERANCE;
const heading = (el) => /^H[123]$/.test(el?.tagName || "");

function createSheet(doc, parent, first, cover, companyLabel) {
  const sheet = doc.createElement("section");
  sheet.className = "proposal-print-page";
  sheet.setAttribute("data-pdf-page", "");
  sheet.style.height = SHEET_HEIGHT_PX + "px";
  if (first) {
    cover.forEach((item) => sheet.appendChild(item.cloneNode(true)));
  } else {
    const header = doc.createElement("div");
    header.className = "proposal-page-running-head";
    const label = doc.createElement("span");
    label.textContent = "NEXT  /  PROPOSTA COMERCIAL";
    const company = doc.createElement("span");
    company.textContent = companyLabel;
    header.append(label, company);
    sheet.appendChild(header);
  }
  const body = doc.createElement("main");
  body.className = "proposal-page-body";
  sheet.appendChild(body);
  parent.appendChild(sheet);
  return { sheet, body, items: 0 };
}

function appendIfFits(page, element) {
  page.body.appendChild(element);
  if (!overflows(page.body)) {
    page.items += 1;
    return true;
  }
  element.remove();
  return false;
}

function cloneTableSkeleton(original) {
  const table = original.cloneNode(false);
  table.removeAttribute("data-pdf-block");
  table.removeAttribute("data-pdf-split");
  if (original.tHead) table.appendChild(original.tHead.cloneNode(true));
  table.appendChild(original.ownerDocument.createElement("tbody"));
  return table;
}

/**
 * Transforma o fluxo de uma proposta em páginas A4 explícitas, sem cortar
 * títulos, linhas de tabela, itens de lista nem um bloco de investimento.
 * Se algum bloco for grande demais para uma página, restaura o DOM original
 * e permite que o renderizador existente trate o caso legado.
 */
export function paginateProposalPdf(root) {
  const doc = root?.ownerDocument;
  const original = root?.querySelector?.(".page");
  const content = original?.querySelector?.(".content");
  if (!doc || !original || !content) return false;

  const items = Array.from(content.children).filter((element) => !element.hasAttribute("data-pdf-footer"));
  const cover = Array.from(original.children).filter((element) => (
    element.classList.contains("brand-strip") || element.classList.contains("cover")
  ));
  const companyLabel = original.querySelector(".company")?.textContent?.trim() || "";
  const pages = [];
  const makePage = () => {
    const page = createSheet(doc, root, pages.length === 0, cover, companyLabel);
    pages.push(page);
    return page;
  };
  let current = makePage();
  let failed = false;

  function advancePage() {
    let carried = null;
    if (current.items > 0 && heading(current.body.lastElementChild)) {
      carried = current.body.lastElementChild;
      carried.remove();
      current.items -= 1;
    }
    current = makePage();
    if (carried && !appendIfFits(current, carried)) failed = true;
  }

  function placeBlock(source) {
    const block = source.cloneNode(true);
    if (appendIfFits(current, block)) return;
    if (current.items === 0 && pages.length > 1) { failed = true; return; }
    advancePage();
    if (!failed && !appendIfFits(current, block)) failed = true;
  }

  function placeTable(source) {
    const rows = Array.from(source.tBodies).flatMap((body) => Array.from(body.rows));
    if (!rows.length) { placeBlock(source); return; }
    let fragment;
    for (const row of rows) {
      if (!fragment) {
        fragment = cloneTableSkeleton(source);
        current.body.appendChild(fragment);
      }
      const cellRow = row.cloneNode(true);
      fragment.tBodies[0].appendChild(cellRow);
      if (!overflows(current.body)) continue;
      cellRow.remove();
      const hadRows = fragment.tBodies[0].rows.length > 0;
      if (!hadRows) {
        fragment.remove();
        if (current.items === 0 && pages.length > 1) { failed = true; return; }
      } else {
        current.items += 1;
      }
      advancePage();
      if (failed) return;
      fragment = cloneTableSkeleton(source);
      current.body.appendChild(fragment);
      fragment.tBodies[0].appendChild(cellRow);
      if (overflows(current.body)) { failed = true; return; }
    }
    if (fragment?.tBodies?.[0]?.rows.length) current.items += 1;
  }

  function placeList(source) {
    const listItems = Array.from(source.children).filter((el) => el.tagName === "LI");
    if (!listItems.length) { placeBlock(source); return; }
    let list;
    let startIndex = 0;
    for (let i = 0; i < listItems.length; i += 1) {
      if (!list) {
        list = source.cloneNode(false);
        list.removeAttribute("data-pdf-block");
        list.removeAttribute("data-pdf-split");
        if (list.tagName === "OL") list.start = (Number(source.start) || 1) + i;
        current.body.appendChild(list);
        startIndex = i;
      }
      const copy = listItems[i].cloneNode(true);
      list.appendChild(copy);
      if (!overflows(current.body)) continue;
      copy.remove();
      if (i === startIndex) {
        list.remove();
        if (current.items === 0 && pages.length > 1) { failed = true; return; }
      } else {
        current.items += 1;
      }
      advancePage();
      if (failed) return;
      list = source.cloneNode(false);
      list.removeAttribute("data-pdf-block");
      list.removeAttribute("data-pdf-split");
      if (list.tagName === "OL") list.start = (Number(source.start) || 1) + i;
      current.body.appendChild(list);
      list.appendChild(copy);
      startIndex = i;
      if (overflows(current.body)) { failed = true; return; }
    }
    if (list?.children.length) current.items += 1;
  }

  for (const source of items) {
    if (failed) break;
    if (source.tagName === "TABLE") placeTable(source);
    else if (["UL", "OL"].includes(source.tagName)) placeList(source);
    else placeBlock(source);
  }

  if (failed || pages.some((page) => overflows(page.body))) {
    pages.forEach((page) => page.sheet.remove());
    return false;
  }
  pages.slice(1).forEach((page) => {
    if (!page.items) page.sheet.remove();
  });
  original.remove();
  return true;
}
