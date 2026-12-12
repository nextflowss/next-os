import { clientPortalGreetingName } from "@/lib/client-display";

// Compartilhamento compacto do Portal do Cliente.
// O PIN só é enviado quando acabou de ser criado. Recompartilhamentos nunca expõem a senha.
export function buildClientPortalMessage(cliente, url, pin = "") {
  const recipientName = clientPortalGreetingName(cliente);
  const initialPin = /^\d{4}$/.test(String(pin).trim()) ? String(pin).trim() : "";
  const lines = [
    `Olá, ${recipientName}! Seu *Portal do Cliente Next* está disponível.`,
    "",
    "Acompanhe *entregas, aprovações, agenda, cobranças e contrato* em um só lugar.",
    "",
    `*Acesse:* ${url}`,
  ];
  if (initialPin) {
    lines.push("", "🔐 *PIN do primeiro acesso*", initialPin, "", "_Guarde este PIN. Ele continuará sendo sua senha do Portal._");
  } else {
    lines.push("", "_Se este aparelho já estiver conectado, o Portal abre direto. Caso peça autenticação, use o seu PIN cadastrado._");
  }
  lines.push("", "Você também pode instalar o Portal na tela inicial do celular.");
  return lines.join("\n");
}
