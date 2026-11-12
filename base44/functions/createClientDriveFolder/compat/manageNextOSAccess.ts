import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import {
  NEXTOS_MODULES,
  PLAN_MAX_MODULES,
  PLAN_USER_LIMITS,
  RESPONSIBILITY_CATEGORIES,
  ROLE_MAX_MODULES,
  canPerform,
  normalizeEmail,
  normalizeRole,
  normalizeStringList,
  planHasCapability,
  policyMetadata,
  matchingProfiles,
  publicAccessProfile,
  resolveAccessProfile,
} from "../lib/nextos-access.ts";
import { publicResponsibleProfile } from "../lib/responsible-users.ts";

function sanitizeWorkspaceExportValue(value: any): any {
  if (Array.isArray(value)) return value.map(sanitizeWorkspaceExportValue);
  if (!value || typeof value !== "object") return value;
  const blockedExact = new Set(["session_hash", "ip_hash"]);
  const blockedKey = /(?:^|_)(token|secret|ciphertext|cipher|password|senha|credential)(?:_|$)/i;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !blockedExact.has(key) && !blockedKey.test(key))
    .map(([key, item]) => [key, sanitizeWorkspaceExportValue(item)]));
}

const OPERATIONS = new Set([
  "resolve_current_access", "list_my_workspaces", "export_workspace_page", "list_my_saas_requests", "create_saas_request", "append_client_audit_event", "append_ai_history_event", "list_access_profiles", "list_responsible_directory", "create_access_profile",
  "update_access_profile", "suspend", "reactivate", "revoke",
  "record_native_invite", "invite_native_user", "retry_native_invite", "remove_native_user",
]);

export type ManageAccessDependencies = {
  createClient: (request: Request) => any;
  now?: () => Date;
  log?: (event: Record<string, unknown>) => void;
};

const defaultDependencies: ManageAccessDependencies = {
  createClient: createClientFromRequest,
  log: (event) => console.error(JSON.stringify(event)),
};

class SafeAccessError extends Error {
  constructor(public status: number, message: string, public code: string) {
    super(message);
  }
}

function responseError(error: SafeAccessError) {
  return Response.json({ error: error.message, code: error.code }, { status: error.status });
}

function safeCauseMetadata(caught: unknown) {
  const error = caught as any;
  let dataText = "";
  try {
    dataText = JSON.stringify(error?.data || "");
  } catch {
    dataText = "";
  }
  const evidence = `${String(error?.message || "")} ${String(error?.code || "")} ${dataText}`.toLowerCase();
  const headers = error?.originalError?.response?.headers ?? error?.response?.headers;
  const retryAfterRaw = headers?.get?.("retry-after") ?? headers?.["retry-after"];
  const retryAfter = Number(retryAfterRaw);
  return {
    causeCategory: /credit|quota|billing/.test(evidence)
      ? "quota"
      : /rate.?limit|too many requests/.test(evidence)
        ? "rate_limit"
        : undefined,
    causeRetryAfter: Number.isFinite(retryAfter) ? retryAfter : undefined,
  };
}

function safeName(value: unknown) {
  const name = String(value || "").trim();
  if (!name || name.length > 160) throw new SafeAccessError(400, "Nome inválido.", "INVALID_NAME");
  return name;
}

function safeNotes(value: unknown) {
  return String(value || "").trim().slice(0, 2000);
}

function validateEmail(value: unknown) {
  const email = normalizeEmail(value);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new SafeAccessError(400, "E-mail inválido.", "INVALID_EMAIL");
  }
  return email;
}

const WHATSAPP_NOTIFICATION_TYPES = [
  "tarefas", "agenda", "aprovacoes", "entregaveis", "financeiro", "contratos", "ciclos", "projetos", "comercial",
] as const;

function normalizeWhatsAppNumber(value: unknown) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return "";
  const normalized = digits.startsWith("55") || ![10, 11].includes(digits.length) ? digits : `55${digits}`;
  if (normalized.length < 10 || normalized.length > 15) {
    throw new SafeAccessError(400, "Número de WhatsApp inválido.", "INVALID_WHATSAPP_NUMBER");
  }
  return normalized;
}

function normalizedWhatsAppNotificationTypes(values: unknown, enabled = false) {
  if (values === undefined || values === null) return enabled ? [...WHATSAPP_NOTIFICATION_TYPES] : [];
  if (!Array.isArray(values)) {
    throw new SafeAccessError(400, "Preferências de notificação inválidas.", "INVALID_WHATSAPP_NOTIFICATION_TYPE");
  }
  const allowed = new Set<string>(WHATSAPP_NOTIFICATION_TYPES);
  const normalized = [...new Set(values.map((item) => String(item || "").trim()).filter(Boolean))];
  if (normalized.some((item) => !allowed.has(item))) {
    throw new SafeAccessError(400, "Há um tipo de notificação do WhatsApp inválido.", "INVALID_WHATSAPP_NOTIFICATION_TYPE");
  }
  return normalized;
}

async function ensureUniqueWhatsAppNumber(entities: any, phone: string, empresaId: string, exceptId = "") {
  if (!phone) return;
  const rows = await filter(entities.UsuarioAcesso, { empresa_id: empresaId });
  const duplicate = rows.find((item: any) => item?.arquivado !== true
    && String(item.id || "") !== exceptId
    && normalizeWhatsAppNumber(item.whatsapp_numero_autorizado) === phone);
  if (duplicate) {
    throw new SafeAccessError(409, "Este número de WhatsApp já está vinculado a outro usuário desta empresa.", "WHATSAPP_NUMBER_ALREADY_AUTHORIZED");
  }
}

async function filter(entity: any, query: Record<string, unknown>) {
  const rows = await entity.filter(query, "-updated_date", 500);
  return Array.isArray(rows) ? rows : [];
}

async function nativeUsers(entities: any) {
  const rows = await entities.User.list("-created_date", 500);
  return Array.isArray(rows) ? rows : [];
}

