const CLOSED_TASK_STATUSES = new Set(["concluida", "concluído", "concluido", "cancelada", "cancelado"]);
const CLOSED_CYCLE_STATUSES = new Set(["concluido", "concluído", "cancelado", "cancelada"]);
const ACTIVE_CONTRACT_STATUSES = new Set(["ativo", "active"]);
const PAID_STATUSES = new Set(["pago", "paid", "quitado"]);
const STOPPED_PIECE_STATUSES = new Set(["parada", "bloqueada", "aguardando_aprovacao", "aguardando aprovação"]);

const text = (value) => String(value || "").trim().toLowerCase();
const date = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : "";

export function normalizeCollections(collections) {
  return Object.fromEntries(Object.entries(collections).map(([entity, records]) => [entity, records.map((record) => ({ ...record, _active: record.arquivado !== true }))]));
}

export const isOpenTask = (record) => text(record.status)
  ? !CLOSED_TASK_STATUSES.has(text(record.status))
  : !record.concluida;
export const isOpenCycle = (record) => !CLOSED_CYCLE_STATUSES.has(text(record.status_do_ciclo));
export const isActiveContract = (record) => ACTIVE_CONTRACT_STATUSES.has(text(record.status_contrato));
export const isPaid = (record) => PAID_STATUSES.has(text(record.status_pagamento));
export const isPendingPiece = (record) => text(record.status_da_peca)
  ? text(record.status_da_peca) !== "publicado"
  : !record.publicado;
export const isStoppedPiece = (record) => STOPPED_PIECE_STATUSES.has(text(record.status_da_peca));
export const isAuditFailure = (record) => ["falha", "failed", "erro", "error"].includes(text(record.status_processamento)) || Boolean(String(record.erro_processamento || "").trim());
export const recordDate = date;
