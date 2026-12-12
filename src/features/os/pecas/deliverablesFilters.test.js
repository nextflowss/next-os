import { describe, expect, it } from "vitest";
import { currentLocalMonth, monthOptionsForPieces, pieceMonth, selectVisiblePieces, countVisiblePieces } from "./deliverablesFilters";

const cycles = {
  out: { id: "out", mes_referencia: "2026-10", cliente_id: "cliente1" },
  set: { id: "set", mes_referencia: "2026-09", cliente_id: "cliente1" },
};
const getCycle = (id) => cycles[id] || null;
const getProject = () => null;
const base = { getCycle, getProject, responsibleKey: (p) => p.responsavel_id, search: "", clientId: "todos", ownerId: "todos" };
const pieces = [
  { id: "a", ciclo_mensal_id: "out", status_da_peca: "producao" },
  { id: "b", ciclo_mensal_id: "out", status_da_peca: "aguardando_aprovacao" },
  { id: "c", ciclo_mensal_id: "out", status_da_peca: "publicado", data_publicacao_real: "2026-11-02" },
  { id: "d", ciclo_mensal_id: "set", status_da_peca: "publicado", data_publicacao_real: "2026-10-02" },
  { id: "e", ciclo_mensal_id: "out", status_da_peca: "cancelado" },
  { id: "f", projeto_id: "site", prazo: "2026-10-31", status_da_peca: "aprovado" },
  { id: "g", projeto_id: "site", prazo: "2026-09-30", status_da_peca: "publicado" },
  { id: "h", projeto_id: "site", status_da_peca: "producao" },
];

function filter(extra = {}) {
  return selectVisiblePieces(pieces, { ...base, month: "2026-10", status: "ativos", ...extra });
}
describe("Entregáveis - isolamento mensal", () => {
  it("usa o mes local e referencia contratada para ciclos", () => {
    expect(currentLocalMonth(new Date(2026, 9, 23, 12))).toBe("2026-10");
    expect(pieceMonth(pieces[2], cycles.out)).toBe("2026-10");
    expect(pieceMonth(pieces[3], cycles.set)).toBe("2026-09");
  });
  it("mostra apenas o mes, nao meses anteriores publicados nem cancelados", () => {
    expect(filter().map((p) => p.id)).toEqual(["a", "b", "c", "f"]);
    expect(countVisiblePieces(filter())).toEqual({ total: 4, producao: 1, aprovacao: 1, publicadas: 1 });
  });
  it("publicados do mes selecionado seguem mes do ciclo, nao data real", () => {
    expect(filter({ status: "publicado" }).map((p) => p.id)).toEqual(["c"]);
    expect(filter({ month: "2026-09", status: "publicado" }).map((p) => p.id)).toEqual(["d", "g"]);
  });
  it("andamento inclui producao, aguardando e aprovados, nao publicados", () => {
    expect(filter({ status: "andamento" }).map((p) => p.id)).toEqual(["a", "b", "f"]);
  });
  it("historico, cancelados e contexto do ciclo antigo continuam acessiveis", () => {
    expect(filter({ month: "todos", status: "publicado" }).map((p) => p.id)).toEqual(["c", "d", "g"]);
    expect(filter({ status: "cancelado" }).map((p) => p.id)).toEqual(["e"]);
    expect(filter({ month: "todos", cycleId: "set" }).map((p) => p.id)).toEqual(["d"]);
  });
  it("inclui avulsos por data prevista/prazo e permite consultar sem ciclo", () => {
    expect(filter({ month: "sem_ciclo" }).map((p) => p.id)).toEqual(["f", "g", "h"]);
    expect(monthOptionsForPieces(pieces, getCycle, "2026-10")).toEqual(["2026-10", "2026-09"]);
  });

  it("filtra os ultimos 7/15 dias pelo prazo do entregavel, sem herdar o mes inteiro do ciclo", () => {
    const customPieces = [
      { id: "early", ciclo_mensal_id: "out", prazo: "2026-11-01", status_da_peca: "aprovado" },
      { id: "today", ciclo_mensal_id: "out", prazo: "2026-11-18", status_da_peca: "producao" },
      { id: "published", ciclo_mensal_id: "out", data_publicacao_real: "2026-11-16", data_publicacao_prevista: "2026-10-10", status_da_peca: "publicado" },
      { id: "future", ciclo_mensal_id: "out", prazo: "2026-11-29", status_da_peca: "producao" },
    ];
    const props = { ...base, today: "2026-11-18", month: "7d", status: "ativos" };
    expect(selectVisiblePieces(customPieces, props).map((p) => p.id)).toEqual(["today", "published"]);
    expect(selectVisiblePieces(customPieces, { ...props, month: "15d" }).map((p) => p.id)).toEqual(["today", "published"]);
    expect(selectVisiblePieces(customPieces, { ...props, month: "custom", dateFrom: "2026-11-25", dateTo: "2026-11-30" }).map((p) => p.id)).toEqual(["future"]);
    expect(selectVisiblePieces(customPieces, { ...props, month: "custom", dateFrom: "2026-12-01", dateTo: "2026-11-30" })).toEqual([]);
  });

  it("ultimos 30 dias preserva trabalho aberto do ciclo anterior e exclui historico antigo", () => {
    cycles.out.status_do_ciclo = "em_andamento";
    cycles.set.status_do_ciclo = "concluido";
    const visible = filter({ month: "30d", today: "2026-11-03" }).map((p) => p.id);
    expect(visible).toEqual(["a", "b", "c", "f"]);
  });
});

it("separa link do arquivo final de aprovação, publicação e arquivos brutos", () => {
  const records = [
    { id: "uploaded", status_da_peca: "producao", link_do_arquivo: "https://drive.google.com/file/d/abc/view" },
    { id: "album", status_da_peca: "aprovado", link_do_arquivo: "https://drive.google.com/drive/folders/abc" },
    { id: "raw", status_da_peca: "producao", link_brutos: "https://drive.google.com/drive/folders/raw" },
    { id: "invalid", status_da_peca: "producao", link_do_arquivo: "javascript:alert(1)" },
    { id: "cancelled", status_da_peca: "cancelado", link_do_arquivo: "https://example.com/video" },
  ];
  const find = (fileStatus, status = "ativos") => selectVisiblePieces(records, { ...base, month: "todos", fileStatus, status }).map((p) => p.id);
  expect(find("vinculado")).toEqual(["uploaded", "album"]);
  expect(find("vinculado", "aprovado")).toEqual(["album"]);
  expect(find("vinculado", "publicado")).toEqual([]);
  expect(find("vinculado", "cancelado")).toEqual(["cancelled"]);
  expect(find("sem_vinculo")).toEqual(["raw", "invalid"]);
});
