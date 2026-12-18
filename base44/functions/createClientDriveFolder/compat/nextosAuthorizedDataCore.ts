// Shared business logic: the host supplies its authenticated storage adapter.
import { validateFinancialSplit } from "../lib/financial-split.ts";
import { createAuthorizedReadLimiter, authorizedReadFailure } from "../lib/authorized-read-control.ts";
import { ensureCycleDeliverablesOnServer, isRecordingHandoffTask, isCycleEditingHandoffTask } from "../lib/recording-deliverables.ts";
import {
  canAccessModule,
  canPerform,
  normalizeRole,
  planHasCapability,
  resolveAccessProfile,
} from "../lib/nextos-access.ts";
import {
  RESPONSIBLE_CONFIG,
  responsibilityCategoryForTask,
} from "../lib/responsible-users.ts";

const OPERATIONS = new Set([
  "list_resources", "list_related_records", "list_financial_settlements", "get_proposal_company_identity", "get_company_branding",
  "get_mcp_access_context", "get_record", "command", "settle_financial", "reverse_financial", "create_recurring_tasks",
  "list_time_entries", "save_time_entry", "archive_time_entry", "reconcile_contract_financial", "commit_financial_split",
]);
const RESOURCE_NAMES = [
  "Cliente", "Contrato", "Catalogo", "Trabalho", "MidiaPortfolio", "Patrimonio", "Projeto", "CicloMensal", "Tarefa", "Agenda",
  "PecaConteudo", "Financeiro", "SimulacaoDivisao", "ConversaIA", "MensagemIA", "RoteiroGeracao",
] as const;
type ResourceName = typeof RESOURCE_NAMES[number];
const RESOURCES = new Set<string>(RESOURCE_NAMES);
const COMPANY_CONFIG_KEY = "next_legal_contracting_party";
const RELATED_FILTERS: Partial<Record<ResourceName, readonly string[]>> = {
  Contrato: ["cliente_id"],
  Projeto: ["cliente_id", "contrato_id"],
  CicloMensal: ["contrato_id"],
  Tarefa: ["ciclo_mensal_id", "projeto_id"],
  Agenda: ["tarefa_id", "peca_conteudo_id", "ciclo_mensal_id", "projeto_id", "cliente_id"],
  PecaConteudo: ["ciclo_mensal_id", "projeto_id"],
  MidiaPortfolio: ["trabalho_id", "cliente_id"],
  Financeiro: ["contrato_id", "ciclo_mensal_id", "projeto_id", "financeiro_origem_id"],
  SimulacaoDivisao: ["ciclo_mensal_id", "projeto_id", "cliente_id"],
  ConversaIA: ["cliente_id", "ciclo_mensal_id", "peca_conteudo_id"],
  MensagemIA: ["conversa_id"],
  RoteiroGeracao: ["conversa_id", "ciclo_mensal_id", "cliente_id", "peca_conteudo_id"],
};

// Chats avulsos continuam privados. Conversas de roteiro vinculadas a cliente
// pertencem ao histórico operacional da empresa e podem ser lidas pela equipe
// com acesso ao módulo. A autoria continua preservada para auditoria.
const OWNED_READ_RESOURCES = new Set<ResourceName>(["ConversaIA", "MensagemIA"]);
const OWNED_MUTATION_RESOURCES = new Set<ResourceName>(["ConversaIA", "MensagemIA", "RoteiroGeracao"]);

const WRITE_FIELDS: Record<string, string[]> = {
  Cliente: ["tipo_pessoa", "nome", "razao_social", "nome_fantasia", "representante_legal_nome", "cpf", "cnpj", "cep", "rua", "numero", "complemento", "bairro", "cidade", "estado", "email", "telefone_whatsapp", "instagram", "site", "faturamento_mensal", "investe_em_marketing", "status", "origem", "origem_detalhada", "observacoes", "duplicidade_sinalizada"],
  Contrato: ["codigo_contrato", "nome_contrato", "cliente_id", "proposta_conversa_id", "produto_catalogo_id", "status_contrato", "data_inicio", "data_fim", "valor_mensal", "custo_interno", "tipo_valor", "forma_pagamento", "condicoes_pagamento", "dia_vencimento", "numero_parcelas", "verba_anuncio", "renovacao", "regra_renovacao", "duracao_minima_meses", "sla_aprovacao", "link_pasta_cliente", "observacoes", "contrato_texto_personalizado", "escopo_personalizado", "autorizacao_uso_portfolio", "texto_personalizado_uso_portfolio", "regra_propriedade_intelectual", "texto_personalizado_propriedade_intelectual", "data_solicitacao_rescisao", "data_encerramento", "motivo_rescisao", "valor_base_rescisao", "valor_multa_rescisao", "rescisao_multa_percentual", "rescisao_aplicada"],
  Catalogo: ["nome_produto", "slug", "linha", "tipo_item", "especificacao", "unidade_venda", "categoria_produto", "tipo_contrato", "preco", "custo_interno", "preco_tipo", "ideal_para", "servicos_incluidos", "recursos_projeto", "entregaveis", "preco_publico_resumo", "faixa_preco_publica", "entrega_padrao", "descricao_operacional", "inclui", "nao_inclui", "ajustes", "aprovacao", "garantia", "tem_trafego", "tem_relatorio", "tem_check_semanal", "inclui_consultoria", "inclui_story_sazonal", "minimo_meses", "prazo_padrao_dias", "qtd_videos", "qtd_artes_ia", "qtd_cards", "qtd_stories", "qtd_pecas_extras", "duracao_max_segundos", "regra_financeira", "tarefas_padrao", "relatorio_tipo", "resumo_comercial", "beneficios_comerciais", "destaque_site", "visivel_no_site", "ordem_exibicao_site", "imagem_capa_site", "status", "ultima_revisao"],
  Trabalho: ["cliente_id", "nome_do_trabalho", "slug", "categoria", "resumo", "desafio", "solucao", "servicos_prestados", "materiais_produzidos", "resultados", "capa", "galeria", "destaque_home", "visivel_no_site", "ordem_exibicao"],
  MidiaPortfolio: ["trabalho_id", "cliente_id", "origem", "tipo_vinculo", "metricas_origem", "autor_original", "instagram_media_id", "instagram_product_type", "tipo_midia", "formato", "media_url", "thumbnail_url", "permalink", "legenda", "data_publicacao", "username", "views", "reach", "likes", "comments", "saved", "shares", "total_interactions", "metricas_json", "score_portfolio", "visivel_no_site", "destaque", "ordem_exibicao", "sincronizado_em"],
  Patrimonio: ["nome", "categoria", "numero_patrimonio", "numero_serie", "descricao", "data_aquisicao", "valor_aquisicao", "depreciacao_acumulada", "valor_residual", "localizacao", "responsavel", "status", "data_baixa", "motivo_baixa", "observacoes"],
  Projeto: ["nome_projeto", "cliente_id", "produto_catalogo_id", "contrato_id", "tipo_projeto", "status", "data_inicio", "prazo", "data_gravacao", "responsavel_id", "briefing", "observacoes", "valor_venda", "custo_interno"],
  CicloMensal: ["nome_ciclo", "cliente_id", "contrato_id", "produto_id", "mes_referencia", "periodo_inicio", "periodo_fim", "prazo_do_mes", "status_do_ciclo", "status_source", "status_override_ativo", "status_override_por", "status_override_em", "saude_do_ciclo", "percentual_do_ciclo", "total_tarefas", "tarefas_concluidas", "observacoes_pendencias", "descricao", "briefing_mensal", "pautas_mes", "briefing_atualizado_em", "orcamento", "responsavel_id", "responsaveis_ids", "link_aprovacao"],
  Tarefa: ["status_manual_ativo", "titulo", "ciclo_mensal_id", "projeto_id", "cliente_id", "peca_conteudo_id", "template_tarefa_id", "concluida", "link_arquivo", "ordem", "prazo", "prioridade", "produto", "responsavel", "responsavel_id", "responsaveis_ids", "status", "tipo", "checklist", "data_conclusao", "data_inicio", "dependencias", "comentario_ia", "estimativa_horas", "descricao", "orcamento"],
  ApontamentoHora: ["tarefa_id", "projeto_id", "ciclo_mensal_id", "cliente_id", "usuario_acesso_id", "usuario_id", "usuario_nome_snapshot", "data_referencia", "competencia", "inicio_em", "fim_em", "duracao_minutos", "observacao", "chave_idempotencia", "origem"],
  Agenda: ["titulo", "tipo", "cliente_id", "ciclo_mensal_id", "projeto_id", "tarefa_id", "peca_conteudo_id", "responsavel_id", "data", "hora_inicio", "hora_fim", "local", "observacoes", "status"],
  PecaConteudo: ["nome_peca", "canal", "ciclo_mensal_id", "projeto_id", "cliente_id", "legenda_pronta", "link_brutos", "link_do_arquivo", "controle_entregavel", "quantidade_total", "quantidade_concluida", "ordem_da_peca", "semana_entrega", "prazo_gravacao", "prazo_edicao", "prazo", "data_publicacao_prevista", "produto", "publicado", "responsavel", "responsavel_id", "status_da_peca", "status_source", "status_override_ativo", "status_override_por", "status_override_em", "tema_titulo", "tipo_de_peca", "duracao_max_segundos", "data_publicacao_real", "roteiro_id", "roteiro_conversa_id", "roteiros_ia", "status_roteiro", "roteiro_drive_file_id", "roteiro_drive_url", "roteiro_drive_saved_at", "comentario_cliente", "prompt_ia"],
  Financeiro: ["registro_financeiro", "tipo_movimento", "natureza", "origem_lancamento", "projeto_id", "ciclo_mensal_id", "cliente_id", "responsavel_id", "responsavel_nome_snapshot", "contrato_id", "categoria", "favorecido", "descricao", "data_pagamento", "data_vencimento", "dias_para_vencer", "observacoes", "plano", "renovacao", "tipo_agendamento", "recorrencia_grupo_id", "recorrencia_indice", "recorrencia_total", "recorrencia_periodicidade", "dre_classificacao", "saude_financeira", "status_pagamento", "total_baixado", "saldo_aberto", "ultima_baixa_em", "financeiro_origem_id", "baixa_id", "baixa_tipo", "baixa_estorno_de_id", "total_previsto", "valor_mensal", "verba_anuncio", "link_boleto", "metodo_pagamento", "comprovante_url", "chave_idempotencia", "cancelamento_origem", "cancelamento_operacao_id", "cancelamento_reversivel", "status_antes_cancelamento", "cancelado_em", "restaurado_em"],
  SimulacaoDivisao: ["titulo", "produto_catalogo_id", "cliente_id", "contrato_id", "ciclo_mensal_id", "projeto_id", "valor_bruto", "reserva_percentual", "aliquota_imposto", "custo_ferramentas", "outras_despesas", "data_vencimento", "linhas"],
  ConversaIA: ["titulo", "tipo", "status", "cliente_id", "ciclo_mensal_id", "peca_conteudo_id", "ultima_mensagem", "data_ultima_interacao", "possui_roteiros", "quantidade_roteiros", "possui_relatorio", "codigo_proposta", "drive_pdf_file_id", "drive_pdf_url", "drive_pdf_saved_at"],
  MensagemIA: ["conversa_id", "role", "conteudo", "tipo_conteudo", "ordem"],
  RoteiroGeracao: ["conversa_id", "cliente_id", "ciclo_mensal_id", "peca_conteudo_id", "numero_geracao", "quantidade_roteiros", "titulos", "mensagem_usuario_id", "mensagem_assistente_id", "gerado_em", "revisoes", "ultima_revisao_em", "drive_pdf_file_id", "drive_pdf_url", "drive_pdf_saved_at", "drive_cliente_pdf_file_id", "drive_cliente_pdf_url", "drive_cliente_pdf_saved_at", "drive_producao_pdf_file_id", "drive_producao_pdf_url", "drive_producao_pdf_saved_at"],
};

const OPERATIONAL_CLIENT_FIELDS = ["id", "nome", "telefone_whatsapp", "status", "responsavel_interno", "responsavel_interno_id", "responsavel_interno_nome_snapshot", "driveFolderId", "driveFolderUrl", "driveAtivosFixosFolderId", "driveStructureVersion", "driveStructureStatus", "driveStructureSyncedAt", "created_date", "updated_date"]; 
const COMMERCIAL_CLIENT_FIELDS = ["id", ...WRITE_FIELDS.Cliente, "responsavel_interno_nome_snapshot", "driveFolderId", "driveFolderUrl", "driveAtivosFixosFolderId", "driveStructureVersion", "driveStructureStatus", "driveStructureSyncedAt", "arquivado", "arquivado_em", "arquivado_por", "motivo_arquivamento", "created_date", "updated_date", "created_by"];
const OPERATIONAL_CATALOG_FIELDS = ["id", "nome_produto", "linha", "categoria_produto", "tipo_contrato", "entrega_padrao", "ideal_para", "servicos_incluidos", "entregaveis", "descricao_operacional", "prazo_padrao_dias", "status", "arquivado"];
const OPERATIONAL_CONTRACT_FIELDS = ["id", "nome_contrato", "cliente_id", "produto_catalogo_id", "responsavel_id", "responsavel_nome_snapshot", "status_contrato"];
const COMMERCIAL_CONTRACT_FIELDS = [...baseFields("Contrato").filter((field) => field !== "custo_interno"), "codigo_proposta_origem"];
const FINANCE_CONTRACT_FIELDS = ["id", "codigo_contrato", "nome_contrato", "cliente_id", "produto_catalogo_id", "status_contrato", "data_inicio", "data_fim", "valor_mensal", "tipo_valor", "forma_pagamento", "condicoes_pagamento", "dia_vencimento", "numero_parcelas", "verba_anuncio", "renovacao", "regra_renovacao", "duracao_minima_meses", "data_encerramento", "valor_base_rescisao", "valor_multa_rescisao", "rescisao_multa_percentual", "rescisao_aplicada", "created_date", "updated_date"]; 
const FINANCE_PROJECT_FIELDS = ["id", "nome_projeto", "cliente_id", "produto_catalogo_id", "contrato_id", "tipo_projeto", "status", "data_inicio", "prazo", "valor_venda", "custo_interno", "created_date", "updated_date"]; 
const SITE_CATALOG_FIELDS = new Set(["destaque_site", "visivel_no_site", "ordem_exibicao_site", "imagem_capa_site"]);

export type AuthorizedDataDependencies = {
  createClient: (request: Request) => any;
  now?: () => Date;
  log?: (event: Record<string, unknown>) => void;
  // Only an adapter with atomic SQL persistence and durable receipts may opt in.
  nativeFinancialReversal?: boolean;
};


class SafeDataError extends Error {
  public status: number;
  public code: string;
  constructor(status: number, message: string, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Verify the actual results, even if the storage layer was queried with a filter.
// Local runtime exclusion. Multi-instance transactions require a database lock.
const criticalWriteScopes = new Set<string>();
function criticalWriteScope(operation: string, body: any, empresaId: string) {
  return ["settle_financial", "reverse_financial", "reconcile_contract_financial", "commit_financial_split"].includes(operation)
    || (operation === "command" && ["Financeiro", "SimulacaoDivisao", "Contrato", "Projeto", "CicloMensal"].includes(String(body?.resource))) ? empresaId : "";
}

function checkedScopeRows(rows: any, query: Record<string, unknown>, limit?: number): any[] {
  if (!Array.isArray(rows)) throw new SafeDataError(503, "Consulta não confirmada.", "DATA_READ_UNAVAILABLE");
  if (limit && rows.length >= limit) throw new SafeDataError(409, "Conjunto incompleto. Restrinja a consulta antes de continuar.", "DATA_SCOPE_INCOMPLETE");
  if (rows.some(row => !row?.id || Object.entries(query).some(([key, value]) => String(row[key] ?? "") !== String(value ?? "")))) {
    throw new SafeDataError(503, "Escopo da consulta não confirmado.", "DATA_SCOPE_MISMATCH");
  }
  return rows;
}

function errorResponse(error: SafeDataError) {
  return Response.json({ error: error.message, code: error.code }, { status: error.status });
}

const GOOGLE_SYNC_OPTIONAL_CODES = new Set([
  "GOOGLE_NOT_CONNECTED",
  "GOOGLE_SERVICE_DISABLED",
  "GOOGLE_APP_NOT_CONFIGURED",
  "GOOGLE_ENCRYPTION_NOT_CONFIGURED",
  "GOOGLE_CREDENTIAL_MISSING",
]);

function googleSyncErrorCode(error: any) {
  return String(error?.response?.data?.code || error?.data?.code || error?.code || "GOOGLE_SYNC_FAILED").trim().slice(0, 120);
}

function googleSyncErrorMessage(error: any) {
  return String(error?.response?.data?.error || error?.data?.error || error?.message || "Falha ao sincronizar com o Google.").trim().slice(0, 500);
}

async function syncGoogleAfterAuthorizedWrite(base44: any, resource: ResourceName, record: any, log?: (event: Record<string, unknown>) => void) {
  const id = String(record?.id || "").trim();
  if (!id || resource !== "Agenda") return null;
  const functionName = "syncGoogleAgenda";
  const payload = { agendaId: id };
  try {
    await base44.functions.invoke(functionName, payload);
    return { attempted: true, synced: true, functionName };
  } catch (error) {
    const code = googleSyncErrorCode(error);
    const message = googleSyncErrorMessage(error);
    if (!GOOGLE_SYNC_OPTIONAL_CODES.has(code)) {
      log?.({ function: "nextosAuthorizedData", status: 200, code: "GOOGLE_POST_WRITE_SYNC_FAILED", resource, recordId: id, googleCode: code });
    }
    return { attempted: true, synced: false, functionName, code, message, optional: GOOGLE_SYNC_OPTIONAL_CODES.has(code) };
  }
}

function pick(record: any, fields: string[]) {
  return Object.fromEntries(fields.filter((field) => record?.[field] !== undefined).map((field) => [field, record[field]]));
}

function baseFields(resource: string) {
  const snapshotField = RESPONSIBLE_CONFIG[resource]?.snapshotField;
  const financeAuditFields = resource === "Financeiro" ? ["lancado_por_id", "lancado_por_nome"] : [];
  const splitFields = resource === "SimulacaoDivisao" ? ["status", "financeiro_ids", "criado_por", "atualizado_em"] : [];
  const taskManualFields = resource === "Tarefa" ? ["status_manual_em", "status_manual_por"] : [];
  return ["id", ...(WRITE_FIELDS[resource] || []), ...(snapshotField ? [snapshotField] : []), ...financeAuditFields, ...splitFields, ...taskManualFields, "arquivado", "arquivado_em", "arquivado_por", "motivo_arquivamento", "created_date", "updated_date", "created_by"];
}

function effectiveFinancialRecord(record: any) {
  if (!record || !["conta_receber", "conta_pagar"].includes(String(record?.natureza || ""))) return record;
  const status = String(record?.status_pagamento || "");
  if (["pago", "cancelado"].includes(status)) return record;
  const due = String(record?.data_vencimento || "").slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || due >= today) return record;
  const dueDate = new Date(`${due}T12:00:00Z`);
  const todayDate = new Date(`${today}T12:00:00Z`);
  const days = Math.ceil((dueDate.getTime() - todayDate.getTime()) / 86400000);
  return {
    ...record,
    status_pagamento: status === "parcial" ? "parcial" : "atrasado",
    saude_financeira: days < -15 ? "inadimplente" : "atrasado",
    dias_para_vencer: days,
  };
}

function projectRecord(resource: string, record: any, profile: any) {
  if (resource === "Financeiro") record = effectiveFinancialRecord(record);
  const role = normalizeRole(profile?.papel);
  if (resource === "Catalogo" && profile?.empresa_is_plataforma !== true) {
    const fields = baseFields(resource).filter((field) => !SITE_CATALOG_FIELDS.has(field));
    if (role === "admin") return pick(record, fields);
    const commercial = canAccessModule(profile, "propostas_ia");
    return pick(record, commercial ? fields.filter((field) => field !== "custo_interno") : OPERATIONAL_CATALOG_FIELDS);
  }
  if (role === "admin") return { ...record };
  if (resource === "Cliente") {
    const commercial = canAccessModule(profile, "clientes") || canAccessModule(profile, "propostas_ia");
    return pick(record, commercial ? COMMERCIAL_CLIENT_FIELDS : OPERATIONAL_CLIENT_FIELDS);
  }
  if (resource === "Catalogo") {
    const commercial = canAccessModule(profile, "propostas_ia");
    return pick(record, commercial ? baseFields(resource).filter((field) => field !== "custo_interno") : OPERATIONAL_CATALOG_FIELDS);
  }
  if (resource === "Contrato") {
    if (role === "comercial") return pick(record, COMMERCIAL_CONTRACT_FIELDS);
    if (role === "financeiro") return pick(record, FINANCE_CONTRACT_FIELDS);
    return pick(record, OPERATIONAL_CONTRACT_FIELDS);
  }
  if (resource === "Projeto") {
    if (role === "financeiro") return pick(record, FINANCE_PROJECT_FIELDS);
    return pick(record, baseFields(resource).filter((field) => !["valor_venda", "custo_interno"].includes(field)));
  }
  if (resource === "CicloMensal") {
    return pick(record, ["id", "nome_ciclo", "cliente_id", "contrato_id", "produto_id", "mes_referencia", "periodo_inicio", "periodo_fim", "prazo_do_mes", "status_do_ciclo", "status_source", "status_override_ativo", "status_override_em", "status_automatico_calculado", "status_recalculado_em", "status_recalculo_motivo", "saude_do_ciclo", "percentual_do_ciclo", "total_tarefas", "tarefas_concluidas", "historico_tarefas_total", "historico_tarefas_concluidas", "historico_pecas_total", "historico_pecas_concluidas", "historico_financeiro_total", "historico_financeiro_itens", "observacoes_pendencias", "descricao", "briefing_mensal", "pautas_mes", "briefing_atualizado_em", "responsavel_id", "responsaveis_ids", "responsavel_nome_snapshot", "link_aprovacao", "pasta_drive", "driveFolderId", "driveYearFolderId", "driveRoteirosFolderId", "driveBrutosFolderId", "driveVideoFolderId", "driveFotosFolderId", "driveProjetosFolderId", "driveEntregaveisFolderId", "driveEntregaveisFlyerFolderId", "driveEntregaveisVideoFolderId", "driveStructureStatus", "driveStructureSyncedAt", "arquivado", "arquivado_em", "created_date", "updated_date"]);
  }
  if (resource === "Tarefa") return pick(record, baseFields(resource).filter((field) => field !== "orcamento"));
  // O feedback do Portal é leitura operacional para Roteiros IA; não deve entrar na
  // allowlist de escrita, pois somente o Portal altera o status de aprovação.
  if (resource === "RoteiroGeracao") return pick(record, [
    ...baseFields(resource), "aprovacao_cliente_status", "aprovacao_cliente_comentario",
    "ajuste_cliente_solicitado_em", "aprovacao_cliente_atualizado_em", "aprovacao_cliente_em",
  ]);
  if (resource === "PecaConteudo") return pick(record, baseFields(resource));
  if (resource === "Trabalho") return pick(record, baseFields(resource));
  return pick(record, baseFields(resource));
}

function requireResource(resource: unknown): ResourceName {
  const normalized = String(resource || "");
  if (!RESOURCES.has(normalized)) throw new SafeDataError(400, "Recurso não permitido.", "RESOURCE_NOT_ALLOWED");
  return normalized as ResourceName;
}

function requireRead(profile: any, resource: string) {
  if (!canPerform(profile, "read", resource)) throw new SafeDataError(403, "Acesso negado.", "FORBIDDEN");
}

function normalizePayload(resource: ResourceName, payload: unknown, profile: any, action: string) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new SafeDataError(400, "Dados inválidos.", "INVALID_PAYLOAD");
  }
  const allowed = new Set(WRITE_FIELDS[resource] || []);
  const payloadRecord = payload as Record<string, unknown>;
  const forbidden = Object.keys(payloadRecord).find((field) => !allowed.has(field));
  if (forbidden) throw new SafeDataError(400, `Campo não permitido: ${forbidden}.`, "FIELD_NOT_ALLOWED");
  const entries = Object.entries(payloadRecord).filter(([, value]) => value !== undefined);
  if (resource === "Tarefa" && Object.prototype.hasOwnProperty.call(payloadRecord, "status_manual_ativo")) {
    if (action !== "update" || payloadRecord.status_manual_ativo !== true
      || !["pendente", "em_andamento", "concluida", "cancelada"].includes(String(payloadRecord.status))
      || entries.some(([field]) => !["status", "status_manual_ativo"].includes(field))) {
      throw new SafeDataError(400, "Alteração manual exige uma tarefa existente e apenas o novo status.", "INVALID_MANUAL_TASK_STATUS");
    }
  }
  if (resource === "Catalogo" && profile?.empresa_is_plataforma !== true) {
    const siteField = Object.keys(payloadRecord).find((field) => SITE_CATALOG_FIELDS.has(field));
    if (siteField) throw new SafeDataError(403, "Controles de publicação no site não estão disponíveis neste plano.", "SITE_MODULE_REQUIRED");
  }
  if (normalizeRole(profile?.papel) !== "admin") {
    const role = normalizeRole(profile?.papel);
    const sensitive = resource === "CicloMensal"
      ? new Set(action === "create"
        ? ["cliente_id", "produto_id", "orcamento"]
        : ["contrato_id", "cliente_id", "produto_id", "orcamento", "mes_referencia", "periodo_inicio", "periodo_fim"])
      : resource === "Financeiro" && action === "update" ? new Set(["data_vencimento"])
        : resource === "Tarefa" ? new Set(["orcamento"])
          : resource === "Contrato" && role === "comercial" ? new Set(["custo_interno"])
            : new Set<string>();
    const denied = Object.keys(payloadRecord).find((field) => sensitive.has(field));
    if (denied) throw new SafeDataError(403, "Campo financeiro ou contratual não permitido para este perfil.", "SENSITIVE_FIELD_FORBIDDEN");
  }
  return Object.fromEntries(entries);
}

