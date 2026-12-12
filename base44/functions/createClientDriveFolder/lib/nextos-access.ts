export const NEXTOS_MODULES = [
  "hoje", "visao_geral", "ciclos", "tarefas", "pecas", "roteiros_ia",
  "clientes", "propostas_ia", "contratos", "financeiro", "financeiro_caixa", "central_ia_producao",
  "central_ia_comercial", "catalogo", "trabalhos", "projetos", "documentacao",
  "configuracoes", "usuarios",
] as const;

export const NEXTOS_ACTIONS = [
  "read", "create", "update", "archive", "restore", "delete", "purge",
  "approve", "publish", "manage_users", "use_ai",
] as const;

export const RESPONSIBILITY_CATEGORIES = [
  "gravacao", "edicao", "trafego_pago", "investidor", "programacao",
  "estrategia_marketing",
] as const;

export type NextOSRole = "admin" | "producao" | "comercial" | "financeiro";
export type NextOSStatus = "convidado" | "ativo" | "suspenso" | "revogado";

const ALL_MODULES = [...NEXTOS_MODULES];
const PRODUCTION_MODULES = [
  "hoje", "visao_geral", "projetos", "ciclos", "tarefas", "pecas", "roteiros_ia",
  "central_ia_producao",
];
const COMMERCIAL_MODULES = ["clientes", "propostas_ia", "contratos", "catalogo", "central_ia_comercial"];
const FINANCE_MODULES = ["financeiro", "financeiro_caixa"];

export const PLAN_MAX_MODULES: Record<string, string[]> = {
  interno: ALL_MODULES,
  start: [
    "hoje", "visao_geral", "projetos", "ciclos", "tarefas", "pecas", "roteiros_ia",
    "clientes", "propostas_ia", "contratos", "financeiro", "catalogo", "documentacao", "configuracoes", "usuarios",
  ],
  business: [
    "hoje", "visao_geral", "projetos", "ciclos", "tarefas", "pecas", "roteiros_ia",
    "clientes", "propostas_ia", "contratos", "financeiro", "financeiro_caixa", "central_ia_producao",
    "central_ia_comercial", "catalogo", "documentacao", "configuracoes", "usuarios",
  ],
  pro: [
    "hoje", "visao_geral", "projetos", "ciclos", "tarefas", "pecas", "roteiros_ia",
    "clientes", "propostas_ia", "contratos", "financeiro", "financeiro_caixa", "central_ia_producao",
    "central_ia_comercial", "catalogo", "documentacao", "configuracoes", "usuarios",
  ],
  pro_max: [
    "hoje", "visao_geral", "projetos", "ciclos", "tarefas", "pecas", "roteiros_ia",
    "clientes", "propostas_ia", "contratos", "financeiro", "financeiro_caixa", "central_ia_producao",
    "central_ia_comercial", "catalogo", "documentacao", "configuracoes", "usuarios",
  ],
};

export const PLAN_USER_LIMITS: Record<string, number> = {
  interno: 500,
  start: 2,
  business: 5,
  pro: 15,
  pro_max: 30,
};

export const PLAN_CAPABILITIES: Record<string, string[]> = {
  interno: ["social", "whatsapp", "whatsapp_agent", "mcp"],
  start: [],
  business: ["social", "whatsapp"],
  pro: ["social", "whatsapp", "whatsapp_agent", "mcp"],
  pro_max: ["social", "whatsapp", "whatsapp_agent", "mcp"],
};

export function planHasCapability(planValue: unknown, capability: string) {
  const plan = String(planValue || "").trim().toLowerCase();
  return (PLAN_CAPABILITIES[plan] || []).includes(String(capability || "").trim());
}

export const ROLE_MAX_MODULES: Record<NextOSRole, string[]> = {
  admin: ALL_MODULES,
  producao: PRODUCTION_MODULES,
  comercial: COMMERCIAL_MODULES,
  financeiro: FINANCE_MODULES,
};

