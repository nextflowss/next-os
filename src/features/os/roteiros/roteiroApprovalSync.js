/** O fluxo de aprovação usa a mesma substituição dos Entregáveis:
 * novo arquivo, novo vínculo, descarte seguro do PDF anterior.
 * A versão é identificada pelo conteúdo, NUNCA apenas pela data do Drive. */
export async function roteiroContentHash({ videos, role, cycleName, branding }) {
  const payload = JSON.stringify({ formatVersion: 3, videos, role, cycleName, branding });
  const bytes = new TextEncoder().encode(payload);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function roteiroPdfMatchesApprovedContent(generation, role, expectedHash) {
  const variant = role === "producao" ? "producao" : "cliente";
  return Boolean(/^[a-f0-9]{64}$/.test(String(expectedHash || ""))
    && generation?.[`drive_${variant}_pdf_content_hash`] === expectedHash
    && generation?.[`drive_${variant}_pdf_file_id`]
    && generation?.[`drive_${variant}_pdf_url`]);
}

/** Compatibilidade para visualização do histórico, não para decidir uploads. */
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
