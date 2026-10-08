import { base44 } from "@/api/base44Client";

const ORIGINS = new Set(["usuario", "central_ia", "automacao", "agente", "funcao_backend"]);
const TRABALHO_AUDIT_POLICY_VERSION = "trabalho-v2";

const SAFE_TRABALHO_FIELDS = [
  "id",
  "cliente_id",
  "nome_do_trabalho",
  "slug",
  "categoria",
  "destaque_home",
  "visivel_no_site",
  "ordem_exibicao",
  "arquivado",
  "arquivado_em",
];

const REDACTED_CONTENT_FIELDS = [
  "resumo",
  "desafio",
  "solucao",
  "servicos_prestados",
  "materiais_produzidos",
  "resultados",
  "capa",
  "galeria",
  "motivo_arquivamento",
];

const SNAPSHOT_POLICIES = {
  Catalogo: { version: "catalogo-v2", fields: ["id", "nome_produto", "slug", "linha", "tipo_contrato", "tem_trafego", "tem_relatorio", "tem_check_semanal", "inclui_consultoria", "inclui_story_sazonal", "destaque_site", "visivel_no_site", "ordem_exibicao_site", "status", "ultima_revisao", "arquivado", "arquivado_em"], redacted: ["preco", "preco_publico_resumo", "faixa_preco_publica", "entrega_padrao", "descricao_operacional", "inclui", "nao_inclui", "ajustes", "aprovacao", "garantia", "tarefas_padrao", "resumo_comercial", "beneficios_comerciais", "imagem_capa_site", "motivo_arquivamento"] },
  Cliente: { version: "cliente-v3", fields: ["id", "tipo_pessoa", "status", "origem", "duplicidade_sinalizada", "driveStructureVersion", "driveStructureStatus", "driveStructureSyncedAt"], redacted: ["nome", "razao_social", "nome_fantasia", "representante_legal_nome", "cpf", "cnpj", "cep", "rua", "numero", "complemento", "bairro", "cidade", "estado", "email", "telefone_whatsapp", "instagram", "site", "faturamento_mensal", "investe_em_marketing", "responsavel_interno", "origem_detalhada", "observacoes", "driveFolderId", "driveFolderUrl", "driveAtivosFixosFolderId", "driveFolderCreatedAt", "drivePropostasFolderId", "driveRoteirosFolderId", "driveLogotiposFolderId", "driveImagensFolderId", "driveVideosBrutosFolderId", "driveTakesFolderId", "driveArquivosFinaisFolderId"] },
  Contrato: { version: "contrato-v3", fields: ["id", "codigo_contrato", "cliente_id", "produto_catalogo_id", "responsavel_id", "status_contrato", "data_inicio", "data_fim", "renovacao", "regra_renovacao", "duracao_minima_meses", "tipo_valor", "forma_pagamento", "dia_vencimento", "numero_parcelas", "autorizacao_uso_portfolio", "regra_propriedade_intelectual"], redacted: ["nome_contrato", "valor_mensal", "condicoes_pagamento", "verba_anuncio", "sla_aprovacao", "link_pasta_cliente", "observacoes", "contrato_texto_personalizado", "escopo_personalizado", "texto_personalizado_uso_portfolio", "texto_personalizado_propriedade_intelectual"] },
  CicloMensal: { version: "ciclo-mensal-v4", fields: ["id", "cliente_id", "contrato_id", "produto_id", "mes_referencia", "prazo_do_mes", "status_do_ciclo", "status_source", "status_override_ativo", "status_override_em", "status_automatico_calculado", "status_recalculado_em", "status_recalculo_motivo", "status_recalculo_hash", "saude_do_ciclo", "percentual_do_ciclo", "total_tarefas", "tarefas_concluidas", "driveStructureVersion", "driveStructureStatus", "driveStructureSyncedAt", "arquivado", "arquivado_em", "cascade_batch_id", "cascade_sequence", "cascade_operation", "cascade_status", "cascade_stage", "cascade_error_code", "cascade_updated_at", "cascade_preview_at", "cascade_preview_tarefas", "cascade_preview_pecas", "cascade_preview_preservados"], redacted: ["nome_ciclo", "status_override_por", "pasta_drive", "driveFolderId", "driveYearFolderId", "driveRoteirosFolderId", "driveBrutosFolderId", "driveVideoFolderId", "driveFotosFolderId", "driveProjetosFolderId", "driveEntregaveisFolderId", "observacoes_pendencias", "descricao", "orcamento", "responsavel_id", "responsaveis_ids", "link_aprovacao", "cascade_preview_token"] },
  Tarefa: { version: "tarefa-v4", fields: ["id", "ciclo_mensal_id", "cliente_id", "peca_conteudo_id", "template_tarefa_id", "concluida", "ordem", "prazo", "prioridade", "status", "tipo", "data_inicio", "data_conclusao", "dependencias", "estimativa_horas", "arquivado", "arquivado_em", "cascade_batch_id", "cascade_origin", "cascade_cycle_id", "cascade_archived_at"], redacted: ["titulo", "link_arquivo", "produto", "responsavel", "checklist", "comentario_ia"] },
  PecaConteudo: { version: "peca-conteudo-v6", fields: ["id", "canal", "ciclo_mensal_id", "cliente_id", "ordem_da_peca", "prazo", "data_publicacao_prevista", "publicado", "status_da_peca", "status_source", "status_override_ativo", "status_override_em", "status_automatico_calculado", "status_recalculado_em", "status_recalculo_motivo", "status_recalculo_hash", "tipo_de_peca", "controle_entregavel", "quantidade_total", "quantidade_concluida", "data_publicacao_real", "roteiro_id", "status_roteiro", "arquivado", "arquivado_em", "cascade_batch_id", "cascade_origin", "cascade_cycle_id", "cascade_archived_at"], redacted: ["status_override_por", "roteiro_conversa_id", "roteiro_drive_file_id", "roteiro_drive_url", "roteiro_drive_saved_at", "nome_peca", "legenda_pronta", "link_brutos", "link_do_arquivo", "produto", "responsavel", "tema_titulo", "comentario_cliente", "prompt_ia", "roteiros_ia"] },
  SimulacaoDivisao: { version: "simulacao-divisao-v1", fields: ["id", "cliente_id", "contrato_id", "ciclo_mensal_id", "projeto_id", "produto_catalogo_id", "status", "reserva_percentual", "aliquota_imposto", "data_vencimento", "arquivado"], redacted: ["titulo", "valor_bruto", "linhas", "custo_ferramentas", "outras_despesas", "financeiro_ids"] },
  Financeiro: { version: "financeiro-v1", fields: ["id", "ciclo_mensal_id", "cliente_id", "contrato_id", "data_pagamento", "data_vencimento", "dias_para_vencer", "renovacao", "saude_financeira", "status_pagamento", "metodo_pagamento"], redacted: ["registro_financeiro", "observacoes", "plano", "total_previsto", "valor_mensal", "verba_anuncio", "link_boleto", "comprovante_url"] },
  ConversaIA: { version: "conversa-ia-v2", fields: ["id", "tipo", "status", "cliente_id", "ciclo_mensal_id", "peca_conteudo_id", "data_ultima_interacao", "possui_roteiros", "quantidade_roteiros", "possui_relatorio"], redacted: ["titulo", "ultima_mensagem", "drive_pdf_file_id", "drive_pdf_url", "drive_pdf_saved_at"] },
  MensagemIA: { version: "mensagem-ia-v1", fields: ["id", "conversa_id", "role", "tipo_conteudo", "ordem"], redacted: ["conteudo"] },
  RoteiroGeracao: { version: "roteiro-geracao-v2", fields: ["id", "conversa_id", "cliente_id", "ciclo_mensal_id", "peca_conteudo_id", "numero_geracao", "quantidade_roteiros", "mensagem_usuario_id", "mensagem_assistente_id", "gerado_em", "revisoes", "ultima_revisao_em", "drive_pdf_saved_at", "drive_cliente_pdf_saved_at", "drive_producao_pdf_saved_at", "aprovacao_cliente_status", "aprovacao_cliente_em", "ajuste_cliente_solicitado_em", "aprovacao_cliente_atualizado_em"], redacted: ["titulos", "drive_pdf_file_id", "drive_pdf_url", "drive_cliente_pdf_file_id", "drive_cliente_pdf_url", "drive_producao_pdf_file_id", "drive_producao_pdf_url", "aprovacao_cliente_comentario"] },
};