function linkedNativeUser(profile: any, users: any[]) {
  const profileEmail = normalizeEmail(profile?.email_normalizado);
  return users.find((nativeUser) =>
    (profile?.user_id && String(nativeUser?.id || "") === String(profile.user_id)) ||
    normalizeEmail(nativeUser?.email) === profileEmail
  ) || null;
}

function publicProfileForCompany(profile: any, companyPlan: unknown) {
  return publicAccessProfile({ ...profile, empresa_plano: String(companyPlan || "business") });
}

async function listProfiles(entities: any, empresaId: string, companyPlan: string) {
  const rows = await entities.UsuarioAcesso.filter({ empresa_id: empresaId }, "-created_date", 500);
  const users = await nativeUsers(entities);
  return (Array.isArray(rows) ? rows : []).filter((profile) => profile?.arquivado !== true).map((profile) => ({
    ...publicProfileForCompany(profile, companyPlan),
    criado_por: String(profile.criado_por || ""),
    criado_em: String(profile.criado_em || ""),
    ativado_em: String(profile.ativado_em || ""),
    suspenso_em: String(profile.suspenso_em || ""),
    revogado_em: String(profile.revogado_em || ""),
    observacoes: String(profile.observacoes || ""),
    whatsapp_numero_autorizado: String(profile.whatsapp_numero_autorizado || ""),
    whatsapp_agente_habilitado: profile.whatsapp_agente_habilitado === true,
    whatsapp_notificacoes_habilitadas: profile.whatsapp_notificacoes_habilitadas === true,
    whatsapp_notificacoes_tipos: Array.isArray(profile.whatsapp_notificacoes_tipos) ? profile.whatsapp_notificacoes_tipos : [],
    whatsapp_supervisor_geral: profile.whatsapp_supervisor_geral === true,
    arquivado: profile.arquivado === true,
    nativeAccount: (() => {
      const nativeUser = linkedNativeUser(profile, users);
      return nativeUser ? {
        id: String(nativeUser.id || ""),
        email: normalizeEmail(nativeUser.email),
        full_name: String(nativeUser.full_name || ""),
        role: String(nativeUser.role || "user").toLowerCase(),
      } : null;
    })(),
  }));
}