function hasText(value: unknown) {
  return Boolean(String(value || "").trim());
}

function tenantId(profile: any) {
  const id = String(profile?.empresa_id || "").trim();
  if (!id) throw new SafeDataError(403, "Empresa não vinculada ao acesso.", "TENANT_REQUIRED");
  return id;
}

function hasCashAccess(profile: any) {
  return canAccessModule(profile, "financeiro_caixa");
}

function isCashLedgerRecord(record: any) {
  return ["entrada_avulsa", "saida_avulsa"].includes(String(record?.natureza || ""));
}

function visibleFinancialRows(profile: any, rows: any[]) {
  return hasCashAccess(profile) ? rows : rows.filter((record: any) => !isCashLedgerRecord(record));
}

async function requireGeneratedCashMovement(entities: any, profile: any, data: Record<string, any>) {
  if (!isCashLedgerRecord(data)) return;

  const label = String(data.registro_financeiro || "");
  const match = label.match(/^(RECEBIMENTO|PAGAMENTO|ESTORNO)\s*\|\s*([^|]+)\s*\|/);
  const hasSettlementMetadata = Boolean(
    data.financeiro_origem_id || data.baixa_id || data.baixa_tipo || data.baixa_estorno_de_id,
  );

  if (!match && !hasSettlementMetadata) {
    if (hasCashAccess(profile)) return;
    throw new SafeDataError(403, "Lançamentos manuais de Caixa não estão disponíveis neste plano.", "CASH_MODULE_REQUIRED");
  }
  if (!match) {
    throw new SafeDataError(403, "Movimento automático de Caixa sem identificação válida.", "INVALID_AUTOMATIC_CASH_MOVEMENT");
  }

  const sourceId = String(match[2] || "").trim();
  if (!sourceId || String(data.financeiro_origem_id || "") !== sourceId) {
    throw new SafeDataError(403, "Movimento automático sem vínculo válido com a conta de origem.", "INVALID_AUTOMATIC_CASH_MOVEMENT");
  }

  if (hasText(data.chave_idempotencia)) {
    const duplicates = await entities.Financeiro.filter(
      { chave_idempotencia: String(data.chave_idempotencia), empresa_id: String(profile?.empresa_id || "") },
      "-created_date",
      10,
    ).catch(() => []);
    if ((Array.isArray(duplicates) ? duplicates : []).some((item: any) => item.arquivado !== true)) return;
  }

  const source = await entities.Financeiro.get(sourceId).catch(() => null);
  requireTenantRecord(profile, source);
  if (!["conta_receber", "conta_pagar"].includes(String(source?.natureza || ""))) {
    throw new SafeDataError(403, "Movimento de Caixa sem conta de origem válida.", "CASH_SOURCE_REQUIRED");
  }

  const sourceMovement = String(source?.tipo_movimento || "entrada") === "saida" ? "saida" : "entrada";
  const isReversal = match[1] === "ESTORNO";
  const expectedMovement = isReversal ? (sourceMovement === "saida" ? "entrada" : "saida") : sourceMovement;
  const expectedNature = expectedMovement === "entrada" ? "entrada_avulsa" : "saida_avulsa";
  const settlementType = String(data.baixa_tipo || "");

  if (
    String(data.tipo_movimento || "") !== expectedMovement
    || String(data.natureza || "") !== expectedNature
    || String(data.status_pagamento || "") !== "pago"
    || (isReversal ? settlementType !== "estorno" : !["parcial", "total"].includes(settlementType))
  ) {
    throw new SafeDataError(403, "Movimento automático de Caixa inconsistente.", "INVALID_AUTOMATIC_CASH_MOVEMENT");
  }

  const movements = await entities.Financeiro.filter(
    { financeiro_origem_id: sourceId, empresa_id: String(profile?.empresa_id || "") },
    "created_date",
    500,
  ).catch(() => []);
  const rows = Array.isArray(movements) ? movements.filter((item: any) => item.arquivado !== true) : [];
  const reversedIds = new Set(
    rows
      .filter((item: any) => String(item.baixa_tipo || "") === "estorno" && item.baixa_estorno_de_id)
      .map((item: any) => String(item.baixa_estorno_de_id)),
  );
  const activeSettlements = rows.filter((item: any) => (
    ["parcial", "total"].includes(String(item.baixa_tipo || ""))
    && !reversedIds.has(String(item.id || ""))
  ));

  const sourceTotal = Math.max(0, Number(source.total_previsto || 0));
  const settledByHistory = activeSettlements.reduce(
    (sum: number, item: any) => sum + Math.max(0, Number(item.total_previsto || 0)),
    0,
  );
  const storedSettled = Math.max(
    0,
    Number(source.total_baixado || (String(source.status_pagamento || "") === "pago" ? sourceTotal : 0)),
  );
  const settled = activeSettlements.length ? settledByHistory : storedSettled;
  const openBalance = Math.max(0, sourceTotal - settled);
  const amount = Number(data.total_previsto || 0);

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new SafeDataError(403, "Valor de baixa inválido.", "INVALID_AUTOMATIC_CASH_MOVEMENT");
  }

  if (isReversal) {
    const reversalTargetId = String(data.baixa_estorno_de_id || "");
    const target = rows.find((item: any) => String(item.id || "") === reversalTargetId);
    if (
      !target
      || !["parcial", "total"].includes(String(target.baixa_tipo || ""))
      || reversedIds.has(reversalTargetId)
      || Math.abs(amount - Number(target.total_previsto || 0)) > 0.009
    ) {
      throw new SafeDataError(403, "O estorno não corresponde a uma baixa ativa da conta.", "INVALID_AUTOMATIC_CASH_MOVEMENT");
    }
    return;
  }

  const isLegacyBackfill = String(source.status_pagamento || "") === "pago"
    && activeSettlements.length === 0
    && settlementType === "total"
    && Math.abs(amount - sourceTotal) <= 0.009;

  if (!isLegacyBackfill && amount - openBalance > 0.009) {
    throw new SafeDataError(403, "O valor da baixa ultrapassa o saldo em aberto.", "INVALID_AUTOMATIC_CASH_MOVEMENT");
  }
}

function roundFinancialAmount(value: unknown) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

function financialSettlementStateServer(original: any, settledValue: number, referenceDate: string) {
  const total = Math.max(0, roundFinancialAmount(original?.total_previsto));
  const settled = Math.min(total, Math.max(0, roundFinancialAmount(settledValue)));
  const balance = Math.max(0, roundFinancialAmount(total - settled));
  const due = String(original?.data_vencimento || "").slice(0, 10);
  let days: number | null = null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(due) && /^\d{4}-\d{2}-\d{2}$/.test(referenceDate)) {
    const dueDate = new Date(`${due}T12:00:00Z`);
    const refDate = new Date(`${referenceDate}T12:00:00Z`);
    if (!Number.isNaN(dueDate.getTime()) && !Number.isNaN(refDate.getTime())) {
      days = Math.ceil((dueDate.getTime() - refDate.getTime()) / 86400000);
    }
  }
  const status = balance <= 0.009 ? "pago" : settled > 0.009 ? "parcial" : days !== null && days < 0 ? "atrasado" : "pendente";
  const health = status === "pago" ? "em_dia"
    : days === null ? "atencao"
      : days < -15 ? "inadimplente"
        : days < 0 ? "atrasado"
          : days <= 5 ? "atencao"
            : "em_dia";
  return { total, settled, balance, days: status === "pago" ? 0 : days, status, health };
}

function activeFinancialSettlements(rows: any[]) {
  const list = Array.isArray(rows) ? rows.filter((item: any) => item?.arquivado !== true) : [];
  const reversed = new Set(
    list
      .filter((item: any) => String(item?.baixa_tipo || "") === "estorno" && item?.baixa_estorno_de_id)
      .map((item: any) => String(item.baixa_estorno_de_id)),
  );
  return list.filter((item: any) => (
    ["parcial", "total"].includes(String(item?.baixa_tipo || ""))
    && !reversed.has(String(item?.id || ""))
  ));
}

function isContractScheduleSource(record: any, contractId: string) {
  if (!record || record?.arquivado === true) return false;
  if (String(record?.contrato_id || "") !== contractId) return false;
  if (String(record?.natureza || "") !== "conta_receber") return false;
  if (String(record?.origem_lancamento || "") !== "contrato") return false;
  if (hasText(record?.financeiro_origem_id)) return false;

  const key = String(record?.chave_idempotencia || "");
  const note = String(record?.observacoes || "");
  return String(record?.recorrencia_grupo_id || "") === contractId
    || key.startsWith(`contrato:${contractId}:`)
    || note.includes("Cronograma derivado do contrato");
}

function expectedContractScheduleTotal(contract: any) {
  const base = Math.max(0, roundFinancialAmount(contract?.valor_mensal));
  const advertising = Math.max(0, roundFinancialAmount(contract?.verba_anuncio));
  if (String(contract?.tipo_valor || "") === "mensal") {
    const duration = Number(contract?.duracao_minima_meses || 0);
    if (!Number.isInteger(duration) || duration < 1) return null;
    return roundFinancialAmount(base * duration + advertising);
  }
  return roundFinancialAmount(base + advertising);
}

