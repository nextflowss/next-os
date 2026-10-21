// Fluxo de leitura pos-baixa confirmada: o recibo nao depende do carregamento
// completo da tela financeira. Mantem a checagem do movimento persistido.
export async function presentConfirmedReceipt({
  baixaId,
  loadHistory,
  previewReceipt,
  refreshFinancials,
  onRefreshError = () => {},
}) {
  try {
    const history = await loadHistory();
    const entry = (Array.isArray(history) ? history : []).find((movement) => (
      movement.baixa_id === baixaId
      && ["parcial", "total"].includes(String(movement.baixa_tipo || ""))
    ));
    if (!entry) return { entry: null, opened: false };
    const opened = await previewReceipt(entry);
    return { entry, opened: opened === true };
  } finally {
    // A consulta de atualizacao pode ser lenta, mas nao e pre-requisito
    // para mostrar o PDF do movimento ja confirmado pelo backend.
    void Promise.resolve().then(refreshFinancials).catch(onRefreshError);
  }
}
