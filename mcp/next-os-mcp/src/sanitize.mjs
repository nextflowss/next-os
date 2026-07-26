const safeFields = Object.freeze({
  Cliente: ["id", "nome", "nome_fantasia", "razao_social", "tipo_pessoa", "status", "origem", "cidade", "estado"],
  Contrato: ["id", "codigo_contrato", "cliente_id", "produto_catalogo_id", "status_contrato", "data_inicio", "data_fim", "renovacao", "duracao_minima_meses"],
  CicloMensal: ["id", "cliente_id", "contrato_id", "produto_id", "mes_referencia", "prazo_do_mes", "status_do_ciclo", "saude_do_ciclo", "percentual_do_ciclo", "total_tarefas", "tarefas_concluidas"],
  Tarefa: ["id", "titulo", "ciclo_mensal_id", "cliente_id", "concluida", "ordem", "prazo", "prioridade", "status", "tipo", "data_conclusao", "estimativa_horas"],
  PecaConteudo: ["id", "nome_peca", "canal", "ciclo_mensal_id", "cliente_id", "ordem_da_peca", "prazo", "publicado", "status_da_peca", "tipo_de_peca", "data_publicacao_real", "roteiro_id"],
  Financeiro: ["id", "ciclo_mensal_id", "cliente_id", "contrato_id", "data_pagamento", "data_vencimento", "dias_para_vencer", "renovacao", "saude_financeira", "status_pagamento", "total_previsto", "metodo_pagamento"],
  EventoSistema: ["id", "entidade", "registro_id", "acao", "origem", "comando", "status_processamento", "processado_pelo_agente", "data_evento"],
});

/** @param {string} entity @param {Record<string, unknown>} record */
export function sanitizeRecord(entity, record) {
  const fields = safeFields[entity];
  if (!fields) return {};
  return fields.reduce((result, field) => {
    if (record[field] !== undefined) result[field] = record[field];
    return result;
  }, /** @type {Record<string, unknown>} */ ({}));
}

/** @param {string} entity @param {Array<Record<string, unknown>>} records */
export function sanitizeList(entity, records) {
  return records.map((record) => sanitizeRecord(entity, record));
}
