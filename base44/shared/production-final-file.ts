type DeliverableFileRecord = {
  link_do_arquivo?: unknown;
  tipo_de_peca?: unknown;
  quantidade_total?: unknown;
  quantidade_concluida?: unknown;
};

export function hasIncompletePhotoAlbum(piece: DeliverableFileRecord | null | undefined): boolean {
  const total = Number(piece?.quantidade_total);
  const completed = Number(piece?.quantidade_concluida);
  return piece?.tipo_de_peca === "foto" && Number.isFinite(total) && total > 1
    && !(Number.isFinite(completed) && completed >= total);
}

/**
 * O link final confirmado do entregável libera a etapa de aprovação.
 * Links de roteiro ou de arquivos brutos não são sinal de entrega ao cliente.
 * Retorna false para valores sem URL válida.
 */
export function hasFinalDeliverableFile(piece: DeliverableFileRecord | null | undefined): boolean {
  if (hasIncompletePhotoAlbum(piece)) return false;
  const value = String(piece?.link_do_arquivo || "").trim();
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}
