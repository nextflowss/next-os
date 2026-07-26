const fixtureCollections = Object.freeze({
  Cliente: [
    { id: "cli_001", nome_fantasia: "Aurora Café", tipo_pessoa: "juridica", status: "ativo", origem: "indicacao", cidade: "São Paulo", estado: "SP", arquivado: false },
    { id: "cli_002", nome: "Marina Alves", tipo_pessoa: "fisica", status: "lead", origem: "site", cidade: "Campinas", estado: "SP", arquivado: false },
  ],
  Contrato: [
    { id: "con_001", codigo_contrato: "0042", cliente_id: "cli_001", produto_catalogo_id: "cat_001", status_contrato: "ativo", data_inicio: "2026-07-01", data_fim: "2027-06-30", renovacao: true, duracao_minima_meses: 12, arquivado: false },
    { id: "con_002", codigo_contrato: "0043", cliente_id: "cli_002", produto_catalogo_id: "cat_002", status_contrato: "proposta", data_inicio: "", data_fim: "", renovacao: false, duracao_minima_meses: 1, arquivado: false },
  ],
  CicloMensal: [
    { id: "cic_001", cliente_id: "cli_001", contrato_id: "con_001", produto_id: "cat_001", mes_referencia: "2026-07", prazo_do_mes: "2026-07-20", status_do_ciclo: "atrasado", saude_do_ciclo: "critico", percentual_do_ciclo: 55, total_tarefas: 8, tarefas_concluidas: 4, arquivado: false },
  ],
  Tarefa: [
    { id: "tar_001", titulo: "Revisão de roteiros", ciclo_mensal_id: "cic_001", cliente_id: "cli_001", concluida: false, ordem: 3, prazo: "2026-07-18", prioridade: "alta", status: "revisao", tipo: "roteiro", estimativa_horas: 2, arquivado: false },
    { id: "tar_002", titulo: "Publicação dos vídeos", ciclo_mensal_id: "cic_001", cliente_id: "cli_001", concluida: false, ordem: 8, prazo: "2026-07-19", prioridade: "urgente", status: "pendente", tipo: "publicacao", estimativa_horas: 1, arquivado: false },
  ],
  PecaConteudo: [
    { id: "pec_001", nome_peca: "Reel institucional", canal: "Instagram", ciclo_mensal_id: "cic_001", cliente_id: "cli_001", ordem_da_peca: 1, prazo: "2026-07-21", publicado: false, status_da_peca: "aguardando_aprovacao", tipo_de_peca: "reels", arquivado: false },
  ],
  Financeiro: [
    { id: "fin_001", ciclo_mensal_id: "cic_001", cliente_id: "cli_001", contrato_id: "con_001", data_vencimento: "2026-07-15", dias_para_vencer: -11, renovacao: true, saude_financeira: "atrasado", status_pagamento: "atrasado", total_previsto: 2400, arquivado: false },
    { id: "fin_002", cliente_id: "cli_001", contrato_id: "con_001", data_vencimento: "2026-08-01", dias_para_vencer: 6, renovacao: true, saude_financeira: "em_dia", status_pagamento: "pendente", total_previsto: 2400, arquivado: false },
  ],
  EventoSistema: [
    { id: "evt_001", entidade: "CicloMensal", registro_id: "cic_001", acao: "update", origem: "usuario", comando: "atualizarCiclo", status_processamento: "nao_aplicavel", data_evento: "2026-07-25T14:00:00.000Z" },
  ],
});

export const fixtureData = fixtureCollections;
