export function getCatalogComparablePrice(item) {
  if (item?.preco_tipo === "sob_consulta") return Number.POSITIVE_INFINITY;
  const numericPrice = Number(item?.preco || 0);
  if (numericPrice > 0) return numericPrice;

  const label = String(item?.faixa_preco_publica || item?.preco_publico_resumo || "");
  const match = label.match(/R\$\s*([\d.]+(?:,\d{1,2})?)/i);
  if (!match) return Number.POSITIVE_INFINITY;
  const parsed = Number(match[1].replace(/\./g, "").replace(",", "."));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : Number.POSITIVE_INFINITY;
}

export function sortCatalogByPrice(items = []) {
  return [...items].sort((a, b) => {
    const priceDiff = getCatalogComparablePrice(a) - getCatalogComparablePrice(b);
    if (Number.isFinite(priceDiff) && priceDiff !== 0) return priceDiff;
    if (getCatalogComparablePrice(a) !== getCatalogComparablePrice(b)) {
      return getCatalogComparablePrice(a) < getCatalogComparablePrice(b) ? -1 : 1;
    }
    const orderDiff = Number(a?.ordem_exibicao_site || 999) - Number(b?.ordem_exibicao_site || 999);
    if (orderDiff !== 0) return orderDiff;
    return String(a?.nome_produto || "").localeCompare(String(b?.nome_produto || ""), "pt-BR");
  });
}
