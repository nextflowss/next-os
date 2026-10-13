// Quando a tarefa já conhece uma geração do ciclo, a navegação deve
// reabrir a conversa correspondente. Nunca selecionar chats de outro ciclo.
export function findCycleRoteiroConversationId(generations = [], cycleId = "", clientId = "") {
  const cycle = String(cycleId || "").trim();
  const client = String(clientId || "").trim();
  if (!cycle) return "";

  const rows = (Array.isArray(generations) ? generations : [])
    .filter((item) => String(item?.ciclo_mensal_id || "") === cycle)
    .filter((item) => !client || !item?.cliente_id || String(item.cliente_id) === client)
    .filter((item) => String(item?.conversa_id || "").trim())
    .sort((left, right) => String(right?.ajuste_cliente_solicitado_em || right?.gerado_em || right?.updated_date || "")
      .localeCompare(String(left?.ajuste_cliente_solicitado_em || left?.gerado_em || left?.updated_date || "")));

  // Pedidos de ajuste no Portal têm prioridade: a tarefa deve abrir o pacote
  // que o cliente devolveu, não outra conversa recente.
  return String(rows.find((item) => item.aprovacao_cliente_status === "ajuste_solicitado")?.conversa_id
    || rows[0]?.conversa_id || "").trim();
}

export function roteiroTaskUrl({ clientId = "", cycleId = "", conversationId = "" } = {}) {
  const params = new URLSearchParams();
  if (clientId) params.set("cliente", clientId);
  if (cycleId) params.set("ciclo", cycleId);
  if (conversationId) params.set("conversa", conversationId);
  return "/os/roteiros?" + params.toString();
}
