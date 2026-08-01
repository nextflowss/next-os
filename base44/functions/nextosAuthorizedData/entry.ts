import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import {
  canAccessModule,
  canPerform,
  normalizeRole,
  resolveAccessProfile,
} from "../_shared/nextos-access.ts";

const OPERATIONS = new Set(["list_resources", "get_record", "command"]);
const RESOURCES = new Set([
  "Cliente", "Contrato", "Catalogo", "Trabalho", "CicloMensal", "Tarefa",
  "PecaConteudo", "Financeiro", "RegistroIA",
]);

const WRITE_FIELDS: Record<string, string[]> = {
  Cliente: ["tipo_pessoa", "nome", "razao_social", "nome_fantasia", "cpf", "cnpj", "cep", "rua", "numero", "complemento", "bairro", "cidade", "estado", "email", "telefone_whatsapp", "instagram", "site", "faturamento_mensal", "investe_em_marketing", "responsavel_interno", "status", "origem", "origem_detalhada", "observacoes", "duplicidade_sinalizada"],
  Contrato: ["codigo_contrato", "nome_contrato", "cliente_id", "produto_catalogo_id", "status_contrato", "data_inicio", "data_fim", "valor_mensal", "verba_anuncio", "renovacao", "duracao_minima_meses", "sla_aprovacao", "link_pasta_cliente", "observacoes", "contrato_texto_personalizado"],
  Catalogo: ["nome_produto", "slug", "linha", "tipo_contrato", "preco", "preco_publico_resumo", "faixa_preco_publica", "entrega_padrao", "descricao_operacional", "inclui", "nao_inclui", "ajustes", "aprovacao", "garantia", "tem_trafego", "tem_relatorio", "tem_check_semanal", "inclui_consultoria", "inclui_story_sazonal", "minimo_meses", "prazo_padrao_dias", "qtd_videos", "qtd_artes_ia", "qtd_cards", "qtd_stories", "qtd_pecas_extras", "duracao_max_segundos", "regra_financeira", "tarefas_padrao", "relatorio_tipo", "resumo_comercial", "beneficios_comerciais", "destaque_site", "visivel_no_site", "ordem_exibicao_site", "imagem_capa_site", "status", "ultima_revisao"],
  Trabalho: ["cliente_id", "nome_do_trabalho", "slug", "categoria", "resumo", "desafio", "solucao", "servicos_prestados", "materiais_produzidos", "resultados", "capa", "galeria", "destaque_home", "visivel_no_site", "ordem_exibicao"],
  CicloMensal: ["nome_ciclo", "cliente_id", "contrato_id", "produto_id", "mes_referencia", "prazo_do_mes", "status_do_ciclo", "status_source", "status_override_ativo", "status_override_por", "status_override_em", "saude_do_ciclo", "percentual_do_ciclo", "total_tarefas", "tarefas_concluidas", "observacoes_pendencias", "descricao", "orcamento", "responsavel_id", "link_aprovacao"],
  Tarefa: ["titulo", "ciclo_mensal_id", "cliente_id", "peca_conteudo_id", "template_tarefa_id", "concluida", "link_arquivo", "ordem", "prazo", "prioridade", "produto", "responsavel", "status", "tipo", "checklist", "data_conclusao", "data_inicio", "dependencias", "comentario_ia", "estimativa_horas", "descricao", "orcamento"],
  PecaConteudo: ["nome_peca", "canal", "ciclo_mensal_id", "cliente_id", "legenda_pronta", "link_do_arquivo", "ordem_da_peca", "prazo", "produto", "publicado", "responsavel", "status_da_peca", "status_source", "status_override_ativo", "status_override_por", "status_override_em", "tema_titulo", "tipo_de_peca", "data_publicacao_real", "roteiro_id", "roteiro_conversa_id", "roteiros_ia", "status_roteiro", "roteiro_drive_file_id", "roteiro_drive_url", "roteiro_drive_saved_at", "comentario_cliente", "prompt_ia"],
  Financeiro: ["registro_financeiro", "ciclo_mensal_id", "cliente_id", "contrato_id", "data_pagamento", "data_vencimento", "dias_para_vencer", "observacoes", "plano", "renovacao", "saude_financeira", "status_pagamento", "total_previsto", "valor_mensal", "verba_anuncio", "link_boleto", "metodo_pagamento", "comprovante_url"],
  RegistroIA: [],
};