function normalizeContractScheduleInstallments(raw: unknown, profile: any, contract: any, empresaId: string) {
  if (!Array.isArray(raw) || raw.length > 120) {
    throw new SafeDataError(400, "Cronograma financeiro inválido.", "CONTRACT_FINANCIAL_SCHEDULE_INVALID");
  }
  const contractId = String(contract?.id || "");
  const clientId = String(contract?.cliente_id || "");
  return raw.map((entry, index) => {
    const data = normalizePayload("Financeiro", entry, profile, "create") as Record<string, any>;
    const total = roundFinancialAmount(data.total_previsto);
    const dueDate = String(data.data_vencimento || "").slice(0, 10);
    const key = String(data.chave_idempotencia || "");
    const parsedDue = new Date(dueDate + "T12:00:00Z");
    if (!(total > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || !Number.isFinite(parsedDue.getTime()) || parsedDue.toISOString().slice(0, 10) !== dueDate) {
      throw new SafeDataError(400, `Cobrança ${index + 1} inválida.`, "CONTRACT_FINANCIAL_SCHEDULE_INVALID");
    }
    if (!key.startsWith(`contrato:${contractId}:`)) {
      throw new SafeDataError(400, "A cobrança não pertence ao cronograma informado.", "CONTRACT_FINANCIAL_SCHEDULE_INVALID");
    }
    const normalized: Record<string, any> = {
      ...data,
      empresa_id: empresaId,
      tipo_movimento: "entrada",
      natureza: "conta_receber",
      origem_lancamento: "contrato",
      contrato_id: contractId,
      cliente_id: clientId,
      projeto_id: "",
      ciclo_mensal_id: "",
      recorrencia_grupo_id: contractId,
      data_vencimento: dueDate,
      status_pagamento: "pendente",
      total_baixado: 0,
      saldo_aberto: total,
      data_pagamento: "",
      ultima_baixa_em: "",
      baixa_id: "",
      baixa_estorno_de_id: "",
      financeiro_origem_id: "",
      metodo_pagamento: "",
      comprovante_url: "",
      cancelamento_operacao_id: "",
      cancelamento_reversivel: false,
      cancelado_em: "",
      restaurado_em: "",
      total_previsto: total,
      valor_mensal: Math.max(0, roundFinancialAmount(data.valor_mensal)),
      verba_anuncio: Math.max(0, roundFinancialAmount(data.verba_anuncio)),
    };
    delete normalized.baixa_tipo;
    delete normalized.cancelamento_origem;
    delete normalized.status_antes_cancelamento;
    return normalized;
  });
}

function scaleInstallmentToTotal(installment: any, totalValue: number) {
  const originalTotal = Math.max(0, roundFinancialAmount(installment?.total_previsto));
  const nextTotal = Math.max(0, roundFinancialAmount(totalValue));
  if (!(originalTotal > 0) || nextTotal >= originalTotal - 0.009) {
    return { ...installment, total_previsto: nextTotal, saldo_aberto: nextTotal };
  }
  const ratio = nextTotal / originalTotal;
  const originalBase = Math.max(0, roundFinancialAmount(installment?.valor_mensal));
  const originalAd = Math.max(0, roundFinancialAmount(installment?.verba_anuncio));
  let nextBase = roundFinancialAmount(originalBase * ratio);
  let nextAd = roundFinancialAmount(nextTotal - nextBase);
  if (nextAd < 0) {
    nextAd = 0;
    nextBase = nextTotal;
  }
  if (nextAd > originalAd && originalAd >= 0) {
    nextAd = Math.min(originalAd, nextTotal);
    nextBase = roundFinancialAmount(nextTotal - nextAd);
  }
  return {
    ...installment,
    total_previsto: nextTotal,
    valor_mensal: nextBase,
    verba_anuncio: nextAd,
    saldo_aberto: nextTotal,
  };
}

function remainingScheduleAfterSettlements(installments: any[], settledAmount: number) {
  let credit = Math.max(0, roundFinancialAmount(settledAmount));
  const remaining: any[] = [];
  for (const installment of installments) {
    const total = Math.max(0, roundFinancialAmount(installment?.total_previsto));
    if (credit >= total - 0.009) {
      credit = roundFinancialAmount(Math.max(0, credit - total));
      continue;
    }
    if (credit > 0.009) {
      const nextTotal = roundFinancialAmount(total - credit);
      remaining.push(scaleInstallmentToTotal(installment, nextTotal));
      credit = 0;
    } else {
      remaining.push({ ...installment });
    }
  }
  return remaining;
}

function sameOpenContractInstallment(existing: any, target: any) {
  if (!existing || !target) return false;
  if (["pago", "parcial", "cancelado"].includes(String(existing?.status_pagamento || ""))) return false;
  return String(existing?.chave_idempotencia || "") === String(target?.chave_idempotencia || "")
    && String(existing?.data_vencimento || "").slice(0, 10) === String(target?.data_vencimento || "").slice(0, 10)
    && Math.abs(roundFinancialAmount(existing?.total_previsto) - roundFinancialAmount(target?.total_previsto)) <= 0.009
    && Math.abs(roundFinancialAmount(existing?.valor_mensal) - roundFinancialAmount(target?.valor_mensal)) <= 0.009
    && Math.abs(roundFinancialAmount(existing?.verba_anuncio) - roundFinancialAmount(target?.verba_anuncio)) <= 0.009;
}

async function settlementStateForContractSource(entities: any, source: any, empresaId: string) {
  const movements = await entities.Financeiro.filter(
    { financeiro_origem_id: String(source?.id || ""), empresa_id: empresaId },
    "created_date",
    500,
  );
  if (!Array.isArray(movements) || movements.length >= 500) throw new SafeDataError(409, "Histórico de baixa incompleto. Não substitua as cobranças.", "CONTRACT_FINANCIAL_HISTORY_INCOMPLETE");
  const rows = movements.filter((row: any) => String(row.empresa_id || "") === empresaId && String(row.financeiro_origem_id || "") === String(source.id));
  const active = activeFinancialSettlements(rows);
  const byHistory = roundFinancialAmount(active.reduce(
    (sum: number, item: any) => sum + Math.max(0, Number(item?.total_previsto || 0)),
    0,
  ));
  const sourceTotal = Math.max(0, roundFinancialAmount(source?.total_previsto));
  const fallback = Math.max(
    0,
    roundFinancialAmount(source?.total_baixado || (String(source?.status_pagamento || "") === "pago" ? sourceTotal : 0)),
  );
  const hasLedgerHistory = rows.some((item: any) => item.arquivado !== true && ["parcial", "total", "estorno"].includes(String(item.baixa_tipo || "")));
  if (hasLedgerHistory && (Math.abs(byHistory - fallback) > 0.009 || byHistory - sourceTotal > 0.009)) throw new SafeDataError(409, "Saldo e histórico de baixa divergem. Concilie antes de editar o cronograma.", "CONTRACT_FINANCIAL_HISTORY_INCOMPLETE");
  const settled = Math.min(sourceTotal, hasLedgerHistory ? byHistory : fallback);
  const hasHistory = rows.some((item: any) => ["parcial", "total", "estorno"].includes(String(item?.baixa_tipo || "")))
    || Number(source?.total_baixado || 0) > 0.009
    || hasText(source?.data_pagamento)
    || hasText(source?.baixa_id)
    || hasText(source?.comprovante_url);
  return { settled, hasHistory };
}

function requireFinancialRecordVisible(profile: any, record: any) {
  if (!hasCashAccess(profile) && isCashLedgerRecord(record)) {
    throw new SafeDataError(404, "Registro não encontrado.", "RECORD_NOT_FOUND");
  }
}

function requireCashLedgerImmutable(resource: string, record: any, action: string) {
  if (resource !== "Financeiro" || !isCashLedgerRecord(record)) return;
  if (["update", "archive", "restore", "delete"].includes(action)) {
    throw new SafeDataError(409, "Movimentos já registrados no Caixa são imutáveis. Para corrigir uma movimentação, use o estorno pela conta de origem.", "CASH_LEDGER_IMMUTABLE");
  }
}

function requireTenantRecord(profile: any, record: any) {
  const empresaId = tenantId(profile);
  if (!record || String(record?.empresa_id || "") !== empresaId) {
    throw new SafeDataError(404, "Registro não encontrado.", "RECORD_NOT_FOUND");
  }
  return record;
}

const TENANT_REFERENCE_FIELDS: Record<string, string> = {
  cliente_id: "Cliente",
  contrato_id: "Contrato",
  produto_catalogo_id: "Catalogo",
  produto_id: "Catalogo",
  projeto_id: "Projeto",
  ciclo_mensal_id: "CicloMensal",
  financeiro_origem_id: "Financeiro",
  peca_conteudo_id: "PecaConteudo",
  tarefa_id: "Tarefa",
  trabalho_id: "Trabalho",
  conversa_id: "ConversaIA",
};

async function requireTenantReferences(entities: any, profile: any, data: Record<string, any>) {
  const empresaId = tenantId(profile);
  for (const [field, entityName] of Object.entries(TENANT_REFERENCE_FIELDS)) {
    const id = String(data?.[field] || "").trim();
    if (!id) continue;
    const referenced = await entities[entityName].get(id).catch(() => null);
    if (!referenced || String(referenced.empresa_id || "") !== empresaId) {
      throw new SafeDataError(400, "Um vínculo informado não pertence a esta empresa.", "TENANT_REFERENCE_FORBIDDEN");
    }
  }
}

// Tenant membership alone does not establish that related records belong
// to the same customer or operational context.
const OPERATIONAL_LINK_FIELDS = ["cliente_id", "contrato_id", "produto_id", "produto_catalogo_id", "ciclo_mensal_id", "projeto_id", "peca_conteudo_id", "tarefa_id", "mes_referencia"];
async function requireOperationalLinkConsistency(entities: any, profile: any, resource: ResourceName, data: Record<string, any>, current?: any) {
  if (!["Projeto", "CicloMensal", "Tarefa", "PecaConteudo", "Agenda", "Financeiro"].includes(resource)) return;
  const merged = { ...current, ...data };
  if (current && !OPERATIONAL_LINK_FIELDS.some(field => Object.prototype.hasOwnProperty.call(data, field) && String(data[field] || "") !== String(current[field] || ""))) return;
  const value = (field: string) => String(merged[field] || "").trim();
  const mismatch = (message: string) => { throw new SafeDataError(409, message, "OPERATIONAL_LINK_MISMATCH"); };
  if (value("ciclo_mensal_id") && value("projeto_id")) mismatch("Escolha um ciclo ou um projeto, nunca os dois.");
  const references: Record<string, any> = {};
  for (const field of ["contrato_id", "ciclo_mensal_id", "projeto_id", "peca_conteudo_id", "tarefa_id"]) {
    if (!value(field)) continue;
    const row = await entities[TENANT_REFERENCE_FIELDS[field]].get(value(field));
    if (!row || String(row.empresa_id || "") !== tenantId(profile)) throw new SafeDataError(400, "Um vínculo informado não pertence a esta empresa.", "TENANT_REFERENCE_FORBIDDEN");
    if (row.arquivado === true) mismatch("Não vincule a operação a um registro arquivado.");
    references[field] = row;
  }
  const clients = new Set([value("cliente_id"), ...Object.values(references).map(row => String(row.cliente_id || ""))].filter(Boolean));
  if (clients.size > 1) mismatch("Os vínculos devem pertencer ao mesmo cliente.");
  const contracts = new Set([value("contrato_id"), ...Object.values(references).map(row => String(row.contrato_id || ""))].filter(Boolean));
  if (contracts.size > 1) mismatch("Os vínculos devem pertencer ao mesmo contrato.");
  for (const field of ["ciclo_mensal_id", "projeto_id"]) {
    for (const related of [references.peca_conteudo_id, references.tarefa_id].filter(Boolean)) {
      if (String(related[field] || "") !== value(field)) mismatch("A tarefa, a agenda e o entregável precisam compartilhar o mesmo ciclo ou projeto.");
    }
  }
  if (references.tarefa_id?.peca_conteudo_id && value("peca_conteudo_id") && String(references.tarefa_id.peca_conteudo_id) !== value("peca_conteudo_id")) mismatch("O entregável não corresponde à tarefa selecionada.");
  const contract = references.contrato_id;
  if (contract && ["Projeto", "CicloMensal"].includes(resource)) {
    if (["encerrado","pausado"].includes(String(contract.status_contrato || ""))) mismatch("O contrato está pausado ou encerrado.");
    const product = value(resource === "Projeto" ? "produto_catalogo_id" : "produto_id");
    if (product && contract.produto_catalogo_id && product !== String(contract.produto_catalogo_id)) mismatch("O serviço deve corresponder ao contrato.");
    if ((resource === "CicloMensal" && contract.tipo_valor === "total") || (resource === "Projeto" && contract.tipo_valor === "mensal")) mismatch("Contratos avulsos pertencem a projetos; recorrentes pertencem a ciclos.");
  }
  // Sequential replay guard, not a database uniqueness lock.
  if (contract && ["Projeto", "CicloMensal"].includes(resource)) {
    const query = { empresa_id: tenantId(profile), contrato_id: value("contrato_id"), ...(resource === "CicloMensal" ? { mes_referencia: value("mes_referencia") } : {}) };
    const rows = await entities[resource].filter(query, "-created_date", 500);
    if (!Array.isArray(rows) || rows.length >= 500) throw new SafeDataError(409, "Não foi possível confirmar a estrutura existente.", "OPERATIONAL_SCOPE_INCOMPLETE");
    if (rows.some((row: any) => row.id !== current?.id && row.arquivado !== true)) throw new SafeDataError(409, "Já existe um acompanhamento para este contrato/período. Abra o registro existente.", "OPERATIONAL_DUPLICATE");
  }
}

function validatedFinancialSplit(input: any, forLaunch = false) {
  try {
    return validateFinancialSplit(input, { forLaunch });
  } catch (error) {
    throw new SafeDataError(400, error instanceof Error ? error.message : "Divisão financeira inválida.", "INVALID_FINANCIAL_SPLIT");
  }
}

async function requireSplitContext(entities: any, profile: any, data: any) {
  await requireTenantReferences(entities, profile, data);
  const cycleId = String(data.ciclo_mensal_id || "").trim();
  const projectId = String(data.projeto_id || "").trim();
  const owner = cycleId
    ? await entities.CicloMensal.get(cycleId)
    : projectId ? await entities.Projeto.get(projectId) : null;
  if ((cycleId || projectId) && (!owner || owner.arquivado === true)) {
    throw new SafeDataError(400, "O ciclo ou projeto selecionado está indisponível.", "SPLIT_CONTEXT_INVALID");
  }
  if (owner) {
    if (String(owner.cliente_id || "") !== String(data.cliente_id || "")) {
      throw new SafeDataError(400, "O cliente deve corresponder ao ciclo ou projeto selecionado.", "SPLIT_CLIENT_MISMATCH");
    }
    if (String(owner.contrato_id || "") && String(data.contrato_id || "") !== String(owner.contrato_id)) {
      throw new SafeDataError(400, "O contrato deve corresponder ao ciclo ou projeto selecionado.", "SPLIT_CONTRACT_MISMATCH");
    }
  }
  if (data.contrato_id) {
    const contract = await entities.Contrato.get(String(data.contrato_id));
    if (!contract || contract.arquivado === true || contract.status_contrato === "encerrado" ||
        String(contract.cliente_id || "") !== String(data.cliente_id || "")) {
      throw new SafeDataError(400, "O contrato não corresponde ao cliente selecionado.", "SPLIT_CONTRACT_INVALID");
    }
  }
}

function requireCreateFields(resource: ResourceName, data: Record<string, any>) {
  const required: Record<string, Array<[string, string]>> = {
    Tarefa: [
      ["titulo", "título"], ["tipo", "tipo"],
      ["status", "status"], ["prioridade", "prioridade"], ["prazo", "prazo"],
    ],
    Agenda: [["titulo", "título"], ["data", "data"], ["hora_inicio", "hora inicial"]],
    PecaConteudo: [
      ["nome_peca", "título/tema"], ["cliente_id", "cliente"],
      ["tipo_de_peca", "formato"], ["status_da_peca", "status"], ["prazo", "prazo"],
    ],
    Patrimonio: [["nome", "bem/ativo"], ["categoria", "categoria"], ["data_aquisicao", "data de aquisição"], ["valor_aquisicao", "valor de aquisição"]],
    Projeto: [["nome_projeto", "nome do projeto"], ["cliente_id", "cliente"]],
    SimulacaoDivisao: [["titulo", "nome da simulação"]],
    CicloMensal: [["mes_referencia", "competência"]],
    Cliente: [["nome", "nome"]],
  };
  const missing = (required[resource] || []).find(([field]) => !hasText(data[field]));
  if (missing) throw new SafeDataError(400, `Campo operacional obrigatório: ${missing[1]}.`, "OPERATIONAL_FIELD_REQUIRED");
  if (resource === "CicloMensal" && !hasText(data.cliente_id) && !hasText(data.contrato_id)) {
    throw new SafeDataError(400, "Cliente ou contrato é obrigatório para o ciclo.", "OPERATIONAL_FIELD_REQUIRED");
  }
  if (["Tarefa", "PecaConteudo", "Agenda"].includes(resource) && !hasText(data.ciclo_mensal_id) && !hasText(data.projeto_id)) {
    throw new SafeDataError(400, "Ciclo ou projeto é obrigatório para a operação.", "OPERATIONAL_CONTEXT_REQUIRED");
  }
  if (resource === "Agenda" && hasText(data.ciclo_mensal_id) && hasText(data.projeto_id)) {
    throw new SafeDataError(400, "O agendamento deve pertencer a um ciclo ou a um projeto, nunca aos dois ao mesmo tempo.", "AGENDA_CONTEXT_CONFLICT");
  }
  if (resource === "Agenda" && data.tipo === "publicacao" && !hasText(data.peca_conteudo_id)) {
    throw new SafeDataError(400, "Selecione o entregável que será publicado.", "PUBLICATION_DELIVERABLE_REQUIRED");
  }
  if (resource === "Tarefa" && hasText(data.template_tarefa_id) && !hasText(data.peca_conteudo_id)) {
    throw new SafeDataError(400, "O entregável vinculado é obrigatório para uma tarefa gerada do entregável.", "PIECE_LINK_REQUIRED");
  }
}

function taskText(value: unknown) {
  return String(value || "").trim();
}

function publishablePiece(piece: any) {
  return ["reels", "video_curto", "storytelling", "criativo_campanha", "video_institucional", "stories", "carrossel", "arte_estatica", "foto"].includes(taskText(piece?.tipo_de_peca));
}

function requirePieceWorkflowEvidence(current: Record<string, any>, data: Record<string, any>) {
  if (!Object.prototype.hasOwnProperty.call(data || {}, "status_da_peca")) return;
  const currentStatus = taskText(current?.status_da_peca || "producao");
  const nextStatus = taskText(data?.status_da_peca || currentStatus);
  if (nextStatus === currentStatus) return;
  const merged = { ...current, ...data };
  if (["aguardando_aprovacao", "aprovado", "publicado"].includes(nextStatus) && !taskText(merged?.link_do_arquivo)) {
    throw new SafeDataError(409, "Envie o arquivo final do entregável antes de avançar para aprovação ou publicação.", "PIECE_FINAL_FILE_REQUIRED");
  }
  if (nextStatus === "publicado" && currentStatus !== "aprovado") {
    throw new SafeDataError(409, "O entregável precisa estar aprovado antes de ser marcado como publicado.", "PIECE_APPROVAL_REQUIRED");
  }
}

async function requireTaskCompletionEvidence(entities: any, current: Record<string, any>, data: Record<string, any>, empresaId: string) {
  const nextStatus = taskText(data?.status || current?.status);
  if (nextStatus !== "concluida" || current?.status === "concluida") return;

  const merged = { ...current, ...data };
  const cycleId = taskText(merged.ciclo_mensal_id);
  if (!cycleId || taskText(merged.peca_conteudo_id)) return;

  const cycle = await entities.CicloMensal.get(cycleId).catch(() => null);
  if (!cycle || String(cycle.empresa_id || "") !== empresaId) return;

  const order = Number(merged.ordem || 0);
  if (order > 1) {
    const tasks = await entities.Tarefa.filter({ empresa_id: empresaId, ciclo_mensal_id: cycleId }, "ordem", 100).catch(() => []);
    const previous = (Array.isArray(tasks) ? tasks : [])
      .filter((task: any) => task?.arquivado !== true
        && !taskText(task?.peca_conteudo_id)
        && Number(task?.ordem || 0) > 0
        && Number(task?.ordem || 0) < order
        && !["concluida", "cancelada"].includes(taskText(task?.status)))
      .sort((a: any, b: any) => Number(a?.ordem || 0) - Number(b?.ordem || 0))[0];
    if (previous) {
      throw new SafeDataError(409, `Conclua primeiro a etapa: ${taskText(previous.titulo) || "anterior"}.`, "TASK_REQUIRED_PREVIOUS_STAGE");
    }
  }

  if (merged.tipo === "briefing") {
    const briefing = taskText(cycle?.briefing_mensal) || taskText(merged?.descricao);
    if (briefing.length < 20) {
      throw new SafeDataError(409, "Salve o briefing mensal antes de concluir esta etapa.", "TASK_BRIEFING_REQUIRED");
    }
  }

  if (merged.tipo === "planejamento") {
    const planning = taskText(cycle?.pautas_mes) || taskText(merged?.descricao) || taskText(merged?.checklist);
    if (planning.length < 10) {
      throw new SafeDataError(409, "Registre ou revise as pautas do mês antes de concluir esta etapa.", "TASK_PLANNING_REQUIRED");
    }
  }

  if (merged.tipo === "gravacao" && /agendar|agenda|data\/hora|lista de takes/i.test(taskText(merged.titulo))) {
    const rows = await entities.Agenda.filter({ empresa_id: empresaId, ciclo_mensal_id: cycleId }, "-data", 100).catch(() => []);
    const scheduled = (Array.isArray(rows) ? rows : []).some((event: any) => event?.arquivado !== true
      && event?.status !== "cancelado"
      && event?.tipo === "gravacao"
      && (taskText(event?.tarefa_id) === taskText(merged.id) || !taskText(event?.tarefa_id)));
    if (!scheduled) {
      throw new SafeDataError(409, "Agende uma data e horário de gravação antes de concluir esta etapa.", "TASK_RECORDING_SCHEDULE_REQUIRED");
    }
  }

  if (merged.tipo === "edicao") {
    const rows = await entities.PecaConteudo.filter({ empresa_id: empresaId, ciclo_mensal_id: cycleId }, "ordem_da_peca", 200).catch(() => []);
    const targets = (Array.isArray(rows) ? rows : []).filter((piece: any) => piece?.arquivado !== true && piece?.status_da_peca !== "cancelado" && publishablePiece(piece));
    const ready = targets.filter((piece: any) => Boolean(taskText(piece?.link_do_arquivo)) || ["aprovado", "publicado"].includes(taskText(piece?.status_da_peca)));
    if (!targets.length || ready.length < targets.length) {
      throw new SafeDataError(409, `Finalize os arquivos dos entregáveis antes de concluir a edição (${ready.length}/${targets.length}).`, "TASK_FINAL_FILES_REQUIRED");
    }
  }

  if (merged.tipo === "publicacao") {
    const pieces = await entities.PecaConteudo.filter({ empresa_id: empresaId, ciclo_mensal_id: cycleId }, "ordem_da_peca", 200).catch(() => []);
    const targets = (Array.isArray(pieces) ? pieces : []).filter((piece: any) => piece?.arquivado !== true && piece?.status_da_peca !== "cancelado" && publishablePiece(piece));
    const publications = typeof entities.SocialPublication?.filter === "function"
      ? await entities.SocialPublication.filter({ empresa_id: empresaId, client_id: taskText(cycle?.cliente_id) }, "-scheduled_at", 300).catch(() => [])
      : [];
    const activeByPiece = new Set((Array.isArray(publications) ? publications : [])
      .filter((publication: any) => ["scheduled", "processing", "published"].includes(taskText(publication?.status)))
      .map((publication: any) => taskText(publication?.peca_conteudo_id))
      .filter(Boolean));
    const ready = targets.filter((piece: any) => piece?.publicado === true
      || taskText(piece?.status_da_peca) === "publicado"
      || activeByPiece.has(taskText(piece?.id)));
    if (!targets.length) throw new SafeDataError(409, "Gere os entregáveis do ciclo antes de concluir as publicações.", "TASK_PUBLICATION_DELIVERABLES_REQUIRED");
    if (ready.length < targets.length) {
      throw new SafeDataError(409, `Programe ou publique todos os entregáveis antes de concluir (${ready.length}/${targets.length}).`, "TASK_PUBLICATIONS_REQUIRED");
    }
  }
}

// Proposal conversations remain private. A contract stores only the verified
// source reference and code, never the transcript or the model's inferred terms.
async function verifyContractProposalSource(entities: any, profile: any, user: any, data: Record<string, any>) {
  const source = String(data.proposta_conversa_id || "").trim();
  if (!source) { delete data.proposta_conversa_id; return data; }
  if (String(data.status_contrato || "proposta") !== "proposta") throw new SafeDataError(409, "Crie primeiro o contrato em proposta e revise antes de ativar.", "PROPOSAL_DRAFT_REQUIRED");
  const proposal = await entities.ConversaIA.get(source);
  if (!proposal || String(proposal.empresa_id || "") !== tenantId(profile) || !ownsRecord(user, proposal)) {
    throw new SafeDataError(404, "Proposta de origem indisponível.", "PROPOSAL_SOURCE_UNAVAILABLE");
  }
  const code = String(proposal.codigo_proposta || "").trim();
  const clientId = String(data.cliente_id || "").trim();
  if (proposal.tipo !== "proposta" || proposal.arquivado === true || !["ativa", "finalizada"].includes(String(proposal.status || "")) || proposal.possui_relatorio !== true || !code) {
    throw new SafeDataError(409, "A proposta precisa ter conteúdo final confirmado e identificação válida.", "PROPOSAL_NOT_READY");
  }
  if (!clientId || String(proposal.cliente_id || "") !== clientId) throw new SafeDataError(409, "Confirme o mesmo cliente na proposta e no contrato.", "PROPOSAL_CLIENT_MISMATCH");
  const client = await entities.Cliente.get(clientId);
  if (!client || String(client.empresa_id || "") !== tenantId(profile) || client.arquivado === true) throw new SafeDataError(409, "Cliente indisponível para novo contrato.", "PROPOSAL_CLIENT_MISMATCH");
  const rows = await entities.Contrato.filter({ empresa_id: tenantId(profile), proposta_conversa_id: source }, "-created_date", 500);
  if (!Array.isArray(rows) || rows.length >= 500) throw new SafeDataError(409, "Não foi possível confirmar os contratos vinculados.", "PROPOSAL_CONTRACT_SCOPE_INCOMPLETE");
  if (rows.some((row: any) => row.arquivado !== true && String(row.produto_catalogo_id || "") === String(data.produto_catalogo_id || ""))) {
    throw new SafeDataError(409, "Já existe contrato desta proposta para este serviço. Abra o contrato existente.", "PROPOSAL_CONTRACT_DUPLICATE");
  }
  return { ...data, status_contrato: "proposta", proposta_conversa_id: source, codigo_proposta_origem: code };
}

function requireProposalIdentityUnchanged(resource: ResourceName, current: any, data: Record<string, any>) {
  const changed = (field: string) => Object.prototype.hasOwnProperty.call(data, field) && String(data[field] || "") !== String(current[field] || "");
  if (resource === "Contrato" && (changed("proposta_conversa_id") || (current.proposta_conversa_id && changed("cliente_id")))) {
    throw new SafeDataError(409, "A origem comercial e o cliente do contrato vinculado são imutáveis.", "PROPOSAL_CONTRACT_LINK_IMMUTABLE");
  }
  if (resource === "ConversaIA" && current.tipo === "proposta" && ((current.cliente_id && changed("cliente_id")) || (current.codigo_proposta && changed("codigo_proposta")) || changed("tipo"))) {
    throw new SafeDataError(409, "A identidade da proposta não pode ser alterada silenciosamente. Crie outra proposta.", "PROPOSAL_IDENTITY_IMMUTABLE");
  }
}

async function requireContractClientUnchanged(
  entities: any,
  current: Record<string, any>,
  data: Record<string, unknown>,
) {
  if (!("cliente_id" in data)) return;
  const currentClientId = String(current?.cliente_id || "").trim();
  const nextClientId = String(data.cliente_id || "").trim();
  if (!nextClientId || nextClientId === currentClientId) return;
  const documents = await entities.ContratoDocumento.filter(
    { contrato_id: String(current.id || "") },
    "-generated_at",
    100,
  );
  const hasIssuedDocument = (Array.isArray(documents) ? documents : []).some((document: any) => (
    ["emitido", "substituido"].includes(String(document?.status_documento || ""))
  ));
  if (hasIssuedDocument) {
    throw new SafeDataError(
      409,
      "Este contrato já possui documento emitido. Para alterar o cliente, crie um novo contrato.",
      "CONTRACT_CLIENT_IMMUTABLE",
    );
  }
}

function responsibilityRequired(resource: ResourceName, _action: string, _merged: Record<string, any>) {
  // A responsabilidade individual começa no handoff operacional do Ciclo.
  // Cliente e Contrato pertencem ao fluxo Comercial e não exigem owner individual.
  return ["Tarefa", "PecaConteudo", "Projeto", "CicloMensal"].includes(resource);
}

async function normalizeResponsible(
  entities: any,
  resource: ResourceName,
  action: string,
  data: Record<string, any>,
  current: Record<string, any> | null,
) {
  const config = RESPONSIBLE_CONFIG[resource];
  if (!config) return data;
  // Em alteracoes de status, prazo ou prioridade da tarefa, o responsavel
  // ja foi validado no registro existente: nao repetir consultas de perfis.
  if (resource === "Tarefa" && current && !["responsavel_id", "responsaveis_ids", "responsavel"].some((field) => Object.prototype.hasOwnProperty.call(data, field))) {
    return data;
  }
  const merged = { ...(current || {}), ...data };
  const primaryId = String(merged[config.idField] || "").trim();
  const extraIds = resource === "Tarefa" && Array.isArray(merged.responsaveis_ids)
    ? merged.responsaveis_ids
    : [];
  const responsibleIds = [...new Set([primaryId, ...extraIds]
    .filter(Boolean)
    .map((id) => String(id).trim())
    .filter(Boolean))];
  const id = responsibleIds[0] || "";
  if (!id) {
    if (responsibilityRequired(resource, action, merged) || (config.legacyField && hasText(data[config.legacyField]))) {
      throw new SafeDataError(400, "Selecione um responsável autorizado.", "RESPONSIBLE_REQUIRED");
    }
    return data;
  }
  const empresaId = tenantId(merged);
  const responsibleProfiles = await Promise.all(responsibleIds.map((responsibleId) => (
    entities.UsuarioAcesso.get(responsibleId).catch(() => null)
  )));
  for (const responsible of responsibleProfiles) {
    if (!responsible || String(responsible.empresa_id || "") !== empresaId) throw new SafeDataError(400, "Responsável não encontrado.", "RESPONSIBLE_NOT_FOUND");
    if (responsible.arquivado === true || responsible.status !== "ativo" || !hasText(responsible.user_id)) {
      throw new SafeDataError(400, "Um dos responsáveis selecionados não possui acesso ativo.", "RESPONSIBLE_INACTIVE");
    }
    const eligible = resource === "Contrato"
      ? canAccessModule(responsible, "contratos")
      : canPerform(responsible, "update", resource);
    if (!eligible) {
      throw new SafeDataError(403, "Um dos perfis selecionados não pode atuar nesta área.", "RESPONSIBLE_NOT_ELIGIBLE");
    }
  }
  const responsible = responsibleProfiles[0];
  const name = String(responsible?.nome || "").trim();
  return {
    ...data,
    [config.idField]: id,
    ...(resource === "Tarefa" ? { responsaveis_ids: responsibleIds } : {}),
    [config.snapshotField]: name,
    ...(config.legacyField ? { [config.legacyField]: name } : {}),
  };
}

function responsibleId(resource: string, record: any) {
  const field = RESPONSIBLE_CONFIG[resource]?.idField;
  return field ? String(record?.[field] || "").trim() : "";
}

function responsibleCategory(resource: string, record: any) {
  return resource === "Tarefa" ? responsibilityCategoryForTask(record?.tipo) : "";
}

async function productionCanManageRecord(entities: any, profile: any, resource: string, record: any) {
  if (normalizeRole(profile?.papel) !== "producao") return true;
  const profileId = String(profile?.id || "").trim();
  if (!profileId) return false;
  if (resource === "Projeto") {
    // Projetos são objetos operacionais compartilhados da equipe de Produção.
    // A responsabilidade continua registrada para organização, mas não bloqueia
    // a edição por outro usuário de Produção da mesma empresa.
    return true;
  }
  if (resource === "CicloMensal") {
    if (String(record?.responsavel_id || "").trim() === profileId) return true;
    if (Array.isArray(record?.responsaveis_ids) && record.responsaveis_ids.map(String).includes(profileId)) return true;
    return false;
  }
  if (["Tarefa", "PecaConteudo"].includes(resource)) {
    if (String(record?.responsavel_id || "").trim() === profileId) return true;
    if (resource === "Tarefa" && Array.isArray(record?.responsaveis_ids) && record.responsaveis_ids.map(String).includes(profileId)) return true;
    const cycleId = String(record?.ciclo_mensal_id || "").trim();
    if (cycleId) {
      const cycle = await entities.CicloMensal.get(cycleId).catch(() => null);
      if (String(cycle?.responsavel_id || "").trim() === profileId) return true;
      if (Array.isArray(cycle?.responsaveis_ids) && cycle.responsaveis_ids.map(String).includes(profileId)) return true;
    }
    const projectId = String(record?.projeto_id || "").trim();
    if (projectId) {
      const project = await entities.Projeto.get(projectId).catch(() => null);
      if (String(project?.responsavel_id || "").trim() === profileId) return true;
    }
    return false;
  }
  return true;
}

async function requireProductionManageScope(entities: any, profile: any, resource: string, record: any) {
  if (normalizeRole(profile?.papel) !== "producao") return;
  if (!await productionCanManageRecord(entities, profile, resource, record)) {
    throw new SafeDataError(403, "Você só pode alterar itens atribuídos a você ou a um projeto/ciclo sob sua responsabilidade.", "RESPONSIBILITY_SCOPE_FORBIDDEN");
  }
}

async function buildProductionReadScope(entities: any, profile: any) {
  if (normalizeRole(profile?.papel) !== "producao") return null;
  const profileId = String(profile?.id || "").trim();
  if (!profileId) return { profileId: "", cycleIds: new Set<string>(), projectIds: new Set<string>() };
  const empresaId = tenantId(profile);
  const [cycles, projects] = await Promise.all([
    entities.CicloMensal.filter({ responsavel_id: profileId, empresa_id: empresaId }, "-created_date", 500),
    entities.Projeto.filter({ responsavel_id: profileId, empresa_id: empresaId }, "-created_date", 500),
  ]);
  return {
    profileId,
    cycleIds: new Set((Array.isArray(cycles) ? cycles : []).map((item: any) => String(item?.id || "")).filter(Boolean)),
    projectIds: new Set((Array.isArray(projects) ? projects : []).map((item: any) => String(item?.id || "")).filter(Boolean)),
  };
}

function filterProductionRows(resource: string, rows: any[], scope: any) {
  if (!scope) return rows;
  const profileId = String(scope.profileId || "");
  if (!profileId) return [];
  if (resource === "Projeto") {
    return rows;
  }
  if (resource === "CicloMensal") {
    return rows.filter((record: any) => String(record?.responsavel_id || "").trim() === profileId);
  }
  if (["Tarefa", "PecaConteudo"].includes(resource)) {
    return rows.filter((record: any) => {
      if (String(record?.responsavel_id || "").trim() === profileId) return true;
      if (resource === "Tarefa" && Array.isArray(record?.responsaveis_ids) && record.responsaveis_ids.map(String).includes(profileId)) return true;
      const cycleId = String(record?.ciclo_mensal_id || "").trim();
      if (cycleId && scope.cycleIds.has(cycleId)) return true;
      const projectId = String(record?.projeto_id || "").trim();
      return Boolean(projectId && scope.projectIds.has(projectId));
    });
  }
  return rows;
}

function ownsRecord(user: any, record: any) {
  const userId = String(user?.id || "");
  const email = String(user?.email || "").trim().toLowerCase();
  const ownerId = String(record?.nextos_owner_user_id || "");
  if (ownerId) return Boolean(userId && ownerId === userId);
  return Boolean(email && String(record?.nextos_owner_email || record?.created_by || "").trim().toLowerCase() === email);
}

async function listOwned(entity: any, user: any, empresaId: string, sort: string, read: ReturnType<typeof createAuthorizedReadLimiter>) {
  const userId = String(user?.id || "");
  const email = String(user?.email || "").trim().toLowerCase();
  const [byUser, byEmail, legacy] = await Promise.all([
    read(() => entity.filter({ empresa_id: empresaId, nextos_owner_user_id: userId }, sort, 500)),
    read(() => entity.filter({ empresa_id: empresaId, nextos_owner_email: email }, sort, 500)),
    read(() => entity.filter({ empresa_id: empresaId, created_by: email }, sort, 500)),
  ]);
  const ownedRows = [
    ...(Array.isArray(byUser) ? byUser : []),
    ...(Array.isArray(byEmail) ? byEmail : []),
    ...(Array.isArray(legacy) ? legacy : []),
  ];
  if (![byUser, byEmail, legacy].every(Array.isArray)) throw new SafeDataError(503, "Histórico privado não confirmado.", "DATA_READ_UNAVAILABLE");
  if ([byUser, byEmail, legacy].some(rows => rows.length >= 500)) throw new SafeDataError(409, "Histórico privado incompleto.", "DATA_SCOPE_INCOMPLETE");
  return [...new Map(ownedRows.filter(item => String(item?.empresa_id || "") === empresaId && ownsRecord(user, item)).map((item: any) => [item.id, item])).values()];
}

function isSharedClientRoteiroConversation(record: any) {
  return String(record?.tipo || "") === "roteiro" && Boolean(String(record?.cliente_id || "").trim());
}

async function listVisibleAIResource(entities: any, resource: ResourceName, user: any, empresaId: string, sort: string, read: ReturnType<typeof createAuthorizedReadLimiter>) {
  if (resource === "ConversaIA") {
    const [owned, clientRoteiros] = await Promise.all([
      listOwned(entities.ConversaIA, user, empresaId, sort, read),
      read(() => entities.ConversaIA.filter({ empresa_id: empresaId, tipo: "roteiro" }, sort, 500)),
    ]);
    return [...new Map([...owned, ...(Array.isArray(clientRoteiros) ? clientRoteiros : [])]
      .filter((item: any) => String(item?.empresa_id || "") === empresaId)
      .filter((item: any) => ownsRecord(user, item) || isSharedClientRoteiroConversation(item))
      .map((item: any) => [item.id, item])).values()];
  }
  if (resource === "MensagemIA") {
    const owned = await listOwned(entities.MensagemIA, user, empresaId, sort, read);
    const sharedConversations = await read<any[]>(() => entities.ConversaIA.filter({ empresa_id: empresaId, tipo: "roteiro" }, "-data_ultima_interacao", 500));
    const sharedIds = new Set((Array.isArray(sharedConversations) ? sharedConversations : [])
      .filter((item: any) => String(item?.empresa_id || "") === empresaId && isSharedClientRoteiroConversation(item))
      .map((item: any) => String(item.id)));
    const sharedMessages = (await read<any[]>(() => entities.MensagemIA.filter({ empresa_id: empresaId }, sort, 500)))
      .filter((item: any) => sharedIds.has(String(item?.conversa_id || "")));
    return [...new Map([...owned, ...sharedMessages]
      .filter((item: any) => String(item?.empresa_id || "") === empresaId)
      .map((item: any) => [item.id, item])).values()];
  }
  return listOwned(entities[resource], user, empresaId, sort, read);
}

async function canReadSharedAIRecord(entities: any, resource: ResourceName, user: any, empresaId: string, record: any, conversations = new Map<string, Promise<any>>()) {
  if (ownsRecord(user, record)) return true;
  if (resource === "ConversaIA") return isSharedClientRoteiroConversation(record);
  if (resource === "MensagemIA") {
    const conversationId = String(record?.conversa_id || "").trim();
    if (!conversationId) return false;
    // Cache apenas desta leitura: todas as mensagens consultam a mesma conversa
    // uma vez, sem compartilhar dados ou autorizações entre requisições.
    if (!conversations.has(conversationId)) {
      conversations.set(conversationId, entities.ConversaIA.get(conversationId));
    }
    const conversation = await conversations.get(conversationId);
    return Boolean(conversation && String(conversation?.empresa_id || "") === empresaId && isSharedClientRoteiroConversation(conversation));
  }
  return false;
}

async function canMutateSharedAIRecord(entities: any, resource: ResourceName, user: any, empresaId: string, record: any) {
  if (ownsRecord(user, record)) return true;
  if (resource === "ConversaIA") {
    return String(record?.empresa_id || "") === empresaId && isSharedClientRoteiroConversation(record);
  }
  if (resource === "MensagemIA" || resource === "RoteiroGeracao") {
    const conversationId = String(record?.conversa_id || "").trim();
    if (!conversationId) return false;
    const conversation = await entities.ConversaIA.get(conversationId).catch(() => null);
    return Boolean(conversation && String(conversation?.empresa_id || "") === empresaId && isSharedClientRoteiroConversation(conversation));
  }
  return false;
}

function actorIdentifier(user: any) {
  return String(user?.id || "usuario-autenticado");
}

function normalizeCommandId(value: unknown) {
  const candidate = String(value || "").trim();
  if (!candidate) return crypto.randomUUID();
  if (!/^[A-Za-z0-9:_-]{8,128}$/.test(candidate)) {
    throw new SafeDataError(400, "Identificador do comando inválido.", "INVALID_COMMAND_ID");
  }
  return candidate;
}

function normalizeCommandOrigin(value: unknown) {
  const origin = String(value || "funcao_backend").trim().toLowerCase();
  return ["central_ia", "mcp", "whatsapp", "funcao_backend"].includes(origin) ? origin : "funcao_backend";
}

const RECURRING_TASK_MAX_OCCURRENCES = 120;
const RECURRING_TASK_MAX_HORIZON_DAYS = 730;
const RECURRING_TASK_BLOCKED_TYPES = new Set([
  "onboarding", "briefing", "roteiro", "gravacao", "edicao",
  "aprovacao", "publicacao", "material_fotografico",
]);
const RECURRING_TASK_CLONE_FIELDS = [
  "titulo", "ciclo_mensal_id", "projeto_id", "cliente_id", "template_tarefa_id",
  "prioridade", "produto", "responsavel", "responsavel_id", "responsaveis_ids",
  "tipo", "checklist", "estimativa_horas", "descricao", "orcamento",
] as const;

function strictDateOnly(value: unknown, code: string) {
  const raw = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw new SafeDataError(400, "Data da recorrência inválida.", code);
  }
  const date = new Date(`${raw}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== raw) {
    throw new SafeDataError(400, "Data da recorrência inválida.", code);
  }
  return date;
}

function dateOnlyUTC(date: Date) {
  return date.toISOString().slice(0, 10);
}

function addDaysUTC(date: Date, days: number) {
  return new Date(date.getTime() + days * 86_400_000);
}

function lastDayOfUTCMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

function buildRecurringTaskDates(raw: unknown) {
  const input = raw && typeof raw === "object" && !Array.isArray(raw)
    ? raw as Record<string, any>
    : {};
  const frequency = String(input.frequency || input.frequencia || "").trim().toLowerCase();
  if (!["daily", "weekly", "monthly"].includes(frequency)) {
    throw new SafeDataError(400, "Frequência recorrente inválida.", "TASK_RECURRENCE_FREQUENCY_INVALID");
  }
  const interval = Number(input.interval ?? input.intervalo ?? 1);
  if (!Number.isInteger(interval) || interval < 1 || interval > 12) {
    throw new SafeDataError(400, "Intervalo da recorrência inválido.", "TASK_RECURRENCE_INTERVAL_INVALID");
  }
  const start = strictDateOnly(input.start_date ?? input.data_inicio, "TASK_RECURRENCE_START_INVALID");
  const end = strictDateOnly(input.end_date ?? input.data_fim, "TASK_RECURRENCE_END_INVALID");
  if (end.getTime() < start.getTime()) {
    throw new SafeDataError(400, "A data final deve ser igual ou posterior à inicial.", "TASK_RECURRENCE_RANGE_INVALID");
  }
  const horizonDays = Math.floor((end.getTime() - start.getTime()) / 86_400_000);
  if (horizonDays > RECURRING_TASK_MAX_HORIZON_DAYS) {
    throw new SafeDataError(400, "A recorrência pode cobrir no máximo 2 anos.", "TASK_RECURRENCE_HORIZON_EXCEEDED");
  }

  const dates: string[] = [];
  const pushDate = (date: Date) => {
    const value = dateOnlyUTC(date);
    if (dates[dates.length - 1] !== value) dates.push(value);
    if (dates.length > RECURRING_TASK_MAX_OCCURRENCES) {
      throw new SafeDataError(
        400,
        `A recorrência ultrapassa o limite de ${RECURRING_TASK_MAX_OCCURRENCES} tarefas por série.`,
        "TASK_RECURRENCE_LIMIT_EXCEEDED",
      );
    }
  };

  if (frequency === "daily") {
    for (let cursor = new Date(start); cursor.getTime() <= end.getTime(); cursor = addDaysUTC(cursor, interval)) {
      pushDate(cursor);
    }
  } else if (frequency === "weekly") {
    const rawWeekdays = Array.isArray(input.weekdays ?? input.dias_semana)
      ? (input.weekdays ?? input.dias_semana)
      : [];
    const weekdayValues = Array.from(
      rawWeekdays.length ? rawWeekdays : [start.getUTCDay()],
      (value: unknown) => Number(value),
    ).filter((value: number) => Number.isInteger(value) && value >= 0 && value <= 6);
    const weekdays: number[] = [...new Set<number>(weekdayValues)].sort((a: number, b: number) => a - b);
    if (!weekdays.length) {
      throw new SafeDataError(400, "Dias da semana inválidos.", "TASK_RECURRENCE_WEEKDAYS_INVALID");
    }
    for (let cursor = new Date(start); cursor.getTime() <= end.getTime(); cursor = addDaysUTC(cursor, 1)) {
      const dayOffset = Math.floor((cursor.getTime() - start.getTime()) / 86_400_000);
      const weekIndex = Math.floor(dayOffset / 7);
      if (weekIndex % interval === 0 && weekdays.includes(cursor.getUTCDay())) pushDate(cursor);
    }
  } else {
    const dayOfMonth = Number(input.day_of_month ?? input.dia_mes ?? start.getUTCDate());
    if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) {
      throw new SafeDataError(400, "Dia do mês inválido.", "TASK_RECURRENCE_MONTH_DAY_INVALID");
    }
    let monthIndex = start.getUTCFullYear() * 12 + start.getUTCMonth();
    const endMonthIndex = end.getUTCFullYear() * 12 + end.getUTCMonth();
    while (monthIndex <= endMonthIndex) {
      const year = Math.floor(monthIndex / 12);
      const month = monthIndex % 12;
      const day = Math.min(dayOfMonth, lastDayOfUTCMonth(year, month));
      const candidate = new Date(Date.UTC(year, month, day));
      if (candidate.getTime() >= start.getTime() && candidate.getTime() <= end.getTime()) pushDate(candidate);
      monthIndex += interval;
    }
  }

  if (!dates.length) {
    throw new SafeDataError(400, "A recorrência não gerou nenhuma data.", "TASK_RECURRENCE_EMPTY");
  }
  return {
    frequency,
    interval,
    startDate: dateOnlyUTC(start),
    endDate: dateOnlyUTC(end),
    dates,
  };
}

function recurringTaskBase(source: any) {
  const base = Object.fromEntries(
    RECURRING_TASK_CLONE_FIELDS
      .filter((field) => source?.[field] !== undefined)
      .map((field) => [field, source[field]]),
  );
  return {
    ...base,
    concluida: false,
    status: "pendente",
    data_conclusao: "",
    link_arquivo: "",
  };
}

function sameRecurringTaskOccurrence(record: any, source: any, date: string) {
  if (!record || record?.arquivado === true || String(record?.status || "") === "cancelada") return false;
  return String(record?.prazo || "").slice(0, 10) === date
    && String(record?.titulo || "").trim() === String(source?.titulo || "").trim()
    && String(record?.ciclo_mensal_id || "") === String(source?.ciclo_mensal_id || "")
    && String(record?.projeto_id || "") === String(source?.projeto_id || "")
    && String(record?.cliente_id || "") === String(source?.cliente_id || "")
    && String(record?.responsavel_id || "") === String(source?.responsavel_id || "");
}

const TIME_ENTRY_MAX_MINUTES = 24 * 60;
const TIME_ENTRY_INPUT_FIELDS = new Set(["tarefa_id", "data_referencia", "inicio_em", "fim_em", "observacao"]);

function normalizeTimeEntryInput(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new SafeDataError(400, "Apontamento de horas inválido.", "TIME_ENTRY_INVALID");
  }
  const input = raw as Record<string, unknown>;
  const forbidden = Object.keys(input).find((field) => !TIME_ENTRY_INPUT_FIELDS.has(field));
  if (forbidden) throw new SafeDataError(400, `Campo não permitido no apontamento: ${forbidden}.`, "TIME_ENTRY_FIELD_NOT_ALLOWED");

  const taskId = String(input.tarefa_id || "").trim();
  const referenceDate = String(input.data_referencia || "").trim();
  const startRaw = String(input.inicio_em || "").trim();
  const endRaw = String(input.fim_em || "").trim();
  const observation = String(input.observacao || "").trim();

  if (!/^[A-Za-z0-9_-]{1,120}$/.test(taskId)) {
    throw new SafeDataError(400, "Tarefa do apontamento inválida.", "TIME_ENTRY_TASK_INVALID");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(referenceDate)) {
    throw new SafeDataError(400, "Data do apontamento inválida.", "TIME_ENTRY_DATE_INVALID");
  }
  const parsedReferenceDate = new Date(`${referenceDate}T00:00:00.000Z`);
  if (!Number.isFinite(parsedReferenceDate.getTime()) || parsedReferenceDate.toISOString().slice(0, 10) !== referenceDate) {
    throw new SafeDataError(400, "Data do apontamento inválida.", "TIME_ENTRY_DATE_INVALID");
  }
  const startMs = Date.parse(startRaw);
  const endMs = Date.parse(endRaw);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    throw new SafeDataError(400, "Horário inicial ou final inválido.", "TIME_ENTRY_RANGE_INVALID");
  }
  const durationMinutes = Math.round((endMs - startMs) / 60_000);
  if (!Number.isInteger(durationMinutes) || durationMinutes <= 0 || durationMinutes > TIME_ENTRY_MAX_MINUTES) {
    throw new SafeDataError(400, "O período precisa ter duração maior que zero e no máximo 24 horas.", "TIME_ENTRY_DURATION_INVALID");
  }
  if (observation.length > 1000) {
    throw new SafeDataError(400, "A observação pode ter no máximo 1000 caracteres.", "TIME_ENTRY_OBSERVATION_TOO_LONG");
  }
  return {
    taskId,
    referenceDate,
    month: referenceDate.slice(0, 7),
    startRaw,
    endRaw,
    startMs,
    endMs,
    durationMinutes,
    observation,
  };
}

function canManageTimeEntry(profile: any, record: any) {
  return normalizeRole(profile?.papel) === "admin"
    || String(record?.usuario_acesso_id || "") === String(profile?.id || "");
}

function timeEntriesOverlap(existing: any, startMs: number, endMs: number) {
  if (!existing || existing?.arquivado === true) return false;
  const existingStart = Date.parse(String(existing?.inicio_em || ""));
  const existingEnd = Date.parse(String(existing?.fim_em || ""));
  if (!Number.isFinite(existingStart) || !Number.isFinite(existingEnd)) return false;
  return startMs < existingEnd && endMs > existingStart;
}

async function ensureProjectInternalCostExpense(entities: any, project: any, now: () => Date) {
  const cost = Number(project?.custo_interno || 0);
  if (project?.status !== "concluido" || !(cost > 0) || !project?.id) return null;
  const key = `custo-interno:projeto:${project.id}`;
  const existing = await entities.Financeiro.filter({ chave_idempotencia: key, empresa_id: String(project.empresa_id || "") }, "-created_date", 10);
  if (Array.isArray(existing) && existing.length > 0) return existing[0];
  const date = now().toISOString().slice(0, 10);
  return entities.Financeiro.create({
    empresa_id: String(project.empresa_id || ""),
    registro_financeiro: `Custo interno | ${String(project.nome_projeto || "Projeto")}`,
    tipo_movimento: "saida",
    natureza: "saida_avulsa",
    origem_lancamento: project.tipo_projeto === "servico_avulso" ? "servico_avulso" : "projeto",
    projeto_id: String(project.id),
    cliente_id: String(project.cliente_id || ""),
    contrato_id: String(project.contrato_id || ""),
    categoria: "Custo interno",
    favorecido: "Custo interno do serviço",
    descricao: `Custo interno fixo do serviço concluído: ${String(project.nome_projeto || "Projeto")}`,
    data_pagamento: date,
    data_vencimento: date,
    dias_para_vencer: 0,
    dre_classificacao: "custo_direto",
    saude_financeira: "em_dia",
    status_pagamento: "pago",
    total_previsto: cost,
    valor_mensal: cost,
    tipo_agendamento: "unica",
    chave_idempotencia: key,
    observacoes: "Lançamento automático do custo interno fixado no projeto após conclusão.",
  });
}

function notificationEventSnapshot(resource: string, record: any) {
  if (!record) return {};
  const fieldsByResource: Record<string, string[]> = {
    Tarefa: ["titulo", "tipo", "status", "prazo", "cliente_id", "ciclo_mensal_id", "projeto_id"],
    CicloMensal: ["status_do_ciclo", "saude_do_ciclo", "cliente_id", "contrato_id", "mes_referencia", "prazo_do_mes"],
    Projeto: ["nome_projeto", "status", "prazo", "data_inicio", "cliente_id", "contrato_id"],
    PecaConteudo: ["nome_peca", "tema_titulo", "status_da_peca", "cliente_id", "ciclo_mensal_id", "projeto_id"],
    Agenda: ["titulo", "tipo", "status", "data", "hora_inicio", "cliente_id", "ciclo_mensal_id", "projeto_id"],
  };
  const fields = fieldsByResource[resource] || ["cliente_id", "ciclo_mensal_id", "projeto_id"];
  return Object.fromEntries(fields
    .filter((field) => Object.prototype.hasOwnProperty.call(record, field))
    .map((field) => [field, record[field]]));
}

async function appendEvent(entities: any, input: {
  empresaId: string;
  resource: string;
  id: string;
  action: string;
  actor: string;
  commandId: string;
  origin: string;
  before?: any;
  after?: any;
}, now: () => Date) {
  const timestamp = now().toISOString();
  return entities.EventoSistema.create({
    empresa_id: input.empresaId,
    entidade: input.resource, registro_id: input.id, acao: input.action === "create" ? "create" : "update",
    dados_anteriores: JSON.stringify(notificationEventSnapshot(input.resource, input.before)),
    dados_posteriores: JSON.stringify({
      ...notificationEventSnapshot(input.resource, input.after),
      operacao: input.action, ator: input.actor, resultado: "sucesso", timestamp,
    }),
    usuario_id: input.actor, origem: input.origin, comando: `nextos_${input.action}_${input.resource}`,
    correlation_id: input.commandId, status_processamento: "nao_aplicavel",
    processado_pelo_agente: false, data_evento: timestamp,
  });
}

async function appendResponsibleEvent(entities: any, input: {
  empresaId: string;
  resource: string;
  id: string;
  before: any;
  after: any;
  actor: string;
}, now: () => Date) {
  if (!RESPONSIBLE_CONFIG[input.resource]) return null;
  const previousId = responsibleId(input.resource, input.before);
  const nextId = responsibleId(input.resource, input.after);
  if (!nextId || previousId === nextId) return null;
  const timestamp = now().toISOString();
  const action = previousId ? "responsible_changed" : "responsible_assigned";
  const metadata = {
    entity_type: input.resource,
    entity_id: input.id,
    previous_responsible_id: previousId,
    responsible_id: nextId,
    category: responsibleCategory(input.resource, input.after),
    actor: input.actor,
    timestamp,
  };
  return entities.EventoSistema.create({
    empresa_id: input.empresaId,
    entidade: input.resource,
    registro_id: input.id,
    acao: action,
    dados_anteriores: JSON.stringify({ previous_responsible_id: previousId }),
    dados_posteriores: JSON.stringify(metadata),
    usuario_id: input.actor,
    origem: "funcao_backend",
    comando: action,
    correlation_id: crypto.randomUUID(),
    status_processamento: "nao_aplicavel",
    processado_pelo_agente: false,
    data_evento: timestamp,
  });
}

async function appendResponsibleValidationEvent(entities: any, input: {
  empresaId: string;
  resource: string;
  id: string;
  actor: string;
  code: string;
  category?: string;
}, now: () => Date) {
  const timestamp = now().toISOString();
  const action = input.code === "RESPONSIBLE_INACTIVE" ? "responsible_inactive_detected" : "responsible_required";
  return entities.EventoSistema.create({
    empresa_id: input.empresaId,
    entidade: input.resource || "UsuarioAcesso",
    registro_id: input.id || input.actor,
    acao: action,
    dados_anteriores: "{}",
    dados_posteriores: JSON.stringify({
      entity_type: input.resource,
      entity_id: input.id,
      category: input.category || "",
      actor: input.actor,
      timestamp,
    }),
    usuario_id: input.actor,
    origem: "funcao_backend",
    comando: action,
    correlation_id: crypto.randomUUID(),
    status_processamento: "nao_aplicavel",
    processado_pelo_agente: false,
    data_evento: timestamp,
  });
}

async function appendDenied(entities: any, user: any, empresaId: string, operation: string, now: () => Date) {
  const timestamp = now().toISOString();
  return entities.EventoSistema.create({
    empresa_id: empresaId,
    entidade: "UsuarioAcesso", registro_id: actorIdentifier(user), acao: "permission_denied",
    dados_anteriores: "{}", dados_posteriores: JSON.stringify({ operacao: operation, ator: actorIdentifier(user), resultado: "negado", codigo: "FORBIDDEN", timestamp }),
    usuario_id: actorIdentifier(user), origem: "funcao_backend", comando: "nextosAuthorizedData",
    correlation_id: crypto.randomUUID(), status_processamento: "nao_aplicavel",
    processado_pelo_agente: false, data_evento: timestamp,
  });
}

export async function handleRequest(req: Request, deps: AuthorizedDataDependencies) {
  const base44 = deps.createClient(req);
  const now = deps.now || (() => new Date());
  let user: any = null;
  let operation = "";
  let body: any = null;
  let requestedResource = "";
  let access: any = null;
  let acquiredCriticalScope = "";
  try {
    user = await base44.auth.me();
    if (!user) throw new SafeDataError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHENTICATED");
    body = await req.json().catch(() => null);
    operation = String(body?.operation || "");
    if (!OPERATIONS.has(operation) || (operation === "reverse_financial" && deps.nativeFinancialReversal !== true)) throw new SafeDataError(400, "Operação não permitida.", "OPERATION_NOT_ALLOWED");
    const entities = base44.asServiceRole.entities;
    access = await resolveAccessProfile(user, entities, { now, allowBootstrap: true, touchLastAccess: false, empresaId: String(body?.empresaId || "") });
    if (!access.allowed || !access.rawProfile) throw new SafeDataError(403, "Acesso negado.", "FORBIDDEN");
    const profile = access.rawProfile;
    const empresaId = tenantId(profile);
    const criticalScope = criticalWriteScope(operation, body, empresaId);
    if (criticalScope) {
      if (criticalWriteScopes.has(criticalScope)) throw new SafeDataError(409, "Outra operação financeira ou comercial está em execução. Repita com a mesma referência.", "CRITICAL_WRITE_BUSY");
      criticalWriteScopes.add(criticalScope); acquiredCriticalScope = criticalScope;
    }

    if (operation === "get_mcp_access_context") {
      const plan = String(profile?.empresa_plano || "business").trim().toLowerCase();
      const mcpAllowed = planHasCapability(plan, "mcp");
      if (!mcpAllowed) throw new SafeDataError(403, "A integração com o ChatGPT está disponível a partir do plano Pro.", "MCP_PLAN_REQUIRED");
      return Response.json({ mcpAllowed: true, plan, empresaId });
    }

    if (["get_proposal_company_identity", "get_company_branding"].includes(operation)) {
      if (operation === "get_proposal_company_identity" && !canPerform(profile, "use_ai", "PropostaIA")) {
        throw new SafeDataError(403, "Acesso negado.", "FORBIDDEN");
      }
      const rows = await entities.AppConfig.filter({ config_key: COMPANY_CONFIG_KEY, empresa_id: empresaId }, "-updated_date", 10);
      const settings = checkedScopeRows(rows, { config_key: COMPANY_CONFIG_KEY, empresa_id: empresaId });
      if (settings.length > 1) {
        throw new SafeDataError(409, "Há configurações jurídicas duplicadas.", "DUPLICATE_COMPANY_SETTINGS");
      }
      const companyIdentity = settings[0]
        ? pick(settings[0], ["razao_social", "nome_fantasia", "cpf_cnpj", "logo_url", "email", "telefone", "endereco", "numero", "complemento", "bairro", "cidade", "uf", "cep"])
        : {};
      return Response.json(operation === "get_company_branding" ? { companyBranding: companyIdentity } : { companyIdentity });
    }

    if (operation === "list_time_entries") {
      requestedResource = "ApontamentoHora";
      if (!canPerform(profile, "read", "ApontamentoHora")) {
        throw new SafeDataError(403, "Acesso negado.", "FORBIDDEN");
      }
      const taskId = String(body?.taskId || "").trim();
      const month = String(body?.month || "").trim();
      if (taskId && !/^[A-Za-z0-9_-]{1,120}$/.test(taskId)) {
        throw new SafeDataError(400, "Filtro de tarefa inválido.", "TIME_ENTRY_TASK_INVALID");
      }
      if (month && !/^\d{4}-\d{2}$/.test(month)) {
        throw new SafeDataError(400, "Competência inválida.", "TIME_ENTRY_MONTH_INVALID");
      }
      if (taskId) {
        const task = requireTenantRecord(profile, await entities.Tarefa.get(taskId).catch(() => null));
        await requireProductionManageScope(entities, profile, "Tarefa", task);
      }
      const query: Record<string, unknown> = { empresa_id: empresaId };
      if (taskId) query.tarefa_id = taskId;
      if (month) query.competencia = month;
      if (normalizeRole(profile?.papel) !== "admin") {
        query.usuario_acesso_id = String(profile?.id || "");
      }
      const rows = await entities.ApontamentoHora.filter(query, "-inicio_em", 1000);
      const allRows = checkedScopeRows(rows, query);
      const activeRows = allRows.filter((record: any) => record?.arquivado !== true);
      return Response.json({
        records: activeRows.map((record: any) => projectRecord("ApontamentoHora", record, profile)),
        scope: { limit: 1000, potentiallyTruncated: allRows.length >= 1000 },
      });
    }

    if (operation === "save_time_entry") {
      requestedResource = "ApontamentoHora";
      const id = String(body?.id || "").trim();
      const action = id ? "update" : "create";
      if (!canPerform(profile, action, "ApontamentoHora")) {
        throw new SafeDataError(403, "Acesso negado.", "FORBIDDEN");
      }
      const input = normalizeTimeEntryInput(body?.data);
      const commandId = normalizeCommandId(body?.commandId);
      let current: any = null;
      if (id) {
        current = requireTenantRecord(profile, await entities.ApontamentoHora.get(id).catch(() => null));
        if (!canManageTimeEntry(profile, current)) {
          throw new SafeDataError(403, "Você só pode alterar seus próprios apontamentos.", "TIME_ENTRY_OWNER_FORBIDDEN");
        }
        if (current?.arquivado === true) {
          throw new SafeDataError(409, "O apontamento está arquivado e não pode ser alterado.", "TIME_ENTRY_ARCHIVED");
        }
        if (String(current?.tarefa_id || "") !== input.taskId) {
          throw new SafeDataError(400, "A tarefa do apontamento não pode ser trocada.", "TIME_ENTRY_TASK_IMMUTABLE");
        }
      } else {
        const duplicated = await entities.ApontamentoHora.filter(
          { empresa_id: empresaId, chave_idempotencia: commandId },
          "-created_date",
          5,
        );
        const existing = (Array.isArray(duplicated) ? duplicated : [])
          .find((record: any) => record?.arquivado !== true);
        if (existing) {
          if (!canManageTimeEntry(profile, existing)) {
            throw new SafeDataError(403, "Acesso negado.", "FORBIDDEN");
          }
          return Response.json({
            record: projectRecord("ApontamentoHora", existing, profile),
            auditRecorded: true,
            idempotentReplay: true,
            commandId,
          });
        }
      }

      const task = requireTenantRecord(profile, await entities.Tarefa.get(input.taskId).catch(() => null));
      if (task?.arquivado === true) {
        throw new SafeDataError(409, "A tarefa está arquivada e não aceita novos apontamentos.", "TIME_ENTRY_TASK_ARCHIVED");
      }
      await requireProductionManageScope(entities, profile, "Tarefa", task);

      const ownerAccessId = String(current?.usuario_acesso_id || profile?.id || "");
      if (!ownerAccessId) {
        throw new SafeDataError(403, "Usuário não vinculado ao apontamento.", "TIME_ENTRY_OWNER_REQUIRED");
      }
      const dayEntries = await entities.ApontamentoHora.filter(
        { empresa_id: empresaId, usuario_acesso_id: ownerAccessId, data_referencia: input.referenceDate },
        "-inicio_em",
        200,
      );
      if (Array.isArray(dayEntries) && dayEntries.length >= 200) {
        throw new SafeDataError(
          409,
          "Há apontamentos demais neste dia para confirmar sobreposição com segurança.",
          "TIME_ENTRY_DAY_LIMIT",
        );
      }
      const overlapping = (Array.isArray(dayEntries) ? dayEntries : []).some((record: any) => (
        String(record?.id || "") !== id && timeEntriesOverlap(record, input.startMs, input.endMs)
      ));
      if (overlapping) {
        throw new SafeDataError(
          409,
          "Este período se sobrepõe a outro apontamento do mesmo usuário.",
          "TIME_ENTRY_OVERLAP",
        );
      }

      const payload = {
        empresa_id: empresaId,
        tarefa_id: String(task.id),
        projeto_id: String(task.projeto_id || ""),
        ciclo_mensal_id: String(task.ciclo_mensal_id || ""),
        cliente_id: String(task.cliente_id || ""),
        usuario_acesso_id: ownerAccessId,
        usuario_id: String(current?.usuario_id || profile?.user_id || user?.id || ""),
        usuario_nome_snapshot: String(
          current?.usuario_nome_snapshot
          || profile?.nome
          || user?.full_name
          || user?.email
          || "Usuário",
        ),
        data_referencia: input.referenceDate,
        competencia: input.month,
        inicio_em: input.startRaw,
        fim_em: input.endRaw,
        duracao_minutos: input.durationMinutes,
        observacao: input.observation,
        chave_idempotencia: String(current?.chave_idempotencia || commandId),
        origem: String(current?.origem || "manual"),
      };

      const record = id
        ? await entities.ApontamentoHora.update(id, payload)
        : await entities.ApontamentoHora.create(payload);
      let auditRecorded = true;
      try {
        await appendEvent(entities, {
          empresaId,
          resource: "ApontamentoHora",
          id: String(record.id),
          action,
          actor: actorIdentifier(user),
          commandId,
          origin: "usuario",
        }, now);
      } catch {
        auditRecorded = false;
        deps.log?.({ function: "nextosAuthorizedData", code: "TIME_ENTRY_AUDIT_FAILED", resource: "ApontamentoHora" });
      }
      return Response.json({
        record: projectRecord("ApontamentoHora", record, profile),
        auditRecorded,
        idempotentReplay: false,
        commandId,
      });
    }

    if (operation === "archive_time_entry") {
      requestedResource = "ApontamentoHora";
      if (!canPerform(profile, "archive", "ApontamentoHora")) {
        throw new SafeDataError(403, "Acesso negado.", "FORBIDDEN");
      }
      const id = String(body?.id || "").trim();
      if (!/^[A-Za-z0-9_-]{1,120}$/.test(id)) {
        throw new SafeDataError(400, "Apontamento inválido.", "TIME_ENTRY_ID_INVALID");
      }
      const current = requireTenantRecord(profile, await entities.ApontamentoHora.get(id).catch(() => null));
      if (!canManageTimeEntry(profile, current)) {
        throw new SafeDataError(403, "Você só pode arquivar seus próprios apontamentos.", "TIME_ENTRY_OWNER_FORBIDDEN");
      }
      if (current?.arquivado === true) {
        return Response.json({
          record: projectRecord("ApontamentoHora", current, profile),
          auditRecorded: true,
          idempotentReplay: true,
        });
      }
      const reason = String(body?.reason || "Apontamento removido pelo usuário.").trim().slice(0, 500);
      const record = await entities.ApontamentoHora.update(id, {
        arquivado: true,
        arquivado_em: now().toISOString(),
        arquivado_por: actorIdentifier(user),
        motivo_arquivamento: reason,
      });
      let auditRecorded = true;
      try {
        await appendEvent(entities, {
          empresaId,
          resource: "ApontamentoHora",
          id,
          action: "delete",
          actor: actorIdentifier(user),
          commandId: normalizeCommandId(body?.commandId),
          origin: "usuario",
        }, now);
      } catch {
        auditRecorded = false;
        deps.log?.({ function: "nextosAuthorizedData", code: "TIME_ENTRY_ARCHIVE_AUDIT_FAILED", resource: "ApontamentoHora" });
      }
      return Response.json({
        record: projectRecord("ApontamentoHora", record, profile),
        auditRecorded,
        idempotentReplay: false,
      });
    }

    if (operation === "commit_financial_split") {
      requestedResource = "SimulacaoDivisao";
      if (!canPerform(profile, "update", "SimulacaoDivisao") || !canPerform(profile, "create", "Financeiro")) {
        throw new SafeDataError(403, "Acesso negado.", "FORBIDDEN");
      }
      const id = String(body?.id || "").trim();
      if (!id) throw new SafeDataError(400, "Selecione uma simulação salva.", "SPLIT_ID_REQUIRED");
      const simulation = requireTenantRecord(profile, await entities.SimulacaoDivisao.get(id).catch(() => null));
      if (simulation.arquivado === true) throw new SafeDataError(409, "Simulação arquivada.", "SPLIT_ARCHIVED");
      if (simulation.status === "lancada") {
        return Response.json({ simulation: projectRecord("SimulacaoDivisao", simulation, profile), ids: simulation.financeiro_ids || [], alreadyLaunched: true });
      }
      await requireSplitContext(entities, profile, simulation);
      const calculation = validatedFinancialSplit(simulation, true);
      const paidLines = calculation.linhas.filter((line: any) => line.valor >= 0.01);
      if (!paidLines.length) throw new SafeDataError(400, "Inclua ao menos uma função com pagamento.", "SPLIT_EMPTY_PAYMENT");
      const alreadyCreated = new Set<string>((simulation.financeiro_ids || []).map(String));
      try {
        for (const line of paidLines) {
          const key = `simulacao-divisao:${id}:${line.id}`;
          const matches = await entities.Financeiro.filter({ empresa_id: empresaId, chave_idempotencia: key }, "-created_date", 5);
          let payable = Array.isArray(matches) ? matches[0] : null;
          if (!payable) {
            payable = await entities.Financeiro.create({
              empresa_id: empresaId,
              registro_financeiro: `DIVISÃO | ${simulation.titulo} | ${line.cargo}`,
              tipo_movimento: "saida", natureza: "conta_pagar",
              origem_lancamento: simulation.ciclo_mensal_id ? "ciclo" : simulation.projeto_id ? "projeto" : "manual",
              ciclo_mensal_id: simulation.ciclo_mensal_id || "",
              projeto_id: simulation.projeto_id || "",
              cliente_id: simulation.cliente_id || "",
              contrato_id: simulation.contrato_id || "",
              categoria: "Equipe / " + line.cargo,
              favorecido: String(line.profissional).trim(),
              descricao: `Remuneração ${line.cargo} — ${simulation.titulo}`,
              observacoes: `Simulação ${id}. ${line.percentual}% do valor bruto do contrato. Reserva e impostos são estimativas, não pagamentos.`,
              total_previsto: line.valor, saldo_aberto: line.valor, total_baixado: 0,
              tipo_agendamento: "unica", data_vencimento: simulation.data_vencimento,
              dre_classificacao: "custo_direto", status_pagamento: "pendente", saude_financeira: "em_dia",
              chave_idempotencia: key,
              lancado_por_id: String(profile.id || actorIdentifier(user)),
              lancado_por_nome: String(profile.nome || user.full_name || user.email || "Usuário"),
            });
            try {
              await appendEvent(entities, { empresaId, resource: "Financeiro", id: String(payable.id),
                action: "create", actor: actorIdentifier(user), commandId: key, origin: "usuario" }, now);
            } catch {
              deps.log?.({ function: "nextosAuthorizedData", code: "SPLIT_FINANCE_AUDIT_FAILED", resource: "Financeiro" });
            }
          }
          alreadyCreated.add(String(payable.id));
        }
        const updated = await entities.SimulacaoDivisao.update(id, {
          status: "lancada", financeiro_ids: [...alreadyCreated], atualizado_em: now().toISOString(),
        });
        await appendEvent(entities, { empresaId, resource: "SimulacaoDivisao", id,
          action: "update", actor: actorIdentifier(user), commandId: `lancar-simulacao-${id}`, origin: "usuario" }, now)
          .catch(() => deps.log?.({ function: "nextosAuthorizedData", code: "SPLIT_AUDIT_FAILED" }));
        return Response.json({ simulation: projectRecord("SimulacaoDivisao", updated, profile), ids: [...alreadyCreated], alreadyLaunched: false });
      } catch {
        await entities.SimulacaoDivisao.update(id, {
          status: "parcial", financeiro_ids: [...alreadyCreated], atualizado_em: now().toISOString(),
        }).catch(() => null);
        throw new SafeDataError(409, "Alguns lançamentos podem ter sido criados. Abra a simulação e tente gerar novamente; o sistema reutilizará os registros existentes.", "SPLIT_PARTIAL_LAUNCH");
      }
    }

    if (operation === "list_resources") {
      if (!Array.isArray(body?.resources) || body.resources.length === 0 || body.resources.length > 10) {
        throw new SafeDataError(400, "Lista de recursos inválida.", "INVALID_RESOURCES");
      }
      const resources = [...new Set<ResourceName>(body.resources.map((resource: unknown) => requireResource(resource)))];
      const allowPartial = body?.allow_partial === true;
      const filters = body?.filters || {};
      if (!filters || typeof filters !== "object" || Array.isArray(filters)) {
        throw new SafeDataError(400, "Filtro operacional invalido.", "INVALID_OPERATIONAL_FILTER");
      }
      for (const [resource, filter] of Object.entries(filters)) {
        if (!resources.includes(resource as ResourceName)
          || !["Tarefa", "PecaConteudo", "Agenda", "RoteiroGeracao"].includes(resource)
          || !filter || typeof filter !== "object" || Array.isArray(filter)
          || Object.keys(filter).length !== 1
          || typeof (filter as any).ciclo_mensal_id !== "string"
          || !/^[a-zA-Z0-9_-]{1,100}$/.test((filter as any).ciclo_mensal_id)) {
          throw new SafeDataError(400, "Filtro operacional invalido.", "INVALID_OPERATIONAL_FILTER");
        }
      }
      if (!allowPartial) for (const resource of resources) requireRead(profile, resource);
      const errors: Record<string, { status: number; code: string; message: string }> = {};
      // Uma requisicao de ate 10 recursos nao deve saturar o limite do SDK.
      const read = createAuthorizedReadLimiter(2);
      const entries = await Promise.all(resources.map(async (resource) => {
        try {
          requireRead(profile, resource);
          const sort = String(body?.sort?.[resource] || "-created_date");
          // Escopo validado antes de consultar: a empresa vem exclusivamente
          // da autorizacao, nunca do navegador.
          const scopedCycleId = (filters[resource] as any)?.ciclo_mensal_id;
          const query = scopedCycleId ? { empresa_id: empresaId, ciclo_mensal_id: scopedCycleId } : { empresa_id: empresaId };
          const rows = OWNED_READ_RESOURCES.has(resource)
            ? await listVisibleAIResource(entities, resource, user, empresaId, sort, read)
            : await read(() => entities[resource].filter(query, sort, 500));
          const checkedRows = checkedScopeRows(rows, query);
          const scopedRows = resource === "Financeiro" ? visibleFinancialRows(profile, checkedRows) : checkedRows;
          // Nao permitir que um lote cortado em 500 registros seja interpretado
          // como um ciclo completo para efeitos de automacao ou aprovacao.
          if (scopedCycleId && checkedRows.length >= 500) {
            throw new SafeDataError(409, "O ciclo possui muitos registros para esta consulta. Consulte o historico completo.", "OPERATIONAL_SCOPE_LIMIT");
          }
          return [resource, scopedRows.map((record: any) => projectRecord(resource, record, profile))] as const;
        } catch (caught) {
          if (!allowPartial) throw caught;
          // Preservar o 429 real: mascarar como 503 provoca retentativas
          // mais rapidas do cliente e pode prolongar o bloqueio da plataforma.
          const transportFailure = authorizedReadFailure(caught);
          const error = caught instanceof SafeDataError
            ? caught : transportFailure
              ? new SafeDataError(transportFailure.status, transportFailure.message, transportFailure.code)
              : new SafeDataError(503, "Não foi possível carregar estes dados. Tente novamente.", "RESOURCE_READ_FAILED");
          errors[resource] = { status: error.status, code: error.code, message: error.message };
          deps.log?.({ function: "nextosAuthorizedData", status: error.status, code: error.code });
          return null;
        }
      }));
      if (Object.values(errors).some((error) => error.status === 403)) {
        await appendDenied(entities, user, empresaId, operation, now).catch(() => undefined);
      }
      return Response.json({ resources: Object.fromEntries(entries.filter((entry) => entry !== null)), ...(allowPartial ? { errors } : {}) });
    }

    if (operation === "list_financial_settlements") {
      requestedResource = "Financeiro";
      requireRead(profile, "Financeiro");
      const sourceId = String(body?.id || "").trim();
      if (!sourceId) throw new SafeDataError(400, "Conta financeira não informada.", "FINANCIAL_SOURCE_REQUIRED");
      const source = await entities.Financeiro.get(sourceId).catch(() => null);
      requireTenantRecord(profile, source);
      requireFinancialRecordVisible(profile, source);
      if (!["conta_receber", "conta_pagar"].includes(String(source?.natureza || ""))) {
        throw new SafeDataError(400, "A origem informada não é uma conta a receber ou a pagar.", "INVALID_FINANCIAL_SOURCE");
      }
      const rows = await entities.Financeiro.filter({ financeiro_origem_id: sourceId, empresa_id: empresaId }, "created_date", 500);
      const settlements = checkedScopeRows(rows, { financeiro_origem_id: sourceId, empresa_id: empresaId }, 500)
        .filter((item: any) => ["parcial", "total", "estorno"].includes(String(item.baixa_tipo || "")))
        .map((item: any) => pick(item, [
          "id", "financeiro_origem_id", "baixa_id", "baixa_tipo", "baixa_estorno_de_id",
          "total_previsto", "data_pagamento", "metodo_pagamento", "comprovante_url",
          "observacoes", "status_pagamento", "created_date", "updated_date", "arquivado",
        ]));
      return Response.json({ settlements });
    }

    if (operation === "list_related_records") {
      const resource = requireResource(body?.resource);
      requestedResource = resource;
      requireRead(profile, resource);
      const field = String(body?.field || "").trim();
      if (!(RELATED_FILTERS[resource] || []).includes(field)) {
        throw new SafeDataError(400, "Filtro relacionado não permitido.", "RELATED_FILTER_NOT_ALLOWED");
      }
      const value = String(body?.value || "").trim();
      if (!value) throw new SafeDataError(400, "Valor relacionado não informado.", "RELATED_VALUE_REQUIRED");
      const sort = String(body?.sort || "-created_date");
      const rows = await entities[resource].filter({ [field]: value, empresa_id: empresaId }, sort, 500);
      const checkedRows = checkedScopeRows(rows, { [field]: value, empresa_id: empresaId });
      let records = resource === "Financeiro" ? visibleFinancialRows(profile, checkedRows) : checkedRows;
      if (OWNED_READ_RESOURCES.has(resource)) {
        const conversations = new Map<string, Promise<any>>();
        const read = createAuthorizedReadLimiter(2);
        const visibility = await Promise.all(records.map(async (record: any) => ({
          record,
          visible: await read(() => canReadSharedAIRecord(entities, resource, user, empresaId, record, conversations)),
        })));
        records = visibility.filter((item) => item.visible).map((item) => item.record);
      }
      if (checkedRows.length >= 500) {
        throw new SafeDataError(
          409,
          "A operação foi bloqueada porque o conjunto relacionado atingiu o limite seguro de leitura.",
          "RELATED_SCOPE_LIMIT",
        );
      }
      return Response.json({ records: records.map((record: any) => projectRecord(resource, record, profile)) });
    }

    if (operation === "create_recurring_tasks") {
      requestedResource = "Tarefa";
      if (!canPerform(profile, "create", "Tarefa")) {
        throw new SafeDataError(403, "Acesso negado.", "FORBIDDEN");
      }

      const sourceTaskId = String(body?.sourceTaskId || body?.id || "").trim();
      if (!sourceTaskId) {
        throw new SafeDataError(400, "Tarefa-base não informada.", "TASK_RECURRENCE_SOURCE_REQUIRED");
      }
      const sourceTask = await entities.Tarefa.get(sourceTaskId).catch(() => null);
      requireTenantRecord(profile, sourceTask);
      if (sourceTask?.arquivado === true || String(sourceTask?.status || "") === "cancelada") {
        throw new SafeDataError(409, "A tarefa-base está encerrada e não pode originar uma recorrência.", "TASK_RECURRENCE_SOURCE_CLOSED");
      }
      await requireProductionManageScope(entities, profile, "Tarefa", sourceTask);

      if (hasText(sourceTask?.peca_conteudo_id) || RECURRING_TASK_BLOCKED_TYPES.has(String(sourceTask?.tipo || ""))) {
        throw new SafeDataError(
          409,
          "Esta tarefa pertence a um fluxo operacional controlado e não pode ser repetida automaticamente. Crie uma tarefa operacional independente para a recorrência.",
          "TASK_RECURRENCE_WORKFLOW_BLOCKED",
        );
      }

      const recurrence = buildRecurringTaskDates(body?.data ?? body?.recurrence);
      const commandId = normalizeCommandId(body?.commandId);
      const commandOrigin = normalizeCommandOrigin(body?.origin);

      const previousEvents = typeof entities.EventoSistema?.filter === "function"
        ? await entities.EventoSistema.filter(
            { empresa_id: empresaId, correlation_id: commandId },
            "-data_evento",
            RECURRING_TASK_MAX_OCCURRENCES + 10,
          ).catch(() => [])
        : [];
      const previousTaskIds = [...new Set(
        (Array.isArray(previousEvents) ? previousEvents : [])
          .filter((event: any) => (
            String(event?.entidade || "") === "Tarefa"
            && String(event?.comando || "") === "nextos_create_Tarefa"
            && hasText(event?.registro_id)
          ))
          .map((event: any) => String(event.registro_id)),
      )];
      const replayDetected = previousTaskIds.length > 0;

      const scopeQuery = hasText(sourceTask?.ciclo_mensal_id)
        ? { empresa_id: empresaId, ciclo_mensal_id: String(sourceTask.ciclo_mensal_id) }
        : hasText(sourceTask?.projeto_id)
          ? { empresa_id: empresaId, projeto_id: String(sourceTask.projeto_id) }
          : hasText(sourceTask?.cliente_id)
            ? { empresa_id: empresaId, cliente_id: String(sourceTask.cliente_id) }
            : { empresa_id: empresaId };
      // Esta leitura é a barreira real contra duplicidade. Falha de rede precisa
      // interromper a operação; nunca pode ser convertida em lista vazia.
      const existingRaw = await entities.Tarefa.filter(scopeQuery, "-created_date", 1000);
      const existingTasks = Array.isArray(existingRaw) ? existingRaw : [];
      if (existingTasks.length >= 1000) {
        throw new SafeDataError(
          409,
          "Há muitas tarefas neste escopo para confirmar a recorrência sem risco de duplicidade. Refine a tarefa para um cliente, projeto ou ciclo menor.",
          "TASK_RECURRENCE_SCOPE_LIMIT",
        );
      }
      const matchingExisting = existingTasks.filter((record: any) => (
        recurrence.dates.some((date) => sameRecurringTaskOccurrence(record, sourceTask, date))
      ));
      const missingDates = recurrence.dates.filter((date) => (
        !matchingExisting.some((record: any) => sameRecurringTaskOccurrence(record, sourceTask, date))
      ));

      if (!missingDates.length) {
        return Response.json({
          records: matchingExisting.map((record: any) => projectRecord("Tarefa", record, profile)),
          summary: {
            requested: recurrence.dates.length,
            created: 0,
            skipped: recurrence.dates.length,
            frequency: recurrence.frequency,
            interval: recurrence.interval,
            startDate: recurrence.startDate,
            endDate: recurrence.endDate,
          },
          auditRecorded: true,
          commandId,
          idempotentReplay: replayDetected,
        });
      }

      let baseData: Record<string, any> = {
        ...normalizePayload(
          "Tarefa",
          { ...recurringTaskBase(sourceTask), prazo: missingDates[0] },
          profile,
          "create",
        ),
        empresa_id: empresaId,
      };
      requireCreateFields("Tarefa", baseData);
      await requireTenantReferences(entities, profile, baseData);
      baseData = await normalizeResponsible(entities, "Tarefa", "create", baseData, null);
      await requireProductionManageScope(entities, profile, "Tarefa", baseData);

      const createdRecords: any[] = [];
      try {
        for (const date of missingDates) {
          const created = await entities.Tarefa.create({
            ...baseData,
            prazo: date,
            concluida: false,
            status: "pendente",
            data_conclusao: "",
            link_arquivo: "",
          });
          createdRecords.push(created);
        }
      } catch (error) {
        for (const created of createdRecords) {
          await entities.Tarefa.delete(String(created?.id || "")).catch(() => undefined);
        }
        throw error;
      }

      let auditRecorded = true;
      for (const created of createdRecords) {
        try {
          await Promise.all([
            appendEvent(entities, {
              empresaId,
              resource: "Tarefa",
              id: String(created.id),
              action: "create",
              actor: actorIdentifier(user),
              commandId,
              origin: commandOrigin,
            }, now),
            appendResponsibleEvent(entities, {
              empresaId,
              resource: "Tarefa",
              id: String(created.id),
              before: null,
              after: created,
              actor: actorIdentifier(user),
            }, now),
          ]);
        } catch {
          auditRecorded = false;
          deps.log?.({
            function: "nextosAuthorizedData",
            status: 200,
            code: "RECURRING_TASK_AUDIT_WRITE_FAILED",
            taskId: String(created?.id || ""),
          });
        }
      }

      return Response.json({
        records: createdRecords.map((record: any) => projectRecord("Tarefa", record, profile)),
        summary: {
          requested: recurrence.dates.length,
          created: createdRecords.length,
          skipped: recurrence.dates.length - createdRecords.length,
          frequency: recurrence.frequency,
          interval: recurrence.interval,
          startDate: recurrence.startDate,
          endDate: recurrence.endDate,
        },
        auditRecorded,
        commandId,
        idempotentReplay: replayDetected,
      });
    }

    if (operation === "reconcile_contract_financial") {
      requestedResource = "Financeiro";
      // A reconciliação é um efeito controlado da edição contratual. Ela não amplia
      // acesso ao Financeiro: o usuário só pode substituir o cronograma derivado
      // do próprio contrato quando já tem permissão para editar esse contrato.
      if (!canPerform(profile, "update", "Contrato")) {
        throw new SafeDataError(403, "Acesso negado.", "FORBIDDEN");
      }

      const contractId = String(body?.contractId || body?.contract_id || "").trim();
      if (!contractId) throw new SafeDataError(400, "Contrato não informado.", "CONTRACT_REQUIRED");
      const contract = await entities.Contrato.get(contractId).catch(() => null);
      requireTenantRecord(profile, contract);

      const manualMode = body?.manual === true;
      const installments = manualMode
        ? []
        : normalizeContractScheduleInstallments(body?.installments, profile, contract, empresaId);
      if (!manualMode && contract.condicoes_pagamento === "Pagamento integral no vencimento ao final do contrato." && (contract.tipo_valor !== "total" || Number(contract.numero_parcelas) !== 1 || !contract.data_fim || String(contract.data_fim) < String(contract.data_inicio) || installments.length !== 1 || installments[0].data_vencimento !== contract.data_fim)) throw new SafeDataError(409, "O vencimento pós-pago deve corresponder à data final registrada no contrato.", "CONTRACT_POSTPAID_DATE_MISMATCH");
      const expectedTotal = expectedContractScheduleTotal(contract);
      const requestedTotal = manualMode
        ? expectedTotal
        : roundFinancialAmount(installments.reduce(
            (sum: number, item: any) => sum + Number(item?.total_previsto || 0),
            0,
          ));
      if (expectedTotal === null || (!manualMode && Math.abs(Number(requestedTotal) - expectedTotal) > 0.009)) {
        throw new SafeDataError(
          409,
          "O cronograma não fecha com o valor registrado no contrato.",
          "CONTRACT_FINANCIAL_TOTAL_MISMATCH",
        );
      }

      const existingRaw = await entities.Financeiro.filter(
        { contrato_id: contractId, empresa_id: empresaId },
        "created_date",
        500,
      );
      if (!Array.isArray(existingRaw)) throw new SafeDataError(503, "Não foi possível confirmar as cobranças existentes.", "CONTRACT_FINANCIAL_HISTORY_INCOMPLETE");
      const existingRows = existingRaw.filter((item: any) => String(item.empresa_id || "") === empresaId && String(item.contrato_id || "") === contractId);
      if (existingRaw.length >= 500) {
        throw new SafeDataError(
          409,
          "O contrato possui muitos lançamentos para uma substituição automática segura.",
          "CONTRACT_FINANCIAL_SCOPE_LIMIT",
        );
      }
      const scheduleSources = existingRows.filter((item: any) => isContractScheduleSource(item, contractId));
      if (scheduleSources.some((item: any) => item.cliente_id && String(item.cliente_id) !== String(contract.cliente_id || ""))) throw new SafeDataError(409, "O cronograma contém cobranças de outro cliente. Concilie os vínculos.", "OPERATIONAL_LINK_MISMATCH");
      const sourceStates = await Promise.all(scheduleSources.map(async (source: any) => ({
        source,
        ...(await settlementStateForContractSource(entities, source, empresaId)),
      })));
      const settledAmount = roundFinancialAmount(sourceStates.reduce(
        (sum: number, item: any) => sum + Number(item.settled || 0),
        0,
      ));
      if (settledAmount - expectedTotal > 0.009) {
        throw new SafeDataError(
          409,
          "O valor já recebido é maior que o novo total do contrato. Revise o contrato antes de substituir as cobranças.",
          "CONTRACT_FINANCIAL_SETTLED_EXCEEDS_TOTAL",
        );
      }

      const targetSchedule = manualMode ? [] : remainingScheduleAfterSettlements(installments, settledAmount);
      const settledSources = sourceStates.filter((item: any) => item.settled > 0.009);
      const historyOnlySources = sourceStates.filter((item: any) => item.settled <= 0.009 && item.hasHistory === true);
      const disposableSources = sourceStates
        .filter((item: any) => item.settled <= 0.009 && item.hasHistory !== true)
        .map((item: any) => item.source);
      const keptSourceIds = new Set<string>();
      const matchedTargetIndexes = new Set<number>();

      for (const source of disposableSources) {
        const targetIndex = targetSchedule.findIndex((target: any, index: number) => (
          !matchedTargetIndexes.has(index) && sameOpenContractInstallment(source, target)
        ));
        if (targetIndex >= 0) {
          keptSourceIds.add(String(source.id));
          matchedTargetIndexes.add(targetIndex);
        }
      }

      const staleSources = disposableSources.filter((source: any) => !keptSourceIds.has(String(source.id)));
      const missingTargets = targetSchedule.filter((_: any, index: number) => !matchedTargetIndexes.has(index));
      const commandId = String(
        body?.commandId
          || `contract-financial-${contractId}-${now().getTime()}`,
      ).slice(0, 120);
      const actor = actorIdentifier(user);
      const createdRows: any[] = [];
      const partialSnapshots: any[] = [];
      const historySnapshots: any[] = [];
      const deletedSnapshots: any[] = [];

      try {
        for (const target of missingTargets) {
          const today = now().toISOString().slice(0, 10);
          const state = financialSettlementStateServer(target, 0, today);
          const payload = {
            ...target,
            empresa_id: empresaId,
            status_pagamento: state.status,
            saude_financeira: state.health,
            dias_para_vencer: state.days,
            total_baixado: 0,
            saldo_aberto: state.balance,
            lancado_por_id: String(profile?.id || actor),
            lancado_por_nome: String(profile?.nome || user?.full_name || user?.email || "Usuário"),
          };
          await requireTenantReferences(entities, profile, payload);
          const created = await entities.Financeiro.create(payload);
          createdRows.push(created);
          await appendEvent(entities, {
            empresaId,
            resource: "Financeiro",
            id: String(created.id),
            action: "create",
            actor,
            commandId: `${commandId}:create:${String(created.id)}`.slice(0, 120),
            origin: normalizeCommandOrigin(body?.origin),
          }, now).catch(() => undefined);
        }

        for (const item of settledSources) {
          const source = item.source;
          const sourceTotal = Math.max(0, roundFinancialAmount(source?.total_previsto));
          if (item.settled >= sourceTotal - 0.009) continue;

          partialSnapshots.push({ ...source });
          const paidOnly = scaleInstallmentToTotal(source, item.settled);
          const currentNotes = String(source?.observacoes || "");
          const marker = "[CRONOGRAMA_RECONCILIADO]";
          const note = "O saldo em aberto foi transferido para o novo cronograma do contrato.";
          const updatedNotes = currentNotes.includes(marker)
            ? currentNotes
            : `${currentNotes}${currentNotes ? "\n" : ""}${marker} ${note}`;
          await entities.Financeiro.update(String(source.id), {
            total_previsto: item.settled,
            valor_mensal: paidOnly.valor_mensal,
            verba_anuncio: paidOnly.verba_anuncio,
            total_baixado: item.settled,
            saldo_aberto: 0,
            status_pagamento: "pago",
            saude_financeira: "em_dia",
            dias_para_vencer: 0,
            observacoes: updatedNotes,
          });
          await appendEvent(entities, {
            empresaId,
            resource: "Financeiro",
            id: String(source.id),
            action: "update",
            actor,
            commandId: `${commandId}:preserve:${String(source.id)}`.slice(0, 120),
            origin: normalizeCommandOrigin(body?.origin),
          }, now).catch(() => undefined);
        }

        for (const item of historyOnlySources) {
          const source = item.source;
          historySnapshots.push({ ...source });
          const currentNotes = String(source?.observacoes || "");
          const marker = "[CRONOGRAMA_RECONCILIADO_HISTORICO]";
          const updatedNotes = currentNotes.includes(marker)
            ? currentNotes
            : `${currentNotes}${currentNotes ? "\n" : ""}${marker} A cobrança antiga foi encerrada porque o contrato recebeu um novo cronograma; o histórico de baixa/estorno foi preservado.`;
          await entities.Financeiro.update(String(source.id), {
            status_pagamento: "cancelado",
            saldo_aberto: 0,
            saude_financeira: "em_dia",
            dias_para_vencer: 0,
            observacoes: updatedNotes,
          });
          await appendEvent(entities, {
            empresaId,
            resource: "Financeiro",
            id: String(source.id),
            action: "update",
            actor,
            commandId: `${commandId}:history:${String(source.id)}`.slice(0, 120),
            origin: normalizeCommandOrigin(body?.origin),
          }, now).catch(() => undefined);
        }

        for (const source of staleSources) {
          deletedSnapshots.push({ ...source });
          await entities.Financeiro.delete(String(source.id));
          await appendEvent(entities, {
            empresaId,
            resource: "Financeiro",
            id: String(source.id),
            action: "delete",
            actor,
            commandId: `${commandId}:delete:${String(source.id)}`.slice(0, 120),
            origin: normalizeCommandOrigin(body?.origin),
          }, now).catch(() => undefined);
        }
      } catch (error) {
        for (const created of createdRows) {
          await entities.Financeiro.delete(String(created?.id || "")).catch(() => undefined);
        }
        for (const snapshot of [...partialSnapshots, ...historySnapshots]) {
          const restore = Object.fromEntries(
            WRITE_FIELDS.Financeiro
              .filter((field) => snapshot[field] !== undefined)
              .map((field) => [field, snapshot[field]]),
          );
          await entities.Financeiro.update(String(snapshot.id), restore).catch(() => undefined);
        }
        for (const snapshot of deletedSnapshots) {
          const restore = Object.fromEntries(
            WRITE_FIELDS.Financeiro
              .filter((field) => snapshot[field] !== undefined)
              .map((field) => [field, snapshot[field]]),
          );
          await entities.Financeiro.create({
            ...restore,
            empresa_id: empresaId,
            lancado_por_id: String(snapshot?.lancado_por_id || profile?.id || actor),
            lancado_por_nome: String(snapshot?.lancado_por_nome || profile?.nome || user?.full_name || user?.email || "Usuário"),
          }).catch(() => undefined);
        }
        throw error;
      }

      const remainingAmount = manualMode
        ? roundFinancialAmount(Math.max(0, expectedTotal - settledAmount))
        : roundFinancialAmount(targetSchedule.reduce(
            (sum: number, item: any) => sum + Number(item?.total_previsto || 0),
            0,
          ));
      return Response.json({
        reconciled: true,
        contractId,
        summary: {
          expectedTotal,
          settledAmount,
          remainingAmount,
          preservedPaid: settledSources.length,
          preservedHistorical: historyOnlySources.length,
          closedPartial: partialSnapshots.length,
          kept: keptSourceIds.size,
          deleted: staleSources.length,
          created: createdRows.length,
          manualRequired: manualMode,
        },
      });
    }

    if (operation === "reverse_financial") {
      requestedResource = "Financeiro";
      // The legacy host is deliberately not opted in: this operation requires
      // an outer transaction that atomically confirms movement, source and receipt.
      if (deps.nativeFinancialReversal !== true) throw new SafeDataError(400, "Operação não permitida.", "OPERATION_NOT_ALLOWED");
      if (!canPerform(profile, "update", "Financeiro")) throw new SafeDataError(403, "Acesso negado.", "FORBIDDEN");
      const sourceId = String(body?.id || "").trim();
      const targetId = String(body?.data?.movementId || "").trim();
      const referenceDate = String(body?.data?.data_estorno || "");
      if (!sourceId || !targetId || !/^\d{4}-\d{2}-\d{2}$/.test(referenceDate)) throw new SafeDataError(400, "Informe a conta, baixa e data do estorno.", "FINANCIAL_REVERSAL_INVALID");
      const parsed = new Date(referenceDate + "T12:00:00Z");
      if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== referenceDate) throw new SafeDataError(400, "Data inválida.", "FINANCIAL_REVERSAL_INVALID");
      const commandId = normalizeCommandId(body?.commandId);
      const source = requireTenantRecord(profile, await entities.Financeiro.get(sourceId));
      requireFinancialRecordVisible(profile, source);
      if (!["conta_receber", "conta_pagar"].includes(String(source?.natureza || "")) || source.arquivado === true || source.status_pagamento === "cancelado")
        throw new SafeDataError(409, "Conta não disponível para estorno.", "FINANCIAL_SETTLEMENT_SOURCE_CLOSED");
      const readHistory = async () => {
        const rows = await entities.Financeiro.filter({ financeiro_origem_id: sourceId, empresa_id: empresaId }, "created_date", 500);
        if (!Array.isArray(rows) || rows.length >= 500) throw new SafeDataError(409, "Histórico incompleto.", "FINANCIAL_HISTORY_INCOMPLETE");
        return checkedScopeRows(rows, { financeiro_origem_id: sourceId, empresa_id: empresaId });
      };
      const history = await readHistory();
      const target = history.find((row: any) => row.id === targetId && row.arquivado !== true && ["parcial", "total"].includes(String(row.baixa_tipo)));
      if (!target) throw new SafeDataError(404, "Baixa não encontrada.", "RECORD_NOT_FOUND");
      const amount = roundFinancialAmount(target.total_previsto);
      if (!Number.isFinite(amount) || amount <= 0 || Math.abs(Number(target.total_previsto) - amount) > 0.000001)
        throw new SafeDataError(409, "Valor histórico inválido.", "FINANCIAL_HISTORY_INCOMPLETE");
      const total = roundFinancialAmount(source.total_previsto);
      if (!Number.isFinite(total) || total <= 0) throw new SafeDataError(409, "Valor da conta inválido.", "FINANCIAL_HISTORY_INCOMPLETE");
      const reversalKey = "financeiro:baixa:" + sourceId + ":" + commandId + ":estorno";
      const duplicates = checkedScopeRows(await entities.Financeiro.filter({ chave_idempotencia: reversalKey, empresa_id: empresaId }, "-created_date", 10),
        { chave_idempotencia: reversalKey, empresa_id: empresaId }, 10);
      const reversals = history.filter((row: any) => row.arquivado !== true && row.baixa_tipo === "estorno" && row.baixa_estorno_de_id === targetId);
      if (duplicates.length > 1 || reversals.length > 1 || (duplicates.length && duplicates[0].arquivado === true)) throw new SafeDataError(409, "Histórico de estorno inconsistente.", "FINANCIAL_SETTLEMENT_CONFLICT");
      let movement = duplicates[0] || null;
      const replay = Boolean(movement);
      const direction = source.tipo_movimento === "saida" ? "entrada" : "saida";
      const nature = direction === "entrada" ? "entrada_avulsa" : "saida_avulsa";
      const method = String(target.metodo_pagamento || "");
      const expectedOriginalDirection = direction === "saida" ? "entrada" : "saida";
      if (target.tipo_movimento !== expectedOriginalDirection || target.natureza !== (expectedOriginalDirection === "entrada" ? "entrada_avulsa" : "saida_avulsa") || target.status_pagamento !== "pago")
        throw new SafeDataError(409, "Movimento original inconsistente.", "FINANCIAL_HISTORY_INCOMPLETE");
      if (movement && (reversals.length !== 1 || reversals[0].id !== movement.id || movement.financeiro_origem_id !== sourceId ||
          movement.baixa_id !== commandId || movement.baixa_tipo !== "estorno" || movement.baixa_estorno_de_id !== targetId ||
          movement.natureza !== nature || movement.tipo_movimento !== direction || movement.status_pagamento !== "pago" ||
          roundFinancialAmount(movement.total_previsto) !== amount || movement.data_pagamento !== referenceDate ||
          String(movement.metodo_pagamento || "") !== method))
        throw new SafeDataError(409, "Referência de estorno já utilizada.", "FINANCIAL_SETTLEMENT_CONFLICT");
      if (!movement && reversals.length) throw new SafeDataError(409, "Esta baixa já foi estornada.", "FINANCIAL_SETTLEMENT_CONFLICT");
      const activeBefore = activeFinancialSettlements(history);
      if (!movement && !activeBefore.some((row: any) => row.id === targetId)) throw new SafeDataError(409, "Baixa não está ativa.", "FINANCIAL_SETTLEMENT_CONFLICT");
      const sum = (rows: any[]) => roundFinancialAmount(rows.reduce((acc: number, row: any) => {
        const value = Number(row.total_previsto);
        if (!Number.isFinite(value) || value <= 0 || Math.abs(value - roundFinancialAmount(value)) > 0.000001)
          throw new SafeDataError(409, "Histórico financeiro inválido.", "FINANCIAL_HISTORY_INCOMPLETE");
        return acc + value;
      }, 0));
      const settledBefore = sum(activeBefore);
      if (settledBefore > total + 0.009 ||
        typeof source.total_baixado !== "number" || typeof source.saldo_aberto !== "number" ||
        Math.abs(source.total_baixado - settledBefore) > 0.009 || Math.abs(source.saldo_aberto - (total - settledBefore)) > 0.009)
        throw new SafeDataError(409, "Saldo e histórico divergem. Concilie a conta.", "FINANCIAL_HISTORY_INCOMPLETE");
      if (!movement) {
        const movementPayload = {
          empresa_id: empresaId,
          registro_financeiro: "ESTORNO | " + sourceId + " | " + commandId,
          tipo_movimento: direction, natureza: nature, origem_lancamento: source.origem_lancamento || "manual",
          projeto_id: source.projeto_id || "", ciclo_mensal_id: source.ciclo_mensal_id || "",
          cliente_id: source.cliente_id || "", contrato_id: source.contrato_id || "",
          categoria: source.categoria || "Estorno", favorecido: source.favorecido || "",
          descricao: "ESTORNO de " + (source.registro_financeiro || source.id),
          data_pagamento: referenceDate, data_vencimento: referenceDate, dias_para_vencer: 0,
          observacoes: "Estorno vinculado à baixa " + targetId + ".",
          plano: source.plano || "", renovacao: false, dre_classificacao: source.dre_classificacao || "automatico",
          saude_financeira: "em_dia", status_pagamento: "pago", financeiro_origem_id: sourceId,
          baixa_id: commandId, baixa_tipo: "estorno", baixa_estorno_de_id: targetId, total_previsto: amount,
          valor_mensal: 0, verba_anuncio: 0, metodo_pagamento: method, comprovante_url: "", chave_idempotencia: reversalKey,
          lancado_por_id: String(profile?.id || actorIdentifier(user)),
          lancado_por_nome: String(profile?.nome || user?.full_name || user?.email || "Usuário"),
        };
        await requireTenantReferences(entities, profile, movementPayload);
        await requireGeneratedCashMovement(entities, profile, movementPayload);
        movement = await entities.Financeiro.create(movementPayload);
        await appendEvent(entities, { empresaId, resource: "Financeiro", id: String(movement.id), action: "create", actor: actorIdentifier(user), commandId: commandId + ":cash", origin: "funcao_backend" }, now);
      }
      const finalRows = await readHistory();
      const activeAfter = activeFinancialSettlements(finalRows);
      const settledAfter = sum(activeAfter);
      const confirmed = finalRows.filter((row: any) => row.arquivado !== true && row.baixa_tipo === "estorno" && row.baixa_estorno_de_id === targetId);
      if (confirmed.length !== 1 || confirmed[0].id !== movement.id || activeAfter.some((row: any) => row.id === targetId) ||
          Math.abs(settledAfter - (replay ? settledBefore : settledBefore - amount)) > 0.009)
        throw new SafeDataError(409, "Estorno não conciliado.", "FINANCIAL_SETTLEMENT_CONFLICT");
      const state = financialSettlementStateServer(source, settledAfter, referenceDate);
      const note = String(source.observacoes || "");
      const marker = "Estorno de baixa registrado em " + referenceDate + ".";
      const updated = await entities.Financeiro.update(sourceId, {
        status_pagamento: state.status, saude_financeira: state.health, total_baixado: state.settled,
        saldo_aberto: state.balance, data_pagamento: state.status === "pago" ? source.data_pagamento || "" : "",
        dias_para_vencer: state.days, observacoes: replay ? note : note + (note ? "\n" : "") + marker,
      });
      await appendEvent(entities, { empresaId, resource: "Financeiro", id: sourceId, action: "update", actor: actorIdentifier(user), commandId, origin: "funcao_backend" }, now);
      return Response.json({ record: projectRecord("Financeiro", updated, profile), settlement: projectRecord("Financeiro", movement, profile), auditRecorded: true, commandId, idempotentReplay: replay });
    }

    if (operation === "settle_financial") {
      requestedResource = "Financeiro";
      if (!canPerform(profile, "update", "Financeiro")) throw new SafeDataError(403, "Acesso negado.", "FORBIDDEN");

      const sourceId = String(body?.id || "").trim();
      if (!sourceId) throw new SafeDataError(400, "Conta financeira não informada.", "RECORD_ID_REQUIRED");
      const source = await entities.Financeiro.get(sourceId).catch(() => null);
      requireTenantRecord(profile, source);
      requireFinancialRecordVisible(profile, source);
      if (!["conta_receber", "conta_pagar"].includes(String(source?.natureza || ""))) {
        throw new SafeDataError(409, "A baixa só pode ser aplicada em contas a receber ou a pagar.", "FINANCIAL_SETTLEMENT_SOURCE_INVALID");
      }
      if (source?.arquivado === true || source?.status_pagamento === "cancelado") {
        throw new SafeDataError(409, "Esta conta está cancelada ou arquivada.", "FINANCIAL_SETTLEMENT_SOURCE_CLOSED");
      }

      const settlementData = body?.data && typeof body.data === "object" && !Array.isArray(body.data)
        ? body.data as Record<string, any>
        : {};
      const rawAmount = Number(settlementData.valor ?? settlementData.amount);
      const settlementAmount = roundFinancialAmount(rawAmount);
      if (!Number.isFinite(rawAmount) || settlementAmount <= 0 || Math.abs(rawAmount - settlementAmount) > 0.000001) {
        throw new SafeDataError(400, "Informe um valor de baixa maior que zero.", "FINANCIAL_SETTLEMENT_AMOUNT_INVALID");
      }
      const localParts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now());
      const today = `${localParts.find(p => p.type === "year")?.value}-${localParts.find(p => p.type === "month")?.value}-${localParts.find(p => p.type === "day")?.value}`;
      const referenceDate = String(settlementData.data_pagamento || settlementData.payment_date || today);
      const parsedDate = new Date(`${referenceDate}T12:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(referenceDate) || !Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== referenceDate) {
        throw new SafeDataError(400, "Data de pagamento inválida.", "FINANCIAL_SETTLEMENT_DATE_INVALID");
      }
      const commandId = normalizeCommandId(body?.commandId);
      const movementId = commandId;
      const paymentMethod = String(settlementData.metodo_pagamento || settlementData.payment_method || "").trim().slice(0, 80);
      const proofUrl = String(settlementData.comprovante_url || settlementData.proof_url || "").trim().slice(0, 5000);
      const existingRows = await entities.Financeiro.filter(
        { financeiro_origem_id: sourceId, empresa_id: empresaId },
        "created_date",
        500,
      );
      if (!Array.isArray(existingRows) || existingRows.length >= 500) throw new SafeDataError(409, "Histórico incompleto. Concilie a conta antes de registrar outra baixa.", "FINANCIAL_HISTORY_INCOMPLETE");
      const activeBefore = activeFinancialSettlements(checkedScopeRows(existingRows, { financeiro_origem_id: sourceId, empresa_id: empresaId }));
      const historicalSettled = activeBefore.reduce(
        (sum: number, item: any) => sum + Math.max(0, Number(item?.total_previsto || 0)),
        0,
      );
      const fallbackSettled = Math.max(
        0,
        Number(source?.total_baixado || (String(source?.status_pagamento || "") === "pago" ? source?.total_previsto : 0)),
      );
      const hasSettlementHistory = existingRows.some((row: any) => row?.arquivado !== true && ["parcial", "total", "estorno"].includes(String(row?.baixa_tipo || "")));
      const settledBefore = hasSettlementHistory ? historicalSettled : fallbackSettled;
      const beforeState = financialSettlementStateServer(source, settledBefore, referenceDate);

      const idempotencyKey = `financeiro:baixa:${sourceId}:${movementId}:movimento`;
      const duplicateRows = await entities.Financeiro.filter(
        { chave_idempotencia: idempotencyKey, empresa_id: empresaId },
        "-created_date",
        10,
      );
      if (!Array.isArray(duplicateRows)) throw new SafeDataError(503, "Não foi possível confirmar o identificador da baixa.", "FINANCIAL_HISTORY_INCOMPLETE");
      const matches = checkedScopeRows(duplicateRows, { chave_idempotencia: idempotencyKey, empresa_id: empresaId }, 10).filter((item: any) => item?.arquivado !== true);
      if (matches.length > 1 || (duplicateRows.length > 0 && matches.length === 0)) throw new SafeDataError(409, "Identificador de baixa inconsistente. Concilie antes de repetir.", "FINANCIAL_SETTLEMENT_CONFLICT");
      let movement = matches[0] || null;
      const replay = Boolean(movement);
      if (movement && (!activeBefore.some((row: any) => row.id === movement.id)
        || String(movement.financeiro_origem_id || "") !== sourceId
        || roundFinancialAmount(movement.total_previsto) !== settlementAmount
        || String(movement.data_pagamento || "") !== referenceDate
        || String(movement.metodo_pagamento || "") !== paymentMethod
        || String(movement.comprovante_url || "") !== proofUrl)) {
        throw new SafeDataError(409, "Esta referência já foi usada com outros dados ou estornada.", "FINANCIAL_SETTLEMENT_CONFLICT");
      }
      if (!movement && source?.status_pagamento === "pago") throw new SafeDataError(409, "Esta conta já está totalmente baixada.", "FINANCIAL_SETTLEMENT_SOURCE_CLOSED");

      if (!movement && settlementAmount - beforeState.balance > 0.009) {
        throw new SafeDataError(
          409,
          `O valor informado ultrapassa o saldo em aberto de ${beforeState.balance.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}.`,
          "FINANCIAL_SETTLEMENT_EXCEEDS_BALANCE",
        );
      }

      if (!movement && Math.abs(roundFinancialAmount(fallbackSettled) - roundFinancialAmount(historicalSettled)) > 0.009) {
        throw new SafeDataError(409, "Saldo e histórico divergem. Concilie a conta antes de registrar nova baixa.", "FINANCIAL_HISTORY_INCOMPLETE");
      }
      if (!movement && source?.saldo_aberto !== undefined && Math.abs(roundFinancialAmount(source.saldo_aberto) - beforeState.balance) > 0.009) {
        throw new SafeDataError(409, "O saldo da conta mudou. Concilie antes de registrar nova baixa.", "FINANCIAL_HISTORY_INCOMPLETE");
      }
      if (!movement) {
        const sourceMovement = String(source?.tipo_movimento || "") === "saida" ? "saida" : "entrada";
        const settlementType = Math.abs(settlementAmount - beforeState.balance) <= 0.009 ? "total" : "parcial";
        const movementPayload: Record<string, any> = {
          empresa_id: empresaId,
          registro_financeiro: `${sourceMovement === "entrada" ? "RECEBIMENTO" : "PAGAMENTO"} | ${sourceId} | ${movementId}`,
          tipo_movimento: sourceMovement,
          natureza: sourceMovement === "entrada" ? "entrada_avulsa" : "saida_avulsa",
          origem_lancamento: source.origem_lancamento || "manual",
          projeto_id: source.projeto_id || "",
          ciclo_mensal_id: source.ciclo_mensal_id || "",
          cliente_id: source.cliente_id || "",
          contrato_id: source.contrato_id || "",
          categoria: source.categoria || (sourceMovement === "entrada" ? "Recebimento" : "Pagamento"),
          favorecido: source.favorecido || "",
          descricao: `${sourceMovement === "entrada" ? "RECEBIMENTO" : "PAGAMENTO"} de ${source.registro_financeiro || source.id}`,
          data_pagamento: referenceDate,
          data_vencimento: referenceDate,
          dias_para_vencer: 0,
          observacoes: `Baixa de ${settlementAmount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} vinculada ao lançamento ${sourceId}.${String(settlementData.observacao || settlementData.observacoes || "").trim() ? ` ${String(settlementData.observacao || settlementData.observacoes).trim().slice(0, 500)}` : ""}`,
          plano: source.plano || "",
          renovacao: false,
          dre_classificacao: source.dre_classificacao || "automatico",
          saude_financeira: "em_dia",
          status_pagamento: "pago",
          financeiro_origem_id: sourceId,
          baixa_id: movementId,
          baixa_tipo: settlementType,
          baixa_estorno_de_id: "",
          total_previsto: settlementAmount,
          valor_mensal: 0,
          verba_anuncio: 0,
          metodo_pagamento: paymentMethod,
          comprovante_url: proofUrl,
          chave_idempotencia: idempotencyKey,
          lancado_por_id: String(profile?.id || actorIdentifier(user)),
          lancado_por_nome: String(profile?.nome || user?.full_name || user?.email || "Usuário"),
        };
        await requireTenantReferences(entities, profile, movementPayload);
        await requireGeneratedCashMovement(entities, profile, movementPayload);
        movement = await entities.Financeiro.create(movementPayload);
        await appendEvent(entities, {
          empresaId,
          resource: "Financeiro",
          id: String(movement.id),
          action: "create",
          actor: actorIdentifier(user),
          commandId: `${commandId}:cash`.slice(0, 120),
          origin: normalizeCommandOrigin(body?.origin),
        }, now).catch(() => undefined);
      }

      const finalRows = await entities.Financeiro.filter(
        { financeiro_origem_id: sourceId, empresa_id: empresaId },
        "created_date",
        500,
      );
      if (!Array.isArray(finalRows) || finalRows.length >= 500) throw new SafeDataError(409, "Histórico incompleto após a baixa. Não repita com outro identificador.", "FINANCIAL_HISTORY_INCOMPLETE");
      const activeAfter = activeFinancialSettlements(checkedScopeRows(finalRows, { financeiro_origem_id: sourceId, empresa_id: empresaId }));
      const settledAfter = activeAfter.reduce(
        (sum: number, item: any) => sum + Math.max(0, Number(item?.total_previsto || 0)),
        0,
      );
      const confirmedMovement = activeAfter.filter((row: any) => String(row?.baixa_id || "") === movementId);
      if (confirmedMovement.length !== 1 || confirmedMovement[0].id !== movement.id || settledAfter - roundFinancialAmount(source.total_previsto) > 0.009) {
        throw new SafeDataError(409, "Baixa não conciliada. Verifique o histórico antes de repetir.", "FINANCIAL_SETTLEMENT_CONFLICT");
      }
      const finalState = financialSettlementStateServer(source, settledAfter, referenceDate);
      const currentNotes = String(source?.observacoes || "");
      const marker = "[CAIXA_BAIXA_SEPARADA]";
      const updated = await entities.Financeiro.update(sourceId, {
        status_pagamento: finalState.status,
        saude_financeira: finalState.health,
        total_baixado: finalState.settled,
        saldo_aberto: finalState.balance,
        ultima_baixa_em: now().toISOString(),
        data_pagamento: finalState.status === "pago" ? activeAfter.map((row: any) => String(row?.data_pagamento || "")).sort().at(-1) || referenceDate : "",
        dias_para_vencer: finalState.days,
        observacoes: currentNotes.includes(marker) ? currentNotes : `${currentNotes}${currentNotes ? "\n" : ""}${marker}`,
      });
      await appendEvent(entities, {
        empresaId,
        resource: "Financeiro",
        id: sourceId,
        action: "update",
        actor: actorIdentifier(user),
        commandId,
        origin: normalizeCommandOrigin(body?.origin),
      }, now).catch(() => undefined);

      return Response.json({
        record: projectRecord("Financeiro", updated, profile),
        settlement: projectRecord("Financeiro", movement, profile),
        auditRecorded: true,
        commandId,
        idempotentReplay: replay,
      });
    }

    const resource = requireResource(body?.resource);
    requestedResource = resource;
    if (operation === "get_record") {
      requireRead(profile, resource);
      const id = String(body?.id || "").trim();
      if (!id) throw new SafeDataError(400, "Registro não informado.", "RECORD_ID_REQUIRED");
      const record = await entities[resource].get(id).catch((error: any) => {
        if (Number(error?.response?.status ?? error?.status) === 404) return null;
        throw error;
      });
      requireTenantRecord(profile, record);
      if (resource === "Financeiro") requireFinancialRecordVisible(profile, record);
      if (OWNED_READ_RESOURCES.has(resource) && !(await canReadSharedAIRecord(entities, resource, user, empresaId, record))) {
        throw new SafeDataError(403, "Acesso negado.", "FORBIDDEN");
      }
      return Response.json({ record: projectRecord(resource, record, profile) });
    }

    const action = String(body?.action || "");
    if (!["create", "update", "archive", "restore", "approve", "publish", "delete"].includes(action)) {
      throw new SafeDataError(400, "Ação não permitida.", "ACTION_NOT_ALLOWED");
    }
    if (!canPerform(profile, action, resource)) throw new SafeDataError(403, "Acesso negado.", "FORBIDDEN");
    const entity = entities[resource];
    const commandId = normalizeCommandId(body?.commandId);
    const commandOrigin = normalizeCommandOrigin(body?.origin);
    const previousEvents = typeof entities.EventoSistema?.filter === "function"
      ? checkedScopeRows(await entities.EventoSistema.filter({ empresa_id: empresaId, correlation_id: commandId }, "-data_evento", 10), { empresa_id: empresaId, correlation_id: commandId }, 10)
      : [];
    const previousEvent = previousEvents.find((item: any) =>
      String(item?.entidade || "") === resource && String(item?.comando || "") === `nextos_${action}_${resource}` && item?.registro_id);
    if (previousEvent) {
      if (String(previousEvent.usuario_id || "") !== actorIdentifier(user) || (action !== "create" && String(previousEvent.registro_id) !== String(body?.id || ""))) {
        throw new SafeDataError(409, "Identificador de operação já utilizado.", "COMMAND_REPLAY_CONFLICT");
      }
      const previousRecord = await entity.get(String(previousEvent.registro_id));
      requireTenantRecord(profile, previousRecord);
      if (String(previousRecord.id) !== String(previousEvent.registro_id)) throw new SafeDataError(409, "Identificador inconsistente.", "COMMAND_REPLAY_CONFLICT");
      if (resource === "Financeiro") requireFinancialRecordVisible(profile, previousRecord);
      await requireProductionManageScope(entities, profile, resource, previousRecord);
      if (OWNED_MUTATION_RESOURCES.has(resource) && !(await canMutateSharedAIRecord(entities, resource, user, empresaId, previousRecord))) {
        throw new SafeDataError(403, "Acesso negado.", "FORBIDDEN");
      }
      return Response.json({ record: projectRecord(resource, previousRecord, profile), auditRecorded: true, idempotentReplay: true, commandId });
    }
    let record: any;
    let previousRecord: any = null;
    if (action === "create") {
      let data: Record<string, any> = { ...normalizePayload(resource, body?.data, profile, action), empresa_id: empresaId };
      if (resource === "Financeiro") {
        data = {
          ...data,
          lancado_por_id: String(profile?.id || actorIdentifier(user)),
          lancado_por_nome: String(profile?.nome || user?.full_name || user?.email || "Usuário"),
        };
      }
      if (normalizeRole(profile?.papel) === "producao" && ["Projeto", "CicloMensal"].includes(resource)) {
        throw new SafeDataError(403, "A abertura de projetos e ciclos é feita pelo Admin. A Produção atua após a atribuição.", "PRODUCTION_HANDOFF_REQUIRED");
      }
      if (resource === "CicloMensal" && normalizeRole(profile?.papel) === "producao") {
        const contractId = String(data.contrato_id || "").trim();
        if (!contractId) throw new SafeDataError(400, "A referência operacional do contrato é obrigatória.", "OPERATIONAL_CONTRACT_REQUIRED");
        const contract = await entities.Contrato.get(contractId).catch(() => null);
        if (!contract || String(contract.empresa_id || "") !== empresaId || contract.arquivado === true || contract.status_contrato === "encerrado") {
          throw new SafeDataError(400, "Referência operacional de contrato inválida.", "INVALID_OPERATIONAL_CONTRACT");
        }
        data = {
          ...data,
          cliente_id: String(contract.cliente_id || ""),
          produto_id: String(contract.produto_catalogo_id || ""),
        };
      }
      requireCreateFields(resource, data);
      await requireTenantReferences(entities, profile, data);
      await requireOperationalLinkConsistency(entities, profile, resource, data);
      if (resource === "Contrato") data = await verifyContractProposalSource(entities, profile, user, data);
      if (resource === "SimulacaoDivisao") {
        await requireSplitContext(entities, profile, data);
        validatedFinancialSplit(data);
        data = {
          ...data, status: "rascunho", financeiro_ids: [],
          criado_por: actorIdentifier(user), atualizado_em: now().toISOString(),
          linhas: data.linhas.map((line: any) => ({ id: line.id, cargo: String(line.cargo).trim(),
            profissional: String(line.profissional || "").trim(), percentual: Number(line.percentual) })),
        };
      }
      if (resource === "Financeiro") await requireGeneratedCashMovement(entities, profile, data);
      if (resource === "Financeiro" && hasText(data.chave_idempotencia)) {
        const duplicates = await entities.Financeiro.filter({ chave_idempotencia: String(data.chave_idempotencia), empresa_id: empresaId }, "-created_date", 10);
        const existing = (Array.isArray(duplicates) ? duplicates : []).find((item: any) => item.arquivado !== true);
        if (existing) {
          return Response.json({ record: projectRecord(resource, existing, profile), auditRecorded: true, idempotentReplay: true });
        }
      }
      data = await normalizeResponsible(entities, resource, action, data, null);
      await requireProductionManageScope(entities, profile, resource, data);
      if (OWNED_MUTATION_RESOURCES.has(resource)) {
        data = {
          ...data,
          nextos_owner_user_id: actorIdentifier(user),
          nextos_owner_email: String(user.email || "").trim().toLowerCase(),
        };
      }
      record = await entity.create(data);
      if (resource === "Projeto") await ensureProjectInternalCostExpense(entities, record, now);
    } else {
      const id = String(body?.id || "").trim();
      if (!id) throw new SafeDataError(400, "Registro não informado.", "RECORD_ID_REQUIRED");
      const current = await entity.get(id).catch(() => null);
      requireTenantRecord(profile, current);
      if (resource === "Financeiro") requireFinancialRecordVisible(profile, current);
      requireCashLedgerImmutable(resource, current, action);
      await requireProductionManageScope(entities, profile, resource, current);
      previousRecord = { ...current };
      if (resource === "SimulacaoDivisao" && current.status !== "rascunho" && action !== "restore") {
        throw new SafeDataError(409, "Simulação já lançada ou parcialmente lançada. Os dados estão bloqueados para evitar pagamentos duplicados.", "SPLIT_IMMUTABLE");
      }
      if (OWNED_MUTATION_RESOURCES.has(resource) && !(await canMutateSharedAIRecord(entities, resource, user, empresaId, current))) {
        throw new SafeDataError(403, "Acesso negado.", "FORBIDDEN");
      }
      const responsiblePatch = ["approve", "publish"].includes(action)
        ? await normalizeResponsible(entities, resource, "update", {}, current)
        : {};
      if (action === "delete") {
        if (resource !== "Contrato") throw new SafeDataError(400, "Exclusão permanente não permitida para este recurso.", "DELETE_NOT_ALLOWED");
        if (current.status_contrato !== "encerrado") throw new SafeDataError(409, "Somente contratos encerrados podem ser excluídos permanentemente.", "CONTRACT_NOT_CLOSED");
        const [financeRowsRaw, cycleRows, projectRows, documentRows] = await Promise.all([
          entities.Financeiro.filter({ contrato_id: id, empresa_id: empresaId }, "-created_date", 500),
          entities.CicloMensal.filter({ contrato_id: id, empresa_id: empresaId }, "-created_date", 1),
          entities.Projeto.filter({ contrato_id: id, empresa_id: empresaId }, "-created_date", 1),
          entities.ContratoDocumento.filter({ contrato_id: id, empresa_id: empresaId }, "-generated_at", 1),
        ]);
        const financeRows = Array.isArray(financeRowsRaw) ? financeRowsRaw : [];
        const isDisposableTerminationPenalty = (item: any) => {
          const registro = String(item?.registro_financeiro || "").trim();
          const status = String(item?.status_pagamento || "").trim();
          return registro.startsWith(`RESCISAO | ${id} |`)
            && String(item?.contrato_id || "") === id
            && item?.origem_lancamento === "contrato"
            && item?.natureza === "conta_receber"
            && item?.categoria === "Multa rescisória"
            && ["pendente", "cancelado"].includes(status)
            && Number(item?.total_baixado || 0) <= 0
            && !hasText(item?.data_pagamento)
            && !hasText(item?.baixa_id)
            && !hasText(item?.comprovante_url)
            && !hasText(item?.financeiro_origem_id)
            && !hasText(item?.projeto_id)
            && !hasText(item?.ciclo_mensal_id);
        };
        const disposableTerminationPenalties = financeRows.filter(isDisposableTerminationPenalty);
        const protectedFinanceRows = financeRows.filter((item: any) => !isDisposableTerminationPenalty(item));
        const blockers = [
          protectedFinanceRows.length ? "financeiro" : "",
          Array.isArray(cycleRows) && cycleRows.length ? "ciclos" : "",
          Array.isArray(projectRows) && projectRows.length ? "projetos" : "",
          Array.isArray(documentRows) && documentRows.length ? "documentos emitidos" : "",
        ].filter(Boolean);
        if (blockers.length) {
          throw new SafeDataError(409, `Este contrato possui histórico em ${blockers.join(", ")} e deve ser preservado. Mantenha-o encerrado/arquivado.`, "CONTRACT_DELETE_BLOCKED_BY_HISTORY");
        }
        for (const penalty of disposableTerminationPenalties) {
          await entities.Financeiro.delete(penalty.id);
        }
        await entity.delete(id);
        record = {
          ...current,
          id,
          deleted: true,
          cleanup: { termination_penalties_deleted: disposableTerminationPenalties.length },
        };
      } else if (action === "archive") {
        record = await entity.update(id, { arquivado: true, arquivado_em: now().toISOString(), arquivado_por: actorIdentifier(user), motivo_arquivamento: String(body?.reason || "").trim().slice(0, 500) });
      } else if (action === "restore") {
        record = await entity.update(id, { arquivado: false, arquivado_em: "", arquivado_por: "", motivo_arquivamento: "" });
      } else if (action === "approve" && resource === "PecaConteudo") {
        requirePieceWorkflowEvidence(current, { status_da_peca: "aprovado" });
        record = await entity.update(id, { ...responsiblePatch, status_da_peca: "aprovado", status_source: "manual", status_override_ativo: true, status_override_por: actorIdentifier(user), status_override_em: now().toISOString() });
      } else if (action === "publish" && resource === "PecaConteudo") {
        requirePieceWorkflowEvidence(current, { status_da_peca: "publicado" });
        record = await entity.update(id, { ...responsiblePatch, status_da_peca: "publicado", publicado: true, data_publicacao_real: now().toISOString().slice(0, 10), status_source: "manual", status_override_ativo: true, status_override_por: actorIdentifier(user), status_override_em: now().toISOString() });
      } else {
        let data: Record<string, any> = normalizePayload(resource, body?.data, profile, action);
        if (resource === "PecaConteudo") requirePieceWorkflowEvidence(current, data);
        if (resource === "Tarefa") {
          if (data.status_manual_ativo === true) {
            if (current.arquivado === true) throw new SafeDataError(409, "Restaure a tarefa antes de alterar seu status.", "TASK_ARCHIVED");
            // A confirmação explícita do usuário é a evidência da conclusão manual.
            // O servidor registra ator/data, não aceita esses campos do cliente.
            const sameManualStatus = current.status_manual_ativo === true && current.status === data.status;
            data = {
              ...data,
              concluida: data.status === "concluida",
              data_conclusao: data.status === "concluida"
                ? (current.status === "concluida" && current.data_conclusao ? current.data_conclusao : new Intl.DateTimeFormat("en-CA", {timeZone:"America/Fortaleza"}).format(now()))
                : "",
              ...(data.status === "em_andamento" ? { data_inicio: current.data_inicio || now().toISOString() } : {}),
              status_manual_por: sameManualStatus ? (current.status_manual_por || actorIdentifier(user)) : actorIdentifier(user),
              status_manual_em: sameManualStatus ? (current.status_manual_em || now().toISOString()) : now().toISOString(),
            };
          } else {
            await requireTaskCompletionEvidence(entities, current, data, empresaId);
            if (data.status !== undefined && data.status !== current.status && current.status_manual_ativo === true) {
              data = { ...data, status_manual_ativo: false, status_manual_por: "", status_manual_em: "" };
            }
          }
        }
        requireProposalIdentityUnchanged(resource, current, data);
        if (resource === "Contrato") await requireContractClientUnchanged(entities, current, data);
        // O registro atual ja pertence ao tenant. Validar novamente apenas
        // referencias alteradas evita varias leituras de rede a cada clique.
        const changedReferences = Object.fromEntries(Object.entries(data).filter(([field, value]) =>
          Object.prototype.hasOwnProperty.call(TENANT_REFERENCE_FIELDS, field)
          && String(value || "").trim() !== String(current?.[field] || "").trim()));
        await requireTenantReferences(entities, profile, changedReferences);
        await requireOperationalLinkConsistency(entities, profile, resource, data, current);
        if (resource === "SimulacaoDivisao") {
          const merged = { ...current, ...data };
          await requireSplitContext(entities, profile, merged);
          validatedFinancialSplit(merged);
          data = {
            ...data, atualizado_em: now().toISOString(),
            ...(data.linhas ? { linhas: data.linhas.map((line: any) => ({ id: line.id, cargo: String(line.cargo).trim(),
              profissional: String(line.profissional || "").trim(), percentual: Number(line.percentual) })) } : {}),
          };
        }
        data = await normalizeResponsible(entities, resource, action, data, current);
        record = await entity.update(id, data);
        if (resource === "Projeto") await ensureProjectInternalCostExpense(entities, record, now);
      }
    }
    // O handoff deve acontecer no servidor, dentro da requisicao que confirma
    // o status. Se o iPhone colocar o Safari em segundo plano, o servidor
    // continua a criacao e uma nova tentativa aproveita as pecas existentes.
    let deliveryGeneration: { created: any[]; skipped: number; warning: string } | null = null;
    const transitionedStatus = String(body?.data?.status || "");
    const previousStatus = String(previousRecord?.status || "");
    const manualTaskStatus = resource === "Tarefa" && body?.data?.status_manual_ativo === true;
    const recordingNeedsGeneration = resource === "Tarefa" && action === "update" && !manualTaskStatus
      && isRecordingHandoffTask(record)
      && (
        transitionedStatus === "em_andamento"
        || (transitionedStatus === "concluida" && !["em_andamento", "concluida"].includes(previousStatus))
      );
    const editingNeedsGeneration = resource === "Tarefa" && action === "update" && !manualTaskStatus
      && isCycleEditingHandoffTask(record)
      && (
        transitionedStatus === "em_andamento"
        || (transitionedStatus === "concluida" && !["em_andamento", "concluida"].includes(previousStatus))
      );
    if (recordingNeedsGeneration || editingNeedsGeneration) {
      try {
        deliveryGeneration = await ensureCycleDeliverablesOnServer({
          entities,
          task: record,
          empresaId,
          afterCreate: (piece: any) => appendEvent(entities, {
            empresaId,
            resource: "PecaConteudo",
            id: String(piece.id),
            action: "create",
            actor: actorIdentifier(user),
            commandId: `${commandId}:piece:${piece.id}`,
            origin: "automacao_gravacao",
          }, now),
        });
      } catch (error) {
        deliveryGeneration = { created: [], skipped: 0, warning: "A etapa foi salva, mas os entregáveis ainda precisam ser gerados." };
        deps.log?.({ function: "nextosAuthorizedData", code: "RECORDING_DELIVERABLES_FAILED",
          taskId: String(record?.id || ""), cycleId: String(record?.ciclo_mensal_id || ""),
          errorType: error instanceof Error ? error.name : "UnknownError" });
      }
    }
    let auditRecorded = true;
    try {
      await Promise.all([
        appendEvent(entities, {
          empresaId,
          resource,
          id: String(record.id),
          action,
          actor: actorIdentifier(user),
          commandId,
          origin: commandOrigin,
          before: previousRecord,
          after: record,
        }, now),
        appendResponsibleEvent(entities, {
          empresaId,
          resource,
          id: String(record.id),
          before: previousRecord,
          after: record,
          actor: actorIdentifier(user),
        }, now),
      ]);
    } catch {
      auditRecorded = false;
      deps.log?.({ function: "nextosAuthorizedData", status: 200, code: "AUDIT_WRITE_FAILED" });
    }
    const googleSync = action === "delete"
      ? null
      : await syncGoogleAfterAuthorizedWrite(base44, resource, record, deps.log);
    return Response.json({ record: projectRecord(resource, record, profile), auditRecorded, commandId,
      ...(deliveryGeneration ? { deliveryGeneration: {
        pieces_created: deliveryGeneration.created.length,
        pieces_skipped: deliveryGeneration.skipped,
        warnings: deliveryGeneration.warning ? [deliveryGeneration.warning] : [],
      } } : {}),
      ...(googleSync ? { googleSync } : {}) });
  } catch (caught) {
    const readFailure = ["list_resources", "list_related_records", "get_record", "list_financial_settlements", "get_proposal_company_identity", "get_company_branding"].includes(operation)
      ? authorizedReadFailure(caught) : null;
    const error = caught instanceof SafeDataError
      ? caught
      : readFailure ? new SafeDataError(readFailure.status, readFailure.message, readFailure.code)
        : new SafeDataError(500, "Não foi possível concluir a operação.", "AUTHORIZED_DATA_FAILED");
    if (["RESPONSIBLE_REQUIRED", "RESPONSIBLE_INACTIVE"].includes(error.code) && user?.id && requestedResource) {
      const failureEmpresaId = String(access?.rawProfile?.empresa_id || "").trim();
      if (failureEmpresaId) await appendResponsibleValidationEvent(base44.asServiceRole.entities, {
        empresaId: failureEmpresaId,
        resource: requestedResource,
        id: String(body?.id || ""),
        actor: actorIdentifier(user),
        code: error.code,
        category: requestedResource === "Tarefa" ? responsibilityCategoryForTask(body?.data?.tipo) : "",
      }, now).catch(() => undefined);
    }
    if (error.status === 403 && user?.id) {
      const failureEmpresaId = String(access?.rawProfile?.empresa_id || "").trim();
      if (failureEmpresaId) await appendDenied(base44.asServiceRole.entities, user, failureEmpresaId, operation, now).catch(() => undefined);
    }
    if (deps.log) deps.log({ function: "nextosAuthorizedData", status: error.status, code: error.code });
    return errorResponse(error);
  } finally {
    if (acquiredCriticalScope) criticalWriteScopes.delete(acquiredCriticalScope);
    base44.cleanup?.();
  }
}

