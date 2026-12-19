// The history API is capped at 500 rows. Do not attest a receipt based on
// partial history, a different account, or an ambiguous/reversed movement.
export function findNativeReceiptMovement(history, { accountId, baixaId, movementId = undefined }) {
  if (!Array.isArray(history) || history.length >= 500 || !accountId || (!baixaId && !movementId)) return null;
  if (history.some(row => row?.financeiro_origem_id !== accountId)) return null;
  const movements = history.filter(row => (!baixaId || row.baixa_id === baixaId)
    && (!movementId || row.id === movementId)
    && ["parcial", "total"].includes(row.baixa_tipo));
  if (movements.length !== 1) return null;
  const movement = movements[0];
  if (!movement.id || movement.arquivado === true || movement.status_pagamento !== "pago") return null;
  if (history.filter(row => row.id === movement.id).length !== 1
    || history.some(row => row.baixa_tipo === "estorno" && row.baixa_estorno_de_id === movement.id)) return null;
  return movement;
}

// Fluxo de leitura pos-baixa confirmada: o recibo nao depende do carregamento
// completo da tela financeira. Mantem a checagem do movimento persistido.
export async function presentConfirmedReceipt({
  baixaId,
  loadHistory,
  previewReceipt,
  refreshFinancials,
  onRefreshError = (/** @type {unknown} */ _error) => {},
  nativeAccountId,
  isCurrent = () => true,
}) {
  try {
    const history = await loadHistory();
    if (!isCurrent()) return { entry: null, opened: false };
    const entry = nativeAccountId ? findNativeReceiptMovement(history, { accountId: nativeAccountId, baixaId }) : (Array.isArray(history) ? history : []).find((movement) => (
      movement.baixa_id === baixaId
      && ["parcial", "total"].includes(String(movement.baixa_tipo || ""))
    ));
    if (!entry) return { entry: null, opened: false };
    const opened = await previewReceipt(entry);
    return { entry, opened: opened === true };
  } finally {
    // A consulta de atualizacao pode ser lenta, mas nao e pre-requisito
    // para mostrar o PDF do movimento ja confirmado pelo backend.
    void Promise.resolve().then(() => isCurrent() ? refreshFinancials() : undefined).catch(error => { if (isCurrent()) onRefreshError(error); });
  }
}