async function listResponsibleDirectory(entities: any, empresaId: string) {
  const rows = await entities.UsuarioAcesso.filter({ empresa_id: empresaId }, "nome", 500);
  return (Array.isArray(rows) ? rows : [])
    .filter((profile) => profile?.arquivado !== true)
    .map(publicResponsibleProfile)
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

async function getProfile(entities: any, id: unknown, empresaId: string) {
  const targetId = String(id || "").trim();
  if (!targetId) throw new SafeAccessError(400, "Perfil de acesso não informado.", "PROFILE_ID_REQUIRED");
  const profile = await entities.UsuarioAcesso.get(targetId).catch(() => null);
  if (!profile || String(profile.empresa_id || "") !== empresaId || profile.arquivado === true) throw new SafeAccessError(404, "Perfil de acesso não encontrado.", "PROFILE_NOT_FOUND");
  return profile;
}

async function ensureUniqueEmail(entities: any, email: string, empresaId: string, exceptId = "", includeRevoked = false) {
  const matches = (await filter(entities.UsuarioAcesso, { email_normalizado: email }))
    .filter((item: any) => item.id !== exceptId && item.arquivado !== true && (includeRevoked || item.status !== "revogado"));
  if (matches.some((item: any) => String(item.empresa_id || "") !== empresaId)) {
    throw new SafeAccessError(409, "Este e-mail já pertence a outra empresa no Next OS.", "EMAIL_ALREADY_IN_ANOTHER_COMPANY");
  }
  if (matches.length > 0) {
    const previouslyRevoked = includeRevoked && matches.every((item: any) => item.status === "revogado");
    throw new SafeAccessError(409,
      previouslyRevoked ? "Este e-mail já possui um perfil revogado. Reative o perfil existente em Usuários, em vez de criar outro." : "Já existe uma autorização para este e-mail.",
      previouslyRevoked ? "EMAIL_PREVIOUSLY_AUTHORIZED" : "EMAIL_ALREADY_AUTHORIZED");
  }
}

function normalizedModules(roleValue: unknown, values: unknown, companyPlanValue: unknown) {
  const role = normalizeRole(roleValue);
  if (!role) throw new SafeAccessError(400, "Papel inválido.", "INVALID_ROLE");
  const requested = normalizeStringList(values, NEXTOS_MODULES);
  const roleMaximum = new Set(ROLE_MAX_MODULES[role]);
  const companyPlan = String(companyPlanValue || "business").trim().toLowerCase();
  const planMaximum = new Set(PLAN_MAX_MODULES[companyPlan] || PLAN_MAX_MODULES.business);
  if (Array.isArray(values) && requested.length !== new Set(values.map(String)).size) {
    throw new SafeAccessError(400, "Há módulo inválido ou duplicado.", "INVALID_MODULE");
  }
  if (requested.some((module) => !roleMaximum.has(module))) {
    throw new SafeAccessError(400, "Um módulo solicitado está fora do limite do papel.", "MODULE_OUTSIDE_ROLE");
  }
  if (requested.some((module) => !planMaximum.has(module))) {
    throw new SafeAccessError(403, "Um módulo solicitado não está disponível no plano desta empresa.", "MODULE_OUTSIDE_PLAN");
  }
  const allowed = ROLE_MAX_MODULES[role].filter((module) => planMaximum.has(module));
  return role === "admin" ? allowed : requested;
}

function normalizedCategories(values: unknown) {
  const normalized = normalizeStringList(values, RESPONSIBILITY_CATEGORIES);
  if (Array.isArray(values) && normalized.length !== new Set(values.map(String)).size) {
    throw new SafeAccessError(400, "Há categoria inválida ou duplicada.", "INVALID_CATEGORY");
  }
  return normalized;
}

async function activeAdmins(entities: any, empresaId: string) {
  const rows = await filter(entities.UsuarioAcesso, { papel: "admin", empresa_id: empresaId });
  return rows.filter((item: any) => item.status === "ativo" && item.arquivado !== true);
}

async function protectLastAdmin(entities: any, target: any, next: { papel?: string; status?: string }, empresaId: string) {
  if (target.papel !== "admin" || target.status !== "ativo") return;
  const remainsAdmin = (next.papel ?? target.papel) === "admin" && (next.status ?? target.status) === "ativo";
  if (remainsAdmin) return;
  const admins = await activeAdmins(entities, empresaId);
  if (admins.filter((item: any) => item.id !== target.id).length === 0) {
    throw new SafeAccessError(409, "O último administrador ativo não pode ser removido, suspenso ou rebaixado.", "LAST_ACTIVE_ADMIN");
  }
}

function requireNativeAdmin(user: any) {
  if (String(user?.role || "").toLowerCase() !== "admin") {
    throw new SafeAccessError(403, "A operação exige um administrador nativo Base44.", "NATIVE_ADMIN_REQUIRED");
  }
}

function protectSelfAccessChange(user: any, target: any, operation: string, nextRole?: string) {
  const sameUser = String(target?.user_id || "") === String(user?.id || "") ||
    normalizeEmail(target?.email_normalizado) === normalizeEmail(user?.email);
  const removesOwnAccess = ["suspend", "revoke"].includes(operation) ||
    (operation === "update_access_profile" && target?.papel === "admin" && nextRole !== "admin");
  if (sameUser && removesOwnAccess) {
    throw new SafeAccessError(409, "Você não pode suspender, revogar ou rebaixar o próprio acesso.", "SELF_ACCESS_CHANGE_FORBIDDEN");
  }
}

async function appendAccessEvent(entities: any, input: {
  empresaId: string; action: string; targetId: string; actorId: string; command: string; result?: string;
  role?: string; modules?: string[]; code?: string;
}, now: () => Date) {
  const timestamp = now().toISOString();
  const snapshot = JSON.stringify({
    papel: input.role || "", modulos: input.modules || [], operacao: input.command,
    ator: input.actorId, resultado: input.result || "sucesso", codigo: input.code || "", timestamp,
  });
  return entities.EventoSistema.create({
    empresa_id: input.empresaId,
    entidade: "UsuarioAcesso", registro_id: input.targetId || input.actorId,
    acao: input.action, dados_anteriores: "{}", dados_posteriores: snapshot,
    usuario_id: input.actorId, origem: "funcao_backend", comando: input.command,
    correlation_id: crypto.randomUUID(), status_processamento: "nao_aplicavel",
    processado_pelo_agente: false, data_evento: timestamp,
  });
}

function requireAdmin(access: any) {
  if (!access?.allowed || !canPerform(access.rawProfile, "manage_users", "UsuarioAcesso")) {
    throw new SafeAccessError(403, "Acesso negado.", "FORBIDDEN");
  }
}

export async function handleRequest(req: Request, deps: ManageAccessDependencies = defaultDependencies) {
  const base44 = deps.createClient(req);
  const now = deps.now || (() => new Date());
  let user: any = null;
  let body: any = null;
  let operation = "";
  let stage = "authenticate";
  let empresaId = "";
  try {
    user = await base44.auth.me();
    if (!user) throw new SafeAccessError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHENTICATED");
    stage = "parse_request";
    body = await req.json().catch(() => null);
    operation = String(body?.operation || "");
    if (!OPERATIONS.has(operation)) throw new SafeAccessError(400, "Operação não permitida.", "OPERATION_NOT_ALLOWED");
    stage = "resolve_profile";
    const entities = base44.asServiceRole.entities;

    if (operation === "list_my_workspaces") {
      const matches = await matchingProfiles(entities, String(user.id || ""), normalizeEmail(user.email));
      const usable = matches.filter((item: any) => item?.arquivado !== true && item?.status !== "revogado");
      const byCompany = new Map<string, any>();
      for (const profile of usable) {
        const companyId = String(profile?.empresa_id || "").trim();
        if (!companyId || byCompany.has(companyId)) continue;
        const company = await entities.Empresa.get(companyId).catch(() => null);
        if (!company || company.arquivado === true) continue;
        const billingRecovery = company.status === "suspensa" && String(company.suspensao_motivo || "") === "inadimplencia_saas";
        if (company.status !== "ativa" && !billingRecovery) continue;
        byCompany.set(companyId, {
          empresaId: companyId,
          nome: String(company.nome_fantasia || company.nome || "Empresa"),
          plano: String(company.plano || ""),
          status: String(company.status || ""),
          billingRecoveryOnly: billingRecovery,
          papel: String(profile.papel || ""),
          profileStatus: String(profile.status || ""),
        });
      }
      return Response.json({ workspaces: [...byCompany.values()] });
    }

    const access = await resolveAccessProfile(user, entities, { now, allowBootstrap: true, touchLastAccess: true, empresaId: String(body?.empresaId || "") });
    empresaId = String(access.rawProfile?.empresa_id || "");
    stage = "dispatch_operation";

    if (operation === "resolve_current_access") {
      return Response.json({
        allowed: access.allowed, reason: access.reason, accessProfile: access.profile,
        policy: policyMetadata(access.company?.plano), nativeAdmin: String(user.role || "").toLowerCase() === "admin",
        nativeInviteSupported: true, nativeInviteRequiresNativeAdmin: false,
        nativeResendSupported: true, nativeRemovalSupported: true,
      });
    }

    if (operation === "export_workspace_page") {
      const adminAllowed = (access.allowed === true || access.reason === "billing_recovery")
        && normalizeRole(access.rawProfile?.papel) === "admin";
      if (!adminAllowed) throw new SafeAccessError(403, "Apenas o administrador pode exportar os dados do workspace.", "FORBIDDEN");

      const allowedResources = new Set([
        "Empresa", "AppConfig", "UsuarioAcesso", "Cliente", "Catalogo", "Contrato", "ContratoDocumento",
        "ContratoAceiteEletronico", "Projeto", "CicloMensal", "Tarefa", "ApontamentoHora",
        "Agenda", "PecaConteudo", "Financeiro", "Patrimonio", "SimulacaoDivisao", "Trabalho",
        "MidiaPortfolio", "ConversaIA", "MensagemIA", "RoteiroGeracao", "SocialChannel",
        "SocialPublication", "SolicitacaoSaaS",
      ]);
      const resource = String(body?.resource || "").trim();
      if (!allowedResources.has(resource)) {
        throw new SafeAccessError(400, "Recurso não disponível para exportação.", "INVALID_EXPORT_RESOURCE");
      }
      if (resource === "Empresa") {
        return Response.json({
          resource,
          items: access.company ? [sanitizeWorkspaceExportValue(access.company)] : [],
          hasMore: false,
          nextCursor: "",
          legacyTruncated: false,
        });
      }

      const limitRaw = Number(body?.limit || 200);
      const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(500, Math.floor(limitRaw))) : 200;
      const cursor = String(body?.cursor || "").trim().slice(0, 1000);
      const entity = entities[resource];
      if (!entity?.filter) throw new SafeAccessError(500, "Recurso de exportação indisponível.", "EXPORT_RESOURCE_UNAVAILABLE");

      const page = await entity.filter(
        { empresa_id: empresaId },
        {
          sort: "created_date",
          limit,
          ...(cursor ? { cursor } : {}),
        },
      );

      if (Array.isArray(page)) {
        return Response.json({
          resource,
          items: page.map(sanitizeWorkspaceExportValue),
          hasMore: false,
          nextCursor: "",
          legacyTruncated: page.length >= limit,
        });
      }

      const items = Array.isArray(page?.items) ? page.items : null;
      if (!items) throw new SafeAccessError(502, "Resposta de exportação inválida.", "EXPORT_READ_INVALID");
      return Response.json({
        resource,
        items: items.map(sanitizeWorkspaceExportValue),
        hasMore: page?.has_more === true,
        nextCursor: String(page?.next_cursor || ""),
        legacyTruncated: false,
      });
    }

    if (operation === "append_ai_history_event") {
      if (!access.allowed || access.rawProfile?.status !== "ativo") {
        throw new SafeAccessError(403, "Acesso negado.", "FORBIDDEN");
      }
      const allowedActions = new Set([
        "criar_ciclo", "gerar_pecas", "gerar_tarefas", "criar_cobranca", "atualizar_status",
        "organizar_briefing", "revisar_tarefa", "gerar_roteiro", "gerar_resumo",
        "sugestao_prioridade", "analise_gargalo", "outro",
      ]);
      const tipoAcao = String(body?.tipo_acao || "outro").trim();
      const origem = String(body?.origem || "ia").trim();
      const status = String(body?.status || "executado").trim();
      if (!allowedActions.has(tipoAcao)) throw new SafeAccessError(400, "Tipo de ação de IA inválido.", "INVALID_AI_HISTORY_ACTION");
      if (!["ia", "automacao", "manual_assistido"].includes(origem)) throw new SafeAccessError(400, "Origem de IA inválida.", "INVALID_AI_HISTORY_ORIGIN");
      if (!["executado", "pendente", "erro", "cancelado"].includes(status)) throw new SafeAccessError(400, "Status de IA inválido.", "INVALID_AI_HISTORY_STATUS");
      const record = await entities.RegistroIA.create({
        empresa_id: empresaId,
        tipo_acao: tipoAcao,
        origem,
        descricao: String(body?.descricao || tipoAcao).trim().slice(0, 1000),
        entidade_afetada: String(body?.entidade_afetada || "").trim().slice(0, 120),
        registro_id: String(body?.registro_id || "").trim().slice(0, 180),
        registro_nome: String(body?.registro_nome || "").trim().slice(0, 300),
        status,
        precisa_aprovacao: body?.precisa_aprovacao === true,
        aprovado_por: String(body?.aprovado_por || "").trim().slice(0, 180),
        usuario_solicitante: String(user.id || ""),
        observacoes: String(body?.observacoes || "").slice(0, 5000),
        erro_detalhes: String(body?.erro_detalhes || "").slice(0, 10000),
        dados_antes: String(body?.dados_antes || "").slice(0, 60000),
        dados_depois: String(body?.dados_depois || "").slice(0, 60000),
      });
      return Response.json({ record });
    }

    if (operation === "append_client_audit_event") {
      const allowedEntities = new Set([
        "Catalogo", "Cliente", "Contrato", "CicloMensal", "Tarefa", "PecaConteudo",
        "SimulacaoDivisao", "Financeiro", "ConversaIA", "MensagemIA", "RoteiroGeracao", "Trabalho",
      ]);
      const entity = String(body?.entity || "").trim();
      const action = String(body?.action || "").trim();
      const recordId = String(body?.recordId || "").trim().slice(0, 180);
      const origin = String(body?.origin || "usuario").trim();
      const command = String(body?.command || "").trim().slice(0, 180);
      const correlationId = String(body?.correlationId || "").trim().slice(0, 180);
      const causationId = String(body?.causationId || "").trim().slice(0, 180);
      if (!access.allowed || access.rawProfile?.status !== "ativo") {
        throw new SafeAccessError(403, "Acesso negado.", "FORBIDDEN");
      }
      if (!allowedEntities.has(entity)) {
        throw new SafeAccessError(400, "Entidade de auditoria inválida.", "INVALID_AUDIT_ENTITY");
      }
      if (!["create", "update", "delete"].includes(action)) {
        throw new SafeAccessError(400, "Ação de auditoria inválida.", "INVALID_AUDIT_ACTION");
      }
      if (!recordId || !command || !correlationId) {
        throw new SafeAccessError(400, "Evento de auditoria incompleto.", "INVALID_AUDIT_EVENT");
      }
      if (!["usuario", "central_ia", "automacao", "agente", "funcao_backend"].includes(origin)) {
        throw new SafeAccessError(400, "Origem de auditoria inválida.", "INVALID_AUDIT_ORIGIN");
      }
      const beforeSnapshot = String(body?.beforeSnapshot || "").slice(0, 60000);
      const afterSnapshot = String(body?.afterSnapshot || "").slice(0, 60000);
      const timestamp = now().toISOString();
      const event = await entities.EventoSistema.create({
        empresa_id: empresaId,
        entidade: entity,
        registro_id: recordId,
        acao: action,
        dados_anteriores: beforeSnapshot,
        dados_posteriores: afterSnapshot,
        usuario_id: String(user.id || ""),
        origem: origin,
        comando: command,
        correlation_id: correlationId,
        causation_id: causationId,
        status_processamento: "nao_aplicavel",
        processado_pelo_agente: false,
        erro_processamento: "",
        data_evento: timestamp,
      });
      return Response.json({ event });
    }

    if (["list_my_saas_requests", "create_saas_request"].includes(operation)) {
      const adminAllowed = (access.allowed === true || access.reason === "billing_recovery")
        && normalizeRole(access.rawProfile?.papel) === "admin";
      if (!adminAllowed) throw new SafeAccessError(403, "Apenas o administrador da empresa pode acessar suporte e encerramento.", "FORBIDDEN");
      if (operation === "list_my_saas_requests") {
        const rows = await entities.SolicitacaoSaaS.filter({ empresa_id: empresaId }, "-criado_em", 100);
        const requests = (Array.isArray(rows) ? rows : [])
          .filter((item: any) => item?.arquivado !== true)
          .map((item: any) => ({
            id: String(item.id || ""),
            protocolo: String(item.protocolo || ""),
            tipo: String(item.tipo || ""),
            assunto: String(item.assunto || ""),
            mensagem: String(item.mensagem || ""),
            status: String(item.status || ""),
            prioridade: String(item.prioridade || "normal"),
            resposta: String(item.resposta || ""),
            criado_em: String(item.criado_em || item.created_date || ""),
            atualizado_em: String(item.atualizado_em || item.updated_date || ""),
            resolvido_em: String(item.resolvido_em || ""),
          }));
        return Response.json({ requests });
      }

      const tipo = String(body?.tipo || "").trim();
      if (!["suporte", "exportacao_dados", "encerramento_workspace"].includes(tipo)) {
        throw new SafeAccessError(400, "Tipo de solicitação inválido.", "INVALID_SAAS_REQUEST_TYPE");
      }
      if (tipo === "exportacao_dados") {
        const existingRows = await entities.SolicitacaoSaaS.filter({ empresa_id: empresaId, tipo: "exportacao_dados" }, "-criado_em", 20);
        const existing = (Array.isArray(existingRows) ? existingRows : []).find((item: any) =>
          item?.arquivado !== true && ["aberto", "em_andamento"].includes(String(item?.status || "")));
        if (existing) return Response.json({ request: existing, alreadyOpen: true });
      }
      if (tipo === "encerramento_workspace") {
        const expected = `ENCERRAR ${String(access.company?.nome || "").trim()}`;
        if (String(body?.confirmation || "").trim() !== expected) {
          throw new SafeAccessError(400, `Para solicitar o encerramento, digite exatamente: ${expected}`, "WORKSPACE_CLOSURE_CONFIRMATION_REQUIRED");
        }
        const existingRows = await entities.SolicitacaoSaaS.filter({ empresa_id: empresaId, tipo: "encerramento_workspace" }, "-criado_em", 20);
        const existing = (Array.isArray(existingRows) ? existingRows : []).find((item: any) =>
          item?.arquivado !== true && ["aberto", "em_andamento"].includes(String(item?.status || "")));
        if (existing) return Response.json({ request: existing, alreadyOpen: true });
      }

      const assunto = tipo === "encerramento_workspace"
        ? "Solicitação de encerramento do workspace"
        : tipo === "exportacao_dados"
          ? "Solicitação de exportação integral de dados"
          : String(body?.assunto || "").trim().slice(0, 180);
      const mensagem = String(body?.mensagem || "").trim().slice(0, 5000);
      if (tipo === "suporte" && assunto.length < 3) {
        throw new SafeAccessError(400, "Informe o assunto do chamado.", "SUPPORT_SUBJECT_REQUIRED");
      }
      if (mensagem.length < 5) {
        throw new SafeAccessError(400, "Descreva a solicitação com mais detalhes.", "SUPPORT_MESSAGE_REQUIRED");
      }
      const timestamp = now().toISOString();
      const dateKey = timestamp.slice(0, 10).replaceAll("-", "");
      const protocolo = `NX-${dateKey}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const created = await entities.SolicitacaoSaaS.create({
        empresa_id: empresaId,
        protocolo,
        tipo,
        assunto,
        mensagem,
        status: "aberto",
        prioridade: tipo === "encerramento_workspace" ? "alta" : "normal",
        solicitante_usuario_id: String(user.id || ""),
        solicitante_nome: String(user.full_name || access.rawProfile?.nome || "").slice(0, 160),
        solicitante_email: normalizeEmail(user.email),
        resposta: "",
        criado_em: timestamp,
        atualizado_em: timestamp,
        resolvido_em: "",
        arquivado: false,
      });
      await appendAccessEvent(entities, {
        empresaId,
        action: tipo === "encerramento_workspace" ? "workspace_closure_requested" : tipo === "exportacao_dados" ? "workspace_full_export_requested" : "saas_support_requested",
        targetId: String(created.id || protocolo),
        actorId: String(user.id || ""),
        command: operation,
      }, now).catch(() => undefined);
      return Response.json({ request: created, alreadyOpen: false });
    }

    if (operation === "list_responsible_directory") {
      const resource = String(body?.resource || "");
      if (!["Tarefa", "PecaConteudo", "Projeto", "CicloMensal", "Cliente", "Contrato", "Financeiro"].includes(resource)) {
        throw new SafeAccessError(400, "Área de responsabilidade inválida.", "INVALID_RESPONSIBLE_RESOURCE");
      }
      if (!access.allowed || !access.rawProfile || !canPerform(access.rawProfile, "read", resource)) {
        throw new SafeAccessError(403, "Acesso negado.", "FORBIDDEN");
      }
      return Response.json({ profiles: await listResponsibleDirectory(entities, empresaId), policy: policyMetadata(access.company?.plano) });
    }

    requireAdmin(access);
    if (operation === "list_access_profiles") {
      return Response.json({ profiles: await listProfiles(entities, empresaId, String(access.company?.plano || "business")), policy: policyMetadata(access.company?.plano) });
    }

    if (operation === "create_access_profile") {
      const email = validateEmail(body?.email);
      // Perfil revogado continua reservando o e-mail ate ser reativado.
      // Perfis arquivados sao historicos e nao devem bloquear o registro canonico.
      await ensureUniqueEmail(entities, email, empresaId, "", true);
      const company = access.company;
      const companyProfiles = await filter(entities.UsuarioAcesso, { empresa_id: empresaId });
      const currentUsers = companyProfiles.filter((item: any) => item.arquivado !== true && item.status !== "revogado").length;
      const companyPlan = String(company?.plano || "business").trim().toLowerCase();
      const planLimit = PLAN_USER_LIMITS[companyPlan] ?? PLAN_USER_LIMITS.business;
      const storedLimit = Number(company?.limite_usuarios);
      const limit = planLimit === 0
        ? 0
        : Math.max(1, Math.min(Number.isFinite(storedLimit) && storedLimit > 0 ? storedLimit : planLimit, planLimit));
      if (limit > 0 && currentUsers >= limit) throw new SafeAccessError(409, `O limite de ${limit} usuário(s) do plano foi atingido.`, "COMPANY_USER_LIMIT_REACHED");
      const role = normalizeRole(body?.papel);
      if (!role) throw new SafeAccessError(400, "Papel inválido.", "INVALID_ROLE");
      const whatsappNumber = normalizeWhatsAppNumber(body?.whatsapp_numero_autorizado);
      const whatsappEnabled = body?.whatsapp_agente_habilitado === true;
      const whatsappNotificationsEnabled = body?.whatsapp_notificacoes_habilitadas === true;
      if (whatsappNotificationsEnabled && !planHasCapability(companyPlan, "whatsapp")) {
        throw new SafeAccessError(403, "As notificações integradas ao WhatsApp estão disponíveis a partir do plano Business.", "WHATSAPP_PLAN_REQUIRED");
      }
      if (whatsappEnabled && !planHasCapability(companyPlan, "whatsapp_agent")) {
        throw new SafeAccessError(403, "O agente de IA no WhatsApp está disponível a partir do plano Pro.", "WHATSAPP_AGENT_PLAN_REQUIRED");
      }
      const whatsappNotificationTypes = normalizedWhatsAppNotificationTypes(body?.whatsapp_notificacoes_tipos, whatsappNotificationsEnabled);
      const whatsappSupervisor = role === "admin" && body?.whatsapp_supervisor_geral === true;
      if ((whatsappEnabled || whatsappNotificationsEnabled) && !whatsappNumber) {
        throw new SafeAccessError(400, "Informe o WhatsApp do usuário antes de habilitar o agente ou as notificações.", "WHATSAPP_NUMBER_REQUIRED");
      }
      await ensureUniqueWhatsAppNumber(entities, whatsappNumber, empresaId);
      const timestamp = now().toISOString();
      const created = await entities.UsuarioAcesso.create({
        empresa_id: empresaId,
        user_id: "", email_normalizado: email, nome: safeName(body?.nome || email),
        status: "convidado", papel: role, modulos_habilitados: normalizedModules(role, body?.modulos_habilitados, company?.plano),
        categorias_responsabilidade: normalizedCategories(body?.categorias_responsabilidade),
        whatsapp_numero_autorizado: whatsappNumber, whatsapp_agente_habilitado: whatsappEnabled,
        whatsapp_notificacoes_habilitadas: whatsappNotificationsEnabled,
        whatsapp_notificacoes_tipos: whatsappNotificationTypes,
        whatsapp_supervisor_geral: whatsappSupervisor,
        criado_por: String(user.id), criado_em: timestamp, ativado_em: "", suspenso_em: "",
        revogado_em: "", ultimo_acesso_em: "", observacoes: safeNotes(body?.observacoes), arquivado: false,
      });
      // Rechecagem apos gravar: em chamadas concorrentes o primeiro filtro pode
      // nao encontrar o cadastro ainda em criacao. Um vencedor deterministico
      // evita que duas solicitacoes legitimas permaneçam ativas.
      const contenders = (await filter(entities.UsuarioAcesso, { email_normalizado: email }))
        .filter((item: any) => item.arquivado !== true && item.status !== "revogado")
        .sort((left: any, right: any) => String(left.criado_em || left.created_date || "").localeCompare(String(right.criado_em || right.created_date || ""))
          || String(left.id).localeCompare(String(right.id)));
      const conflictingTenant = contenders.some((item: any) => String(item.empresa_id || "") !== empresaId);
      if (conflictingTenant || (contenders.length > 1 && String(contenders[0]?.id || "") !== String(created.id))) {
        await entities.UsuarioAcesso.update(created.id, {
          arquivado: true, status: "revogado", revogado_em: now().toISOString(),
        });
        throw new SafeAccessError(409,
          conflictingTenant ? "Este e-mail já pertence a outra empresa no Next OS." : "Já existe uma autorização para este e-mail.",
          conflictingTenant ? "EMAIL_ALREADY_IN_ANOTHER_COMPANY" : "EMAIL_ALREADY_AUTHORIZED");
      }
      await appendAccessEvent(entities, { empresaId, action: "access_profile_created", targetId: created.id, actorId: String(user.id), command: operation, role, modules: created.modulos_habilitados }, now);
      return Response.json({ profile: publicProfileForCompany(created, company?.plano), nativeInvitePending: true });
    }

    const target = await getProfile(entities, body?.id, empresaId);
    if (operation === "invite_native_user" || operation === "retry_native_invite") {
      const users = await nativeUsers(entities);
      const existing = linkedNativeUser(target, users);
      const alreadyInvited = Boolean(target.convite_nativo_enviado_em);
      const retry = operation === "retry_native_invite";

      if (existing) {
        const needsActivation = target.status === "convidado" || String(target.user_id || "") !== String(existing.id || "");
        const updated = needsActivation
          ? await entities.UsuarioAcesso.update(target.id, {
              user_id: String(existing.id || ""),
              status: target.status === "convidado" ? "ativo" : target.status,
              ativado_em: target.ativado_em || now().toISOString(),
              suspenso_em: target.status === "convidado" ? "" : target.suspenso_em,
              revogado_em: target.status === "convidado" ? "" : target.revogado_em,
              arquivado: target.status === "convidado" ? false : target.arquivado,
            })
          : target;
        if (needsActivation) {
          await appendAccessEvent(entities, {
            empresaId,
            action: "native_user_linked",
            targetId: target.id,
            actorId: String(user.id),
            command: operation,
            role: target.papel,
            modules: target.modulos_habilitados,
          }, now);
        }
        return Response.json({
          invited: false,
          alreadyCompleted: true,
          nativeAccountExists: true,
          profile: publicProfileForCompany(updated, access.company?.plano),
        });
      }

      if (alreadyInvited && !retry) {
        return Response.json({ invited: false, alreadyCompleted: true, profile: publicProfileForCompany(target, access.company?.plano) });
      }

      stage = retry ? "retry_native_invite" : "invite_native_user";
      try {
        // A Base44 nao expoe resend dedicado no SDK. A nova tentativa reutiliza
        // o endpoint oficial de convite e nao prova entrega do e-mail.
        await base44.users.inviteUser(normalizeEmail(target.email_normalizado), "user");
      } catch (inviteError) {
        const upstreamStatus = Number((inviteError as any)?.response?.status ?? (inviteError as any)?.status);
        if (upstreamStatus === 409) {
          throw new SafeAccessError(409, "A Base44 informa que já existe um convite ou conta para este e-mail. Confira a área de usuários da Base44 ou tente novamente pelo painel nativo.", "NATIVE_INVITE_CONFLICT");
        }
        throw new SafeAccessError(502, "A Base44 não aceitou a solicitação de convite. Tente novamente; se persistir, use o painel da Base44.", "NATIVE_INVITE_FAILED");
      }

      const sentAt = now().toISOString();
      const updated = await entities.UsuarioAcesso.update(target.id, { convite_nativo_enviado_em: sentAt });
      await appendAccessEvent(entities, { empresaId, action: retry ? "user_invite_retried" : "user_invited", targetId: target.id, actorId: String(user.id), command: operation, role: target.papel, modules: target.modulos_habilitados }, now);
      return Response.json({ invited: true, retry, alreadyCompleted: false, requestedAt: sentAt, profile: publicProfileForCompany(updated, access.company?.plano) });
    }
    if (operation === "remove_native_user") {
      requireNativeAdmin(user);
      protectSelfAccessChange(user, target, "revoke");
      if (target.status !== "revogado") {
        throw new SafeAccessError(409, "Revogue o acesso ao Next OS antes de remover a conta nativa.", "NEXTOS_REVOCATION_REQUIRED");
      }
      const expectedConfirmation = `REMOVER ${normalizeEmail(target.email_normalizado)}`;
      if (String(body?.confirmation || "").trim() !== expectedConfirmation) {
        throw new SafeAccessError(400, "A confirmação reforçada não confere.", "INVALID_NATIVE_REMOVAL_CONFIRMATION");
      }
      const users = await nativeUsers(entities);
      const nativeUser = linkedNativeUser(target, users);
      if (!nativeUser) return Response.json({ removed: false, alreadyCompleted: true, profile: publicProfileForCompany(target, access.company?.plano) });
      if (String(nativeUser.role || "").toLowerCase() === "admin") {
        const remainingNativeAdmins = users.filter((item) => String(item?.role || "").toLowerCase() === "admin" && String(item?.id || "") !== String(nativeUser.id || ""));
        if (remainingNativeAdmins.length === 0) {
          throw new SafeAccessError(409, "O último administrador nativo não pode ser removido.", "LAST_NATIVE_ADMIN");
        }
      }
      await entities.User.delete(String(nativeUser.id));
      const updated = await entities.UsuarioAcesso.update(target.id, { user_id: "" });
      await appendAccessEvent(entities, { empresaId, action: "native_user_removed", targetId: target.id, actorId: String(user.id), command: operation, role: target.papel, modules: target.modulos_habilitados }, now);
      return Response.json({ removed: true, profile: publicProfileForCompany(updated, access.company?.plano) });
    }
    if (operation === "record_native_invite") {
      if (String(user.role || "").toLowerCase() !== "admin") {
        throw new SafeAccessError(403, "Somente um administrador nativo pode registrar convite Base44.", "NATIVE_ADMIN_REQUIRED");
      }
      if (target.convite_nativo_enviado_em) {
        throw new SafeAccessError(409, "O convite nativo já foi registrado para este perfil.", "INVITE_ALREADY_RECORDED");
      }
      const updated = await entities.UsuarioAcesso.update(target.id, { convite_nativo_enviado_em: now().toISOString() });
      await appendAccessEvent(entities, { empresaId, action: "user_invited", targetId: target.id, actorId: String(user.id), command: operation, role: target.papel, modules: target.modulos_habilitados }, now);
      return Response.json({ recorded: true, profile: publicProfileForCompany(updated, access.company?.plano) });
    }
    let patch: Record<string, unknown> = {};
    let eventAction = "access_profile_updated";
    if (operation === "update_access_profile") {
      const role = normalizeRole(body?.papel ?? target.papel);
      if (!role) throw new SafeAccessError(400, "Papel inválido.", "INVALID_ROLE");
      protectSelfAccessChange(user, target, operation, role);
      await protectLastAdmin(entities, target, { papel: role }, empresaId);
      const whatsappNumber = normalizeWhatsAppNumber(body?.whatsapp_numero_autorizado ?? target.whatsapp_numero_autorizado);
      const whatsappEnabled = body?.whatsapp_agente_habilitado === undefined
        ? target.whatsapp_agente_habilitado === true
        : body.whatsapp_agente_habilitado === true;
      const whatsappNotificationsEnabled = body?.whatsapp_notificacoes_habilitadas === undefined
        ? target.whatsapp_notificacoes_habilitadas === true
        : body.whatsapp_notificacoes_habilitadas === true;
      const companyPlan = String(access.company?.plano || "business").trim().toLowerCase();
      if (whatsappNotificationsEnabled && target.whatsapp_notificacoes_habilitadas !== true && !planHasCapability(companyPlan, "whatsapp")) {
        throw new SafeAccessError(403, "As notificações integradas ao WhatsApp estão disponíveis a partir do plano Business.", "WHATSAPP_PLAN_REQUIRED");
      }
      if (whatsappEnabled && target.whatsapp_agente_habilitado !== true && !planHasCapability(companyPlan, "whatsapp_agent")) {
        throw new SafeAccessError(403, "O agente de IA no WhatsApp está disponível a partir do plano Pro.", "WHATSAPP_AGENT_PLAN_REQUIRED");
      }
      const whatsappNotificationTypes = normalizedWhatsAppNotificationTypes(
        body?.whatsapp_notificacoes_tipos ?? target.whatsapp_notificacoes_tipos,
        whatsappNotificationsEnabled,
      );
      const whatsappSupervisor = role === "admin" && (body?.whatsapp_supervisor_geral === undefined
        ? target.whatsapp_supervisor_geral === true
        : body.whatsapp_supervisor_geral === true);
      if ((whatsappEnabled || whatsappNotificationsEnabled) && !whatsappNumber) {
        throw new SafeAccessError(400, "Informe o WhatsApp do usuário antes de habilitar o agente ou as notificações.", "WHATSAPP_NUMBER_REQUIRED");
      }
      await ensureUniqueWhatsAppNumber(entities, whatsappNumber, empresaId, String(target.id));
      patch = {
        nome: safeName(body?.nome ?? target.nome), papel: role,
        modulos_habilitados: normalizedModules(role, body?.modulos_habilitados ?? target.modulos_habilitados, access.company?.plano),
        categorias_responsabilidade: normalizedCategories(body?.categorias_responsabilidade ?? target.categorias_responsabilidade),
        whatsapp_numero_autorizado: whatsappNumber, whatsapp_agente_habilitado: whatsappEnabled,
        whatsapp_notificacoes_habilitadas: whatsappNotificationsEnabled,
        whatsapp_notificacoes_tipos: whatsappNotificationTypes,
        whatsapp_supervisor_geral: whatsappSupervisor,
        observacoes: safeNotes(body?.observacoes ?? target.observacoes),
      };
    } else if (operation === "suspend") {
      protectSelfAccessChange(user, target, operation);
      await protectLastAdmin(entities, target, { status: "suspenso" }, empresaId);
      patch = { status: "suspenso", suspenso_em: now().toISOString() };
      eventAction = "user_access_suspended";
    } else if (operation === "reactivate") {
      // Revogados so retornam se nao houver outra autorizacao ativa com o mesmo e-mail.
      await ensureUniqueEmail(entities, normalizeEmail(target.email_normalizado), empresaId, target.id);
      const users = await nativeUsers(entities);
      const nativeUser = linkedNativeUser(target, users);
      if (nativeUser) {
        patch = {
          status: "ativo", user_id: String(nativeUser.id || ""),
          suspenso_em: "", revogado_em: "", arquivado: false,
        };
        eventAction = "user_access_reactivated";
      } else {
        patch = { status: "convidado", user_id: "", suspenso_em: "", revogado_em: "", arquivado: false };
        eventAction = "user_access_reactivation_pending_invite";
      }
    } else if (operation === "revoke") {
      protectSelfAccessChange(user, target, operation);
      await protectLastAdmin(entities, target, { status: "revogado" }, empresaId);
      patch = { status: "revogado", revogado_em: now().toISOString() };
      eventAction = "user_access_revoked";
    }
    const updated = await entities.UsuarioAcesso.update(target.id, patch);
    await appendAccessEvent(entities, { empresaId, action: eventAction, targetId: updated.id, actorId: String(user.id), command: operation, role: updated.papel, modules: updated.modulos_habilitados }, now);
    return Response.json({ profile: publicProfileForCompany(updated, access.company?.plano) });
  } catch (caught) {
    const error = caught instanceof SafeAccessError
      ? caught
      : new SafeAccessError(500, "Não foi possível administrar os acessos.", "ACCESS_MANAGEMENT_FAILED");
    if (user?.id) {
      const entities = base44.asServiceRole?.entities;
      if (empresaId) await appendAccessEvent(entities, {
        empresaId,
        action: error.status === 403 ? "permission_denied" : "access_operation_failed",
        targetId: String(body?.id || user.id), actorId: String(user.id),
        command: operation || "manageNextOSAccess", result: "falha", code: error.code,
      }, now).catch(() => undefined);
    }
    if (deps.log) {
      deps.log({
        function: "manageNextOSAccess",
        operation: OPERATIONS.has(operation) ? operation : "unknown",
        status: error.status,
        code: error.code,
        stage,
        cause: caught instanceof Error ? caught.name : typeof caught,
        causeStatus: Number.isFinite(Number((caught as any)?.status))
          ? Number((caught as any).status)
          : undefined,
        causeCode: typeof (caught as any)?.code === "string"
          ? String((caught as any).code).slice(0, 80)
          : undefined,
        ...safeCauseMetadata(caught),
      });
    }
    return responseError(error);
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
