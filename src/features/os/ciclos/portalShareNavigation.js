import { normalizeBase44FunctionError } from "@/services/ai/aiResponse";

/**
 * URL direta aberta SOMENTE pelo clique de um link real.
 * Evita window.open("about:blank") e redirecionamentos assíncronos,
 * que podem deixar uma aba branca no Safari/iOS/PWA.
 */
export function buildPortalWhatsAppUrl(phone, message, userAgent = "") {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!/^\d{10,15}$/.test(digits)) return "";
  const text = encodeURIComponent(String(message || ""));
  const mobile = /Android|iPhone|iPad|iPod/i.test(String(userAgent || ""));
  return mobile
    ? "https://wa.me/" + digits + "?text=" + text
    : "https://web.whatsapp.com/send?phone=" + digits + "&text=" + text;
}

export function portalShareErrorMessage(error) {
  const normalized = normalizeBase44FunctionError(error);
  if (normalized.status === 401 && normalized.code !== "PORTAL_PIN_INCORRECT") {
    return "Sua sessão administrativa expirou. Entre novamente no Next OS para compartilhar o portal. O PIN do cliente não foi alterado.";
  }
  if (normalized.status === 403) {
    return "Seu acesso não tem permissão para compartilhar este portal. Verifique seu perfil no Next OS.";
  }
  if (normalized.code === "PORTAL_PIN_INCORRECT") {
    return "O PIN informado não corresponde ao PIN já cadastrado. Ele não foi modificado.";
  }
  return normalized.message || "Não foi possível preparar o compartilhamento.";
}
