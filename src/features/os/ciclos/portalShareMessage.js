// Mensagem curta, mantendo as áreas que o cliente encontra no Portal.
export function buildClientPortalMessage(cliente, url, pin = "") {
  const firstName = String(cliente?.nome || "").trim().split(/\s+/)[0] || "cliente";
  return [
    `Olá, ${firstName}! Seu *Portal do Cliente Next* está pronto.`,
    "",
    "Ele reúne o acompanhamento dos serviços e as aprovações, sem precisar pedir atualizações pelo WhatsApp.",
    "",
    "Você encontra: tarefas e progresso, histórico mensal, agenda de gravações, reuniões e publicações, roteiros e vídeos para aprovar ou pedir ajustes, arquivos finais, cobranças, pagamentos, vencimentos e contrato.",
    "",
    `*Link permanente:* ${url}`,
    `*PIN:* ${/^\d{4}$/.test(pin) ? pin : "use o código de 4 números já enviado pela Next"}`,
    "",
    "Para entrar, abra o link e digite o PIN. Para ter o Portal como aplicativo, abra-o no Safari (iPhone) ou Chrome (Android) e escolha *Adicionar à Tela de Início* pelo menu Compartilhar/⋮.",
  ].join("\n");
}