const OPERATIONAL_CLIENT_FIELDS = ["id", "nome", "status", "responsavel_interno", "created_date", "updated_date"];
const COMMERCIAL_CLIENT_FIELDS = ["id", ...WRITE_FIELDS.Cliente, "arquivado", "arquivado_em", "arquivado_por", "motivo_arquivamento", "created_date", "updated_date", "created_by"];
const OPERATIONAL_CATALOG_FIELDS = ["id", "nome_produto", "linha", "tipo_contrato", "entrega_padrao", "descricao_operacional", "tem_trafego", "tem_relatorio", "tem_check_semanal", "inclui_consultoria", "inclui_story_sazonal", "prazo_padrao_dias", "qtd_videos", "qtd_artes_ia", "qtd_cards", "qtd_stories", "qtd_pecas_extras", "duracao_max_segundos", "tarefas_padrao", "status", "arquivado"];

export type AuthorizedDataDependencies = {
  createClient: (request: Request) => any;
  now?: () => Date;
  log?: (event: Record<string, unknown>) => void;
};

const defaultDependencies: AuthorizedDataDependencies = { createClient: createClientFromRequest };

class SafeDataError extends Error {
  constructor(public status: number, message: string, public code: string) { super(message); }
}

function errorResponse(error: SafeDataError) {
  return Response.json({ error: error.message, code: error.code }, { status: error.status });
}

function pick(record: any, fields: string[]) {
  return Object.fromEntries(fields.filter((field) => record?.[field] !== undefined).map((field) => [field, record[field]]));
}

function baseFields(resource: string) {
  return ["id", ...(WRITE_FIELDS[resource] || []), "arquivado", "arquivado_em", "arquivado_por", "motivo_arquivamento", "created_date", "updated_date", "created_by"];
}

function projectRecord(resource: string, record: any, profile: any) {
  const role = normalizeRole(profile?.papel);
  if (role === "admin") return { ...record };
  if (resource === "Cliente") {
    const commercial = canAccessModule(profile, "clientes") || canAccessModule(profile, "propostas_ia");
    return pick(record, commercial ? COMMERCIAL_CLIENT_FIELDS : OPERATIONAL_CLIENT_FIELDS);
  }
  if (resource === "Catalogo") {
    const commercial = canAccessModule(profile, "propostas_ia");
    return pick(record, commercial ? baseFields(resource) : OPERATIONAL_CATALOG_FIELDS);
  }
  if (resource === "CicloMensal") {
    return pick(record, ["id", "nome_ciclo", "cliente_id", "produto_id", "mes_referencia", "prazo_do_mes", "status_do_ciclo", "status_source", "status_override_ativo", "status_override_em", "status_automatico_calculado", "status_recalculado_em", "status_recalculo_motivo", "saude_do_ciclo", "percentual_do_ciclo", "total_tarefas", "tarefas_concluidas", "observacoes_pendencias", "descricao", "responsavel_id", "link_aprovacao", "pasta_drive", "driveFolderId", "driveYearFolderId", "driveRoteirosFolderId", "driveBrutosFolderId", "driveVideoFolderId", "driveFotosFolderId", "driveProjetosFolderId", "driveEntregaveisFolderId", "driveStructureStatus", "driveStructureSyncedAt", "arquivado", "arquivado_em", "created_date", "updated_date"]);
  }
  if (resource === "Tarefa") return pick(record, baseFields(resource).filter((field) => field !== "orcamento"));
  if (resource === "PecaConteudo") return pick(record, baseFields(resource));
  if (resource === "Trabalho") return pick(record, baseFields(resource));
  return pick(record, baseFields(resource));
}

