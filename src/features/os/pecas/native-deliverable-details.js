import { clientDisplayName } from "@/lib/client-display";
import { formatDateBR } from "@/lib/date-format";
import { getDeliverableProgress, safeExternalHref } from "./deliverableProgress";
import { normalizePecaStatus, PECA_STATUS_OPTIONS } from "./peca.schema";

const thingId = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value);
const text = (value) => typeof value === "string" ? value.trim() : "";
const knownDate = (value) => /^\d{4}-\d{2}-\d{2}(?:[T ].*)?$/.test(text(value)) ? formatDateBR(value) : "";
const belongs = (record, empresaId) => record && (record.empresa_id == null || record.empresa_id === empresaId);

export function nativeDeliveryPiece(pieces, { empresaId, id, cycleId = "", projectId = "" }) {
  if (typeof empresaId !== "string" || !empresaId || !thingId(id)) return null;
  const matching = pieces.filter((item) => item?.id === id);
  if (matching.length !== 1) return null;
  const piece = matching[0];
  return belongs(piece, empresaId) && (!cycleId || piece.ciclo_mensal_id === cycleId)
    && (!projectId || piece.projeto_id === projectId) ? piece : null;
}

export function deliverableCycleHistoryRoute(cycleId) {
  return thingId(cycleId) ? `/os/roteiros?${new URLSearchParams({ ciclo: cycleId })}` : "";
}

export function buildNativeDeliveryDetails({ piece, empresaId, cycle, project, client, responsibleName }) {
  if (!piece || !belongs(piece, empresaId)) return null;
  const contextClient = text(piece.cliente_id);
  const related = (record, id) => belongs(record, empresaId) && thingId(id)
    && record.id === id && !(contextClient && record.cliente_id && record.cliente_id !== contextClient);
  const verifiedCycle = related(cycle, piece.ciclo_mensal_id) ? cycle : null;
  const verifiedProject = related(project, piece.projeto_id) ? project : null;
  const ids = new Set([contextClient, verifiedCycle?.cliente_id, verifiedProject?.cliente_id].filter(Boolean));
  const verifiedClient = ids.size === 1 && belongs(client, empresaId) && ids.has(client.id) ? client : null;
  const state = text(piece.status_da_peca);
  const status = state && PECA_STATUS_OPTIONS.find((item) => item.value === normalizePecaStatus(state))?.label;
  const progress = getDeliverableProgress(piece);
  return {
    title: text(piece.nome_peca) || "Entregável",
    topic: text(piece.tema_titulo),
    client: verifiedClient ? clientDisplayName(verifiedClient, "") : "",
    cycle: text(verifiedCycle?.nome_ciclo) || text(verifiedCycle?.mes_referencia),
    project: text(verifiedProject?.titulo) || text(verifiedProject?.nome_projeto),
    status: status || "Não confirmado",
    dueDate: knownDate(piece.prazo),
    expectedPublication: knownDate(piece.data_publicacao_prevista),
    actualPublication: knownDate(piece.data_publicacao_real),
    channel: text(piece.canal),
    responsible: text(responsibleName),
    progress: progress.isBatch && Number.isFinite(progress.percent) ? progress.summary : "",
    hasFileReference: Boolean(safeExternalHref(piece.link_do_arquivo)),
    archived: piece.arquivado === true,
    historyPath: verifiedCycle && ids.size <= 1 ? deliverableCycleHistoryRoute(verifiedCycle.id) : "",
  };
}