const RESOURCE_MODULES: Record<string, string[]> = {
  Cliente: ["clientes", "propostas_ia", "financeiro", "hoje", "visao_geral", "projetos", "ciclos", "tarefas", "pecas", "roteiros_ia", "central_ia_producao", "central_ia_comercial"],
  Contrato: ["contratos", "ciclos", "financeiro"],
  ContratoDocumento: ["contratos"],
  Catalogo: ["catalogo", "propostas_ia", "ciclos", "financeiro"],
  AppConfig: ["configuracoes"],
  Trabalho: ["trabalhos"],
  MidiaPortfolio: ["trabalhos", "pecas"],
  Patrimonio: ["financeiro_caixa"],
  Projeto: ["projetos", "tarefas", "pecas", "financeiro"],
  CicloMensal: ["hoje", "visao_geral", "ciclos", "tarefas", "pecas", "roteiros_ia", "central_ia_producao", "financeiro"],
  Tarefa: ["hoje", "visao_geral", "ciclos", "tarefas", "pecas", "central_ia_producao"],
  ApontamentoHora: ["visao_geral", "tarefas"],
  Agenda: ["hoje", "visao_geral", "tarefas", "central_ia_producao"],
  PecaConteudo: ["hoje", "visao_geral", "ciclos", "tarefas", "pecas", "roteiros_ia", "central_ia_producao"],
  Financeiro: ["financeiro"],
  SimulacaoDivisao: ["financeiro"],
  ConversaIA: ["roteiros_ia", "propostas_ia", "central_ia_producao", "central_ia_comercial"],
  MensagemIA: ["roteiros_ia", "propostas_ia", "central_ia_producao", "central_ia_comercial"],
  RoteiroGeracao: ["roteiros_ia"],
};

const MUTABLE_BY_PRODUCTION = new Set(["Projeto", "CicloMensal", "Tarefa", "ApontamentoHora", "Agenda", "PecaConteudo", "MidiaPortfolio", "ConversaIA", "MensagemIA", "RoteiroGeracao"]);
const MUTABLE_BY_ADMIN = new Set(Object.keys(RESOURCE_MODULES));

export function normalizeEmail(value: unknown) {
  return String(value || "").trim().toLowerCase();
}

export function normalizeRole(value: unknown): NextOSRole | null {
  const role = String(value || "").trim().toLowerCase();
  return (["admin", "producao", "comercial", "financeiro"] as string[]).includes(role)
    ? role as NextOSRole
    : null;
}

export function normalizeStatus(value: unknown): NextOSStatus | null {
  const status = String(value || "").trim().toLowerCase();
  return (["convidado", "ativo", "suspenso", "revogado"] as string[]).includes(status)
    ? status as NextOSStatus
    : null;
}

export function normalizeStringList(values: unknown, allowed: readonly string[]) {
  if (!Array.isArray(values)) return [];
  const allow = new Set(allowed);
  return [...new Set(values.map((value) => String(value || "").trim()).filter((value) => allow.has(value)))];
}

export function getEffectiveModules(profile: any) {
  const role = normalizeRole(profile?.papel);
  if (!role) return [];
  const enabled = normalizeStringList(profile?.modulos_habilitados, NEXTOS_MODULES);
  const roleMaximum = new Set(ROLE_MAX_MODULES[role]);
  const plan = String(profile?.empresa_plano || "").trim().toLowerCase();
  const planMaximum = plan && PLAN_MAX_MODULES[plan] ? new Set(PLAN_MAX_MODULES[plan]) : null;
  const effectiveEnabled = new Set(enabled);
  // Projetos faz parte do fluxo operacional base de Produção. Perfis antigos podem
  // ter sido salvos antes deste módulo existir; nesse caso, ele continua obrigatório.
  if (role === "producao") effectiveEnabled.add("projetos");
  if (effectiveEnabled.has("financeiro") && ["business", "pro", "pro_max", "interno"].includes(plan)) effectiveEnabled.add("financeiro_caixa");
  const modules = [...effectiveEnabled].filter((module) => roleMaximum.has(module) && (!planMaximum || planMaximum.has(module)));
  return modules.filter((module) => module !== "trabalhos" || (role === "admin" && profile?.empresa_is_plataforma === true));
}