function requireResource(resource: unknown) {
  const normalized = String(resource || "");
  if (!RESOURCES.has(normalized)) throw new SafeDataError(400, "Recurso não permitido.", "RESOURCE_NOT_ALLOWED");
  return normalized;
}

function requireRead(profile: any, resource: string) {
  if (!canPerform(profile, "read", resource)) throw new SafeDataError(403, "Acesso negado.", "FORBIDDEN");
}

function normalizePayload(resource: string, payload: unknown, profile: any) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new SafeDataError(400, "Dados inválidos.", "INVALID_PAYLOAD");
  }
  const allowed = new Set(WRITE_FIELDS[resource] || []);
  const entries = Object.entries(payload as Record<string, unknown>).filter(([, value]) => value !== undefined);
  const forbidden = entries.find(([field]) => !allowed.has(field));
  if (forbidden) throw new SafeDataError(400, `Campo não permitido: ${forbidden[0]}.`, "FIELD_NOT_ALLOWED");
  if (normalizeRole(profile?.papel) !== "admin") {
    const sensitive = resource === "CicloMensal" ? new Set(["contrato_id", "orcamento"]) : resource === "Tarefa" ? new Set(["orcamento"]) : new Set<string>();
    const denied = entries.find(([field]) => sensitive.has(field));
    if (denied) throw new SafeDataError(403, "Campo financeiro ou contratual não permitido para este perfil.", "SENSITIVE_FIELD_FORBIDDEN");
  }
  return Object.fromEntries(entries);
}

function actorIdentifier(user: any) {
  return String(user?.id || "usuario-autenticado");
}

async function appendEvent(entities: any, input: { resource: string; id: string; action: string; actor: string }, now: () => Date) {
  const timestamp = now().toISOString();
  return entities.EventoSistema.create({
    entidade: input.resource, registro_id: input.id, acao: input.action === "create" ? "create" : "update",
    dados_anteriores: "{}",
    dados_posteriores: JSON.stringify({ operacao: input.action, ator: input.actor, resultado: "sucesso", timestamp }),
    usuario_id: input.actor, origem: "funcao_backend", comando: `nextos_${input.action}_${input.resource}`,
    correlation_id: crypto.randomUUID(), status_processamento: "nao_aplicavel",
    processado_pelo_agente: false, data_evento: timestamp,
  });
}

async function appendDenied(entities: any, user: any, operation: string, now: () => Date) {
  const timestamp = now().toISOString();
  return entities.EventoSistema.create({
    entidade: "UsuarioAcesso", registro_id: actorIdentifier(user), acao: "permission_denied",
    dados_anteriores: "{}", dados_posteriores: JSON.stringify({ operacao: operation, ator: actorIdentifier(user), resultado: "negado", codigo: "FORBIDDEN", timestamp }),
    usuario_id: actorIdentifier(user), origem: "funcao_backend", comando: "nextosAuthorizedData",
    correlation_id: crypto.randomUUID(), status_processamento: "nao_aplicavel",
    processado_pelo_agente: false, data_evento: timestamp,
  });
}

