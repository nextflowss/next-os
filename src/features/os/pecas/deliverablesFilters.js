import { safeExternalHref } from "./deliverableProgress";
import { normalizePecaStatus } from "./peca.schema";
import { OPERATIONAL_WINDOW_KEY } from "@/features/os/operational-window";
import { recordMatchesDateRange } from "@/features/os/shared/operational-date-range";

export function currentLocalDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** UI-only grouping; monthKey is always YYYY-MM, never a locale-dependent date. */
export function currentLocalMonth(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function pieceMonth(piece, cycle) {
  const ref = String(cycle?.mes_referencia || "");
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(ref)) return ref;
  // Avulsos/projetos: usar entrega prevista ou prazo, sem confundir com ciclo.
  const planned = String(piece?.data_publicacao_prevista || piece?.prazo || "").slice(0, 7);
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(planned)) return planned;
  const actual = String(piece?.data_publicacao_real || "").slice(0, 7);
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(actual) ? actual : "";
}

export function monthOptionsForPieces(pecas, getCycle, current = currentLocalMonth()) {
  const months = new Set([current]);
  for (const piece of pecas) {
    const key = pieceMonth(piece, getCycle(piece.ciclo_mensal_id));
    if (key) months.add(key);
  }
  return [...months].sort((a, b) => b.localeCompare(a));
}

export function matchesPieceStatus(piece, selection) {
  const status = normalizePecaStatus(piece?.status_da_peca);
  if (selection === "cancelado") return status === "cancelado";
  if (selection === "publicado") return status === "publicado";
  if (selection === "andamento") return !["publicado", "cancelado"].includes(status);
  if (selection === "aguardando") return status === "aguardando_aprovacao";
  if (selection === "aprovado") return status === "aprovado";
  return status !== "cancelado"; // Padrão: todos do mês, exceto cancelados.
}

export function selectVisiblePieces(pecas, {
  month, status = "ativos", cycleId = "", projectId = "", clientId = "todos",
  ownerId = "todos", search = "", getCycle, getProject, responsibleKey, today = currentLocalDate(),
  dateFrom = "", dateTo = "", fileStatus = "todos",
}) {
  const term = String(search).trim().toLocaleLowerCase("pt-BR");
  return pecas.filter((piece) => {
    const cycle = getCycle(piece.ciclo_mensal_id);
    const project = getProject(piece.projeto_id);
    const client = piece.cliente_id || cycle?.cliente_id || project?.cliente_id;
    const monthMatches = month === "todos"
      || (["7d", "15d", OPERATIONAL_WINDOW_KEY, "custom"].includes(month)
        ? recordMatchesDateRange(piece, month, {
            kind: "piece", cycle, project, today, from: dateFrom, to: dateTo,
          })
        : month === "sem_ciclo"
          ? !piece.ciclo_mensal_id
          : pieceMonth(piece, cycle) === month);
    const hasFinalFileLink = Boolean(safeExternalHref(piece.link_do_arquivo));
    const fileMatches = fileStatus === "vinculado" ? hasFinalFileLink
      : fileStatus === "sem_vinculo" ? !hasFinalFileLink : true;
    return monthMatches && fileMatches && matchesPieceStatus(piece, status)
      && (!cycleId || piece.ciclo_mensal_id === cycleId)
      && (!projectId || piece.projeto_id === projectId)
      && (clientId === "todos" || client === clientId)
      && (ownerId === "todos" || responsibleKey(piece) === ownerId)
      && (!term || String(piece.nome_peca || "").toLocaleLowerCase("pt-BR").includes(term)
        || String(piece.tema_titulo || "").toLocaleLowerCase("pt-BR").includes(term));
  });
}

export function countVisiblePieces(pieces) {
  const count = (status) => pieces.filter((p) => normalizePecaStatus(p.status_da_peca) === status).length;
  return {
    total: pieces.length,
    publicadas: count("publicado"),
    aprovacao: count("aguardando_aprovacao"),
    producao: pieces.filter((p) => ["producao", "roteiro", "briefing", "revisao_interna"].includes(String(p.status_da_peca || "producao"))).length,
  };
}
