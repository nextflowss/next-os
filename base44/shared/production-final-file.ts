/**
 * O link final confirmado do entregável libera a etapa de aprovação.
 * Links de roteiro ou de arquivos brutos não são sinal de entrega ao cliente.
 * Retorna false para valores sem URL válida.
 */
export function hasFinalDeliverableFile(piece: { link_do_arquivo?: unknown } | null | undefined): boolean {
  const value = String(piece?.link_do_arquivo || "").trim();
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}