export function canAccessModule(profile: any, module: string) {
  return normalizeStatus(profile?.status) === "ativo" && getEffectiveModules(profile).includes(module);
}

export function canReadResource(profile: any, resource: string) {
  if (normalizeStatus(profile?.status) !== "ativo") return false;
  const modules = new Set(getEffectiveModules(profile));
  return (RESOURCE_MODULES[resource] || []).some((module) => modules.has(module));
}

export function canPerform(profile: any, action: string, resource: string) {
  const role = normalizeRole(profile?.papel);
  if (!role || normalizeStatus(profile?.status) !== "ativo") return false;
  if (action === "read") return canReadResource(profile, resource);
  if (action === "manage_users") return role === "admin" && canAccessModule(profile, "usuarios");
  if (action === "purge" || action === "delete") return role === "admin";
  if (action === "use_ai") {
    if (resource === "PropostaIA") return canAccessModule(profile, "propostas_ia") || canAccessModule(profile, "central_ia_comercial");
    if (resource === "CentralIA") return canAccessModule(profile, "central_ia_producao") || canAccessModule(profile, "central_ia_comercial");
    return canAccessModule(profile, "roteiros_ia") || canAccessModule(profile, "tarefas") || canAccessModule(profile, "pecas");
  }
  if (RESOURCE_MODULES[resource] && !canReadResource(profile, resource)) return false;
  if (role === "admin") return MUTABLE_BY_ADMIN.has(resource);
  if (role === "producao") return MUTABLE_BY_PRODUCTION.has(resource) && ["create", "update", "archive", "restore", "approve", "publish"].includes(action);
  if (role === "comercial") {
    if (resource === "Cliente") return ["create", "update"].includes(action);
    if (resource === "Contrato") return ["create", "update"].includes(action);
    if (["ConversaIA", "MensagemIA"].includes(resource)) return ["create", "update", "archive"].includes(action);
  }
  if (role === "financeiro" && ["Financeiro", "Patrimonio", "SimulacaoDivisao"].includes(resource)) {
    return ["create", "update", "archive", "restore"].includes(action);
  }
  return false;
}

export function buildPermissions(profile: any) {
  const resources = [...Object.keys(RESOURCE_MODULES), "CentralIA", "PropostaIA", "UsuarioAcesso"];
  return Object.fromEntries(resources.map((resource) => [
    resource,
    NEXTOS_ACTIONS.filter((action) => canPerform(profile, action, resource)),
  ]));
}

export function publicAccessProfile(profile: any) {
  return {
    id: String(profile?.id || ""),
    empresa_id: String(profile?.empresa_id || ""),
    user_id: String(profile?.user_id || ""),
    email_normalizado: normalizeEmail(profile?.email_normalizado),
    nome: String(profile?.nome || ""),
    status: normalizeStatus(profile?.status),
    papel: normalizeRole(profile?.papel),
    modulos_habilitados: normalizeStringList(profile?.modulos_habilitados, NEXTOS_MODULES),
    effectiveModules: getEffectiveModules(profile),
    categoriasResponsabilidade: normalizeStringList(profile?.categorias_responsabilidade, RESPONSIBILITY_CATEGORIES),
    permissions: buildPermissions(profile),
    ultimo_acesso_em: profile?.ultimo_acesso_em || "",
    convite_nativo_enviado_em: profile?.convite_nativo_enviado_em || "",
    whatsapp_supervisor_geral: profile?.whatsapp_supervisor_geral === true,
    isAdmin: normalizeRole(profile?.papel) === "admin",
  };
}

// A falha ao consultar identidade/empresa não é evidência de que o cadastro
// não existe. Nunca transformar erro de rede/500 em lista vazia nem iniciar
// bootstrap por causa de uma consulta temporariamente indisponível.
function isTransientAccessRead(error: any) {
  const status = Number(error?.status ?? error?.response?.status ?? error?.data?.status ?? 0);
  return status === 0 || status === 408 || status === 429 || status >= 500;
}

