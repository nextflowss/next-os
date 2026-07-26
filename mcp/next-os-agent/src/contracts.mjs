export const ENTITIES = Object.freeze(["Cliente", "Contrato", "CicloMensal", "Tarefa", "PecaConteudo", "Financeiro", "EventoSistema"]);

export const SEVERITY_WEIGHT = Object.freeze({ critica: 4, alta: 3, media: 2, baixa: 1 });

/** @typedef {{ id: string, tipo: string, severidade: "critica"|"alta"|"media"|"baixa", titulo: string, explicacao: string, evidencias: { registros: Array<{ entidade: string, id: string }> }, acao_sugerida: string, modulo: string, data_analise: string }} SugestaoOperacional */