export async function handleRequest(req: Request, deps: AuthorizedDataDependencies = defaultDependencies) {
  const base44 = deps.createClient(req);
  const now = deps.now || (() => new Date());
  let user: any = null;
  let operation = "";
  try {
    user = await base44.auth.me();
    if (!user) throw new SafeDataError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHENTICATED");
    const body = await req.json().catch(() => null);
    operation = String(body?.operation || "");
    if (!OPERATIONS.has(operation)) throw new SafeDataError(400, "Operação não permitida.", "OPERATION_NOT_ALLOWED");
    const entities = base44.asServiceRole.entities;
    const access = await resolveAccessProfile(user, entities, { now, allowBootstrap: true, touchLastAccess: false });
    if (!access.allowed || !access.rawProfile) throw new SafeDataError(403, "Acesso negado.", "FORBIDDEN");
    const profile = access.rawProfile;

    if (operation === "list_resources") {
      if (!Array.isArray(body?.resources) || body.resources.length === 0 || body.resources.length > 10) {
        throw new SafeDataError(400, "Lista de recursos inválida.", "INVALID_RESOURCES");
      }
      const resources = [...new Set(body.resources.map(requireResource))];
      const result: Record<string, unknown[]> = {};
      for (const resource of resources) {
        requireRead(profile, resource);
        const rows = await entities[resource].list(String(body?.sort?.[resource] || "-created_date"), 500);
        result[resource] = (Array.isArray(rows) ? rows : []).map((record: any) => projectRecord(resource, record, profile));
      }
      return Response.json({ resources: result });
    }

    const resource = requireResource(body?.resource);
    if (operation === "get_record") {
      requireRead(profile, resource);
      const id = String(body?.id || "").trim();
      if (!id) throw new SafeDataError(400, "Registro não informado.", "RECORD_ID_REQUIRED");
      const record = await entities[resource].get(id).catch(() => null);
      if (!record) throw new SafeDataError(404, "Registro não encontrado.", "RECORD_NOT_FOUND");
      return Response.json({ record: projectRecord(resource, record, profile) });
    }

    const action = String(body?.action || "");
    if (!["create", "update", "archive", "restore", "approve", "publish"].includes(action)) {
      throw new SafeDataError(400, "Ação não permitida.", "ACTION_NOT_ALLOWED");
    }
    if (!canPerform(profile, action, resource)) throw new SafeDataError(403, "Acesso negado.", "FORBIDDEN");
    const entity = entities[resource];
    let record: any;
    if (action === "create") {
      record = await entity.create(normalizePayload(resource, body?.data, profile));
    } else {
      const id = String(body?.id || "").trim();
      if (!id) throw new SafeDataError(400, "Registro não informado.", "RECORD_ID_REQUIRED");
      const current = await entity.get(id).catch(() => null);
      if (!current) throw new SafeDataError(404, "Registro não encontrado.", "RECORD_NOT_FOUND");
      if (action === "archive") {
        record = await entity.update(id, { arquivado: true, arquivado_em: now().toISOString(), arquivado_por: actorIdentifier(user), motivo_arquivamento: String(body?.reason || "").trim().slice(0, 500) });
      } else if (action === "restore") {
        record = await entity.update(id, { arquivado: false, arquivado_em: "", arquivado_por: "", motivo_arquivamento: "" });
      } else if (action === "approve" && resource === "PecaConteudo") {
        record = await entity.update(id, { status_da_peca: "aprovado", status_source: "manual", status_override_ativo: true, status_override_por: actorIdentifier(user), status_override_em: now().toISOString() });
      } else if (action === "publish" && resource === "PecaConteudo") {
        record = await entity.update(id, { status_da_peca: "publicado", publicado: true, data_publicacao_real: now().toISOString().slice(0, 10), status_source: "manual", status_override_ativo: true, status_override_por: actorIdentifier(user), status_override_em: now().toISOString() });
      } else {
        record = await entity.update(id, normalizePayload(resource, body?.data, profile));
      }
    }
    await appendEvent(entities, { resource, id: String(record.id), action, actor: actorIdentifier(user) }, now);
    return Response.json({ record: projectRecord(resource, record, profile) });
  } catch (caught) {
    const error = caught instanceof SafeDataError
      ? caught
      : new SafeDataError(500, "Não foi possível concluir a operação.", "AUTHORIZED_DATA_FAILED");
    if (error.status === 403 && user?.id) {
      await appendDenied(base44.asServiceRole.entities, user, operation, now).catch(() => undefined);
    }
    if (deps.log) deps.log({ function: "nextosAuthorizedData", status: error.status, code: error.code });
    return errorResponse(error);
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
