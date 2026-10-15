/**
 * Os dois PDFs são atualizados no próprio arquivo do Drive pela função
 * saveRoteiroPdfToDrive (PATCH multipart), preservando os IDs e os links.
 * Não reenviar o PDF quando ele já foi salvo após a última revisão.
 */
export function roteiroPdfAlreadySavedAfterRevision(generation, role) {
  const variant = role === "producao" ? "producao" : "cliente";
  const fileId = String(generation?.[`drive_${variant}_pdf_file_id`] || "").trim();
  const url = String(generation?.[`drive_${variant}_pdf_url`] || "").trim();
  const savedAt = Date.parse(String(generation?.[`drive_${variant}_pdf_saved_at`] || ""));
  const revisedAt = Date.parse(String(generation?.ultima_revisao_em || generation?.gerado_em || ""));
  return Boolean(fileId && /^https:\/\/drive\.google\.com\//i.test(url)
    && Number.isFinite(savedAt) && Number.isFinite(revisedAt) && savedAt >= revisedAt);
}

export function savedRoteiroPdf(generation, role) {
  const variant = role === "producao" ? "producao" : "cliente";
  return {
    fileId: String(generation?.[`drive_${variant}_pdf_file_id`] || ""),
    webViewLink: String(generation?.[`drive_${variant}_pdf_url`] || ""),
    savedAt: String(generation?.[`drive_${variant}_pdf_saved_at`] || ""),
    fileRole: variant,
    updatedExisting: true,
  };
}
