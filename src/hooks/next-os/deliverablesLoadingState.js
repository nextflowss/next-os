/** A lista de entregáveis é a fonte principal da página.
 * Falhas em dados complementares (cliente, ciclo, projeto, tarefa)
 * não devem esconder um quadro de entregáveis que já carregou.
 * Uma falha 401/403 na leitura principal não pode expor dados em cache.
 */
export function getDeliverablesLoadingState(pieceQuery, relatedQueries = {}) {
  const related = Object.entries(relatedQueries);
  const queries = [pieceQuery, ...related.map(([, query]) => query)];
  const hasPieceSnapshot = Array.isArray(pieceQuery?.data);
  const primaryError = pieceQuery?.error || null;
  const status = Number(primaryError?.status ?? primaryError?.response?.status ?? primaryError?.data?.status ?? 0);
  const accessDenied = status === 401 || status === 403;
  return {
    isLoading: !hasPieceSnapshot && Boolean(pieceQuery?.isPending),
    isFetching: queries.some((query) => Boolean(query?.isFetching)),
    error: primaryError && (accessDenied || !hasPieceSnapshot) ? primaryError : null,
    usingCachedPecas: Boolean(primaryError && hasPieceSnapshot && !accessDenied),
    partialErrors: related.filter(([, query]) => Boolean(query?.error)).map(([name]) => name),
  };
}