async function retryAccessRead<T>(read: () => Promise<T>): Promise<T> {
  for (const delay of [0, 150, 400]) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    try {
      return await read();
    } catch (error) {
      if (!isTransientAccessRead(error) || delay === 400) throw error;
    }
  }
  throw new Error("A leitura da autorização não foi confirmada.");
}

export async function matchingProfiles(entities: any, userId: string, email: string) {
  const [byUserId, byEmail] = await Promise.all([
    userId ? retryAccessRead<any[]>(() => entities.UsuarioAcesso.filter({ user_id: userId }, "-updated_date", 20)) : Promise.resolve([]),
    email ? retryAccessRead<any[]>(() => entities.UsuarioAcesso.filter({ email_normalizado: email }, "-updated_date", 20)) : Promise.resolve([]),
  ]);
  if (!Array.isArray(byUserId) || !Array.isArray(byEmail) || byUserId.length >= 20 || byEmail.length >= 20) {
    throw Object.assign(new Error("A leitura completa do perfil não foi confirmada."), { status: 503 });
  }
  if (byUserId.some(item => !item?.id || String(item.user_id || "") !== userId) ||
      byEmail.some(item => !item?.id || normalizeEmail(item.email_normalizado) !== email)) {
    throw Object.assign(new Error("O escopo da identidade não foi confirmado."), { status: 503 });
  }
  const merged = new Map<string, any>();
  for (const item of [...byUserId, ...byEmail]) {
    if (item?.id) merged.set(String(item.id), item);
  }
  return [...merged.values()].filter((item: any) => item?.arquivado !== true);
}

