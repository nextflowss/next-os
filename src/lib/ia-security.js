/**
 * Regras de segurança para ações de IA e Automações
 * Nível 1 — Livre (sem confirmação)
 * Nível 2 — Requer confirmação + registro obrigatório
 * Nível 3 — Bloqueado (IA não pode executar)
 */

export const IA_LEVELS = {
  LIVRE: 1,
  CONFIRMACAO: 2,
  BLOQUEADO: 3,
};

export const IA_ACTIONS = {
  // ── Nível 1: Livre ──────────────────────────────────────────────────────────
  gerar_roteiro:         { level: 1, label: "Gerar Roteiro",         descricao: "Geração de conteúdo de roteiro via IA" },
  gerar_legenda:         { level: 1, label: "Gerar Legenda",         descricao: "Geração de legenda para publicação" },
  organizar_briefing:    { level: 1, label: "Organizar Briefing",    descricao: "Organização e estruturação de briefing" },
  resumir_cliente:       { level: 1, label: "Resumir Cliente",       descricao: "Resumo e análise da situação do cliente" },
  sugerir_tarefas:       { level: 1, label: "Sugerir Tarefas",       descricao: "Sugestão de tarefas sem criação efetiva" },
  sugerir_prioridade:    { level: 1, label: "Sugerir Prioridade",    descricao: "Análise e sugestão de prioridades" },
  gerar_resumo_dia:      { level: 1, label: "Gerar Resumo do Dia",   descricao: "Resumo operacional do dia gerado pela IA" },
  analisar_gargalos:     { level: 1, label: "Analisar Gargalos",     descricao: "Análise de gargalos operacionais" },
  gerar_ideias:          { level: 1, label: "Gerar Ideias",          descricao: "Geração de ideias de conteúdo" },
  revisar_tarefa:        { level: 1, label: "Revisar Tarefa",        descricao: "Revisão de qualidade e clareza da tarefa" },

  // ── Nível 2: Requer confirmação + registro ───────────────────────────────────
  criar_ciclo:           { level: 2, label: "Criar Ciclo Mensal",    descricao: "Criação de ciclo mensal para um contrato", entidade: "CicloMensal" },
  gerar_pecas:           { level: 2, label: "Gerar Entregáveis",     descricao: "Criação de entregáveis de conteúdo para um ciclo", entidade: "PecaConteudo" },
  gerar_tarefas:         { level: 2, label: "Gerar Tarefas",         descricao: "Criação de tarefas para um entregável ou ciclo", entidade: "Tarefa" },
  criar_cobranca:        { level: 2, label: "Criar Cobrança",        descricao: "Criação de registro financeiro / cobrança", entidade: "Financeiro" },
  atualizar_status:      { level: 2, label: "Atualizar Status",      descricao: "Alteração de status de um registro", entidade: "variada" },
  atualizar_descricao:   { level: 2, label: "Atualizar Descrição",   descricao: "Atualização de descrição ou texto importante", entidade: "variada" },

  // ── Nível 3: Bloqueado ───────────────────────────────────────────────────────
  excluir_registro:      { level: 3, label: "Excluir Registro",      motivo: "Exclusão de dados não é permitida via IA." },
  alterar_valor_contrato:{ level: 3, label: "Alterar Valor Contrato",motivo: "Alterações financeiras críticas requerem acesso manual." },
  marcar_pago:           { level: 3, label: "Marcar Pagamento Pago", motivo: "Confirmação de pagamento deve ser feita manualmente." },
  encerrar_contrato:     { level: 3, label: "Encerrar Contrato",     motivo: "Encerramento de contratos requer validação humana." },
  apagar_cliente:        { level: 3, label: "Apagar Cliente",        motivo: "Remoção de clientes não é permitida via IA." },
  alterar_financeiro:    { level: 3, label: "Alterar Dados Financeiros", motivo: "Dados financeiros críticos não podem ser alterados pela IA." },
};

/**
 * Retorna a configuração de segurança de uma ação.
 * @param {string} actionKey
 * @returns {{ level: number, label: string, descricao?: string, motivo?: string } | null}
 */
export function getActionSecurity(actionKey) {
  return IA_ACTIONS[actionKey] || null;
}

/**
 * Verifica se uma ação é permitida pela IA.
 * Retorna { allowed: bool, needsConfirmation: bool, reason?: string }
 */
export function checkActionPermission(actionKey) {
  const action = IA_ACTIONS[actionKey];
  if (!action) return { allowed: true, needsConfirmation: false };

  if (action.level === 3) {
    return { allowed: false, needsConfirmation: false, reason: action.motivo };
  }
  if (action.level === 2) {
    return { allowed: true, needsConfirmation: true };
  }
  return { allowed: true, needsConfirmation: false };
}

/**
 * Texto de regras de segurança para injetar no prompt do sistema da IA.
 */
export const IA_SECURITY_PROMPT = `
=== REGRAS DE SEGURANÇA OBRIGATÓRIAS ===

NÍVEL 1 — LIVRE (execute sem pedir confirmação):
${Object.entries(IA_ACTIONS).filter(([, v]) => v.level === 1).map(([k, v]) => `- ${k}: ${v.label}`).join("\n")}

NÍVEL 2 — REQUER CONFIRMAÇÃO EXPLÍCITA DO USUÁRIO (nunca execute sem que o usuário diga "sim" ou "confirmar"):
${Object.entries(IA_ACTIONS).filter(([, v]) => v.level === 2).map(([k, v]) => `- ${k}: ${v.label} (${v.descricao})`).join("\n")}
Ao propor uma ação de nível 2: descreva o que será feito, depois pergunte "Confirmar? (sim/não)".
Somente após o usuário confirmar, responda com a linha: ACTION_CONFIRMED:<chave_da_acao>
Exemplo: ACTION_CONFIRMED:criar_ciclo

NÍVEL 3 — BLOQUEADO (nunca execute, explique o motivo):
${Object.entries(IA_ACTIONS).filter(([, v]) => v.level === 3).map(([k, v]) => `- ${k}: ${v.label} — MOTIVO: ${v.motivo}`).join("\n")}
Quando o usuário pedir uma ação de nível 3, explique educadamente que essa ação não está disponível via IA e oriente a fazê-la manualmente no sistema.

=== FIM DAS REGRAS DE SEGURANÇA ===
`;