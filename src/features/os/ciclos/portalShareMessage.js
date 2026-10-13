// Compartilhamento compacto: o próprio WhatsApp já mostra a prévia do link.
// Não repetir toda a lista de módulos, nem explicações longas de instalação.
export function buildClientPortalMessage(cliente, url, pin = "") {
  const firstName = String(cliente?.nome || "").trim().split(/\s+/)[0] || "cliente";
  const currentPin = /^\d{4}$/.test(String(pin).trim()) ? String(pin).trim() : "";
  return [
    `Olá, ${firstName}! Seu *Portal do Cliente Next* está disponível.`,
    "",
    "Acompanhe *roteiros, vídeos, aprovações, agenda e pagamentos* em um só lugar.",
    "",
    `*Acesse:* ${url}`,
    `*PIN:* ${currentPin || "use o código já enviado pela Next"}`,
    "",
    "Abra o link e digite o PIN. Você também pode salvar o portal na tela inicial.",
  ].join("\n");
}