export async function resolveAccessProfile(
  user: any,
  entities: any,
  options: { now?: () => Date; allowBootstrap?: boolean; touchLastAccess?: boolean; empresaId?: string } = {},
) {
  if (!user?.id || !normalizeEmail(user?.email)) return { allowed: false, reason: "unauthenticated", profile: null };
  const now = options.now || (() => new Date());
  const email = normalizeEmail(user.email);
  const userId = String(user.id);
  let matches = await matchingProfiles(entities, userId, email);
  const requestedEmpresaId = String(options.empresaId || "").trim();
  if (requestedEmpresaId) matches = matches.filter((item: any) => String(item?.empresa_id || "") === requestedEmpresaId);

  // Mais de um perfil utilizavel para a mesma identidade torna a autorizacao
  // ambigua. Nunca escolher arbitrariamente um admin ou permissao de outro tenant.
  if (matches.filter((item: any) => item?.status !== "revogado").length > 1) {
    return { allowed: false, reason: "duplicate_profile", profile: null };
  }
  let profile = matches.find((item: any) => item?.status === "ativo") || matches[0] || null;
  // Nao cria perfis durante o login. Cadastro de empresa e convites sao fluxos
  // explicitos de provisionamento, nao efeitos de leituras de autenticacao.
  // A consulta falha fechada caso nao exista uma autorizacao previamente criada.
  if (!profile) return { allowed: false, reason: "profile_missing", profile: null };
  const company: any = profile.empresa_id
    ? await retryAccessRead<any>(() => entities.Empresa.get(String(profile.empresa_id)))
    : null;
  const billingRecoveryOnly = Boolean(
    company
    && company.arquivado !== true
    && company.status === "suspensa"
    && String(company.suspensao_motivo || "") === "inadimplencia_saas"
  );
  if (!company || String(company.id || "") !== String(profile.empresa_id || "") || company.arquivado === true || (company.status !== "ativa" && !billingRecoveryOnly)) {
    return { allowed: false, reason: "company_inactive", profile: publicAccessProfile(profile) };
  }
  profile = { ...profile, empresa_plano: String(company.plano || "business"), empresa_is_plataforma: company.is_plataforma === true };

  if (normalizeEmail(profile.email_normalizado) !== email) return { allowed: false, reason: "identity_mismatch", profile: null };
  if (profile.user_id && String(profile.user_id) !== String(user.id)) return { allowed: false, reason: "identity_mismatch", profile: null };

  const timestamp = now().toISOString();
  if (profile.status === "convidado") {
    profile = await entities.UsuarioAcesso.update(profile.id, {
      user_id: String(user.id), status: "ativo", ativado_em: timestamp, ultimo_acesso_em: timestamp,
    });
  } else if (!profile.user_id && profile.status === "ativo") {
    profile = await entities.UsuarioAcesso.update(profile.id, { user_id: String(user.id), ultimo_acesso_em: timestamp });
  } else if (options.touchLastAccess !== false && profile.status === "ativo") {
    const last = Date.parse(String(profile.ultimo_acesso_em || ""));
    if (!Number.isFinite(last) || now().getTime() - last > 5 * 60 * 1000) {
      try {
        profile = await entities.UsuarioAcesso.update(profile.id, { ultimo_acesso_em: timestamp });
      } catch {
        // O touch é telemetria auxiliar; a identidade e o perfil já foram validados acima.
      }
    }
  }

  profile = { ...profile, empresa_plano: String(company.plano || "business"), empresa_is_plataforma: company.is_plataforma === true };
  if (profile.status !== "ativo") return { allowed: false, reason: profile.status, profile: publicAccessProfile(profile) };
  if (billingRecoveryOnly) {
    if (normalizeRole(profile.papel) !== "admin") {
      return { allowed: false, reason: "company_inactive", profile: publicAccessProfile(profile) };
    }
    const recoveryProfile = { ...profile, modulos_habilitados: ["configuracoes"] };
    const guardedRawProfile = { ...profile, status: "suspenso", modulos_habilitados: [] };
    return {
      allowed: false,
      reason: "billing_recovery",
      profile: {
        ...publicAccessProfile(recoveryProfile),
        empresa_nome: String(company.nome || ""),
        empresa_plano: String(company.plano || ""),
        empresa_is_plataforma: company.is_plataforma === true,
        empresa_billing_recovery_only: true,
        empresa_onboarding_status: String(company.onboarding_status || ""),
        empresa_onboarding_iniciado_em: String(company.onboarding_iniciado_em || ""),
        empresa_onboarding_concluido_em: String(company.onboarding_concluido_em || ""),
        empresa_onboarding_ignorado_em: String(company.onboarding_ignorado_em || ""),
      },
      rawProfile: guardedRawProfile,
      company,
    };
  }
  return {
    allowed: true,
    reason: "active",
    profile: {
      ...publicAccessProfile(profile),
      empresa_nome: String(company.nome || ""),
      empresa_plano: String(company.plano || ""),
      empresa_is_plataforma: company.is_plataforma === true,
      empresa_billing_recovery_only: false,
      empresa_onboarding_status: String(company.onboarding_status || ""),
      empresa_onboarding_iniciado_em: String(company.onboarding_iniciado_em || ""),
      empresa_onboarding_concluido_em: String(company.onboarding_concluido_em || ""),
      empresa_onboarding_ignorado_em: String(company.onboarding_ignorado_em || ""),
    },
    rawProfile: profile,
    company,
  };
}

export function policyMetadata(planValue?: unknown) {
  const plan = String(planValue || "").trim().toLowerCase();
  const planModules = PLAN_MAX_MODULES[plan] || ALL_MODULES;
  const planSet = new Set(planModules);
  return {
    modules: [...NEXTOS_MODULES], actions: [...NEXTOS_ACTIONS], categories: [...RESPONSIBILITY_CATEGORIES],
    plan: plan || "interno",
    planMaxModules: [...planModules],
    planUserLimit: PLAN_USER_LIMITS[plan] ?? PLAN_USER_LIMITS.interno,
    planCapabilities: [...(PLAN_CAPABILITIES[plan] || PLAN_CAPABILITIES.interno)],
    roleMaxModules: Object.fromEntries(Object.entries(ROLE_MAX_MODULES).map(([role, modules]) => [role, modules.filter((module) => planSet.has(module))])),
  };
}