function createCorrelationId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `audit-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function sortForCanonicalJson(value) {
  if (Array.isArray(value)) return value.map(sortForCanonicalJson);
  if (!value || typeof value !== "object") return value;

  return Object.keys(value)
    .sort()
    .reduce((result, key) => {
      result[key] = sortForCanonicalJson(value[key]);
      return result;
    }, {});
}

function canonicalStringify(value) {
  return JSON.stringify(sortForCanonicalJson(value));
}

export function sanitizeTrabalhoSnapshot(record) {
  if (!record) return null;

  const snapshot = SAFE_TRABALHO_FIELDS.reduce((result, field) => {
    if (record[field] !== undefined) result[field] = record[field];
    return result;
  }, {});

  const redactedFields = REDACTED_CONTENT_FIELDS.filter((field) => {
    const value = record[field];
    return typeof value === "string" && value.trim().length > 0;
  });

  return {
    ...snapshot,
    campos_com_conteudo_redigido: redactedFields.sort(),
    politica_redacao: TRABALHO_AUDIT_POLICY_VERSION,
  };
}

export function sanitizeEntitySnapshot(entity, record) {
  if (entity === "Trabalho") return sanitizeTrabalhoSnapshot(record);
  if (!record) return null;

  const policy = SNAPSHOT_POLICIES[entity];
  if (!policy) throw new Error(`Política de auditoria ausente para ${entity}.`);

  const snapshot = policy.fields.reduce((result, field) => {
    if (record[field] !== undefined) result[field] = record[field];
    return result;
  }, {});

  return {
    ...snapshot,
    campos_com_conteudo_redigido: policy.redacted.filter((field) => record[field] !== undefined).sort(),
    politica_redacao: policy.version,
  };
}

export async function getAvailableUserIdentifier() {
  const user = await base44.auth.me();
  if (user?.id) return user.id;
  if (!user?.email) return "";

  const [localPart, domain] = user.email.split("@");
  if (!domain) return "usuario-autenticado";
  return `${localPart.slice(0, 1)}***@${domain}`;
}

export async function getAvailableUserEmail() {
  const user = await base44.auth.me();
  return String(user?.email || "").trim();
}

export function createAuditContext(context = {}) {
  return {
    origem: ORIGINS.has(context.origem) ? context.origem : "usuario",
    correlationId: context.correlationId || createCorrelationId(),
    causationId: context.causationId || "",
  };
}

export const auditoriaService = {
  async appendEntityEvent({ entity, action, before, after, command, context }) {
    const registroId = after?.id || before?.id;
    if (!registroId) throw new Error(`O evento de ${entity} exige registro_id.`);

    const usuarioId = await getAvailableUserIdentifier();
    return base44.entities.EventoSistema.create({
      entidade: entity,
      registro_id: registroId,
      acao: action,
      dados_anteriores: canonicalStringify(sanitizeEntitySnapshot(entity, before)),
      dados_posteriores: canonicalStringify(sanitizeEntitySnapshot(entity, after)),
      usuario_id: usuarioId,
      origem: context.origem,
      comando: command,
      correlation_id: context.correlationId,
      causation_id: context.causationId,
      status_processamento: "nao_aplicavel",
      processado_pelo_agente: false,
      erro_processamento: "",
      data_evento: new Date().toISOString(),
    });
  },

  async appendTrabalhoEvent({
    action,
    before,
    after,
    command,
    context,
  }) {
    return this.appendEntityEvent({ entity: "Trabalho", action, before, after, command, context });
  },
};
