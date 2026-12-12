import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { PLAN_MAX_MODULES, PLAN_USER_LIMITS, normalizeEmail, normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";

const OPS = new Set(["list_companies", "platform_dashboard", "list_saas_requests", "update_saas_request", "create_company", "suspend_company", "reactivate_company", "update_company_plan"]);

export type ManageTenantsDependencies = {
  createClient?: typeof createClientFromRequest;
  now?: () => Date;
};

class TenantError extends Error {
  constructor(public status: number, message: string, public code: string) { super(message); }
}

function text(value: unknown, max = 300) {
  return String(value ?? "").trim().slice(0, max);
}

function slugify(value: unknown) {
  return text(value, 120)
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
}

function validEmail(value: unknown) {
  const email = normalizeEmail(value);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new TenantError(400, "E-mail do administrador inválido.", "INVALID_ADMIN_EMAIL");
  return email;
}

function safeMonth(value: unknown, now = new Date()) {
  const month = text(value, 7);
  return /^\d{4}-\d{2}$/.test(month) ? month : now.toISOString().slice(0, 7);
}

function monthOf(value: unknown) {
  const raw = text(value, 80);
  return /^\d{4}-\d{2}/.test(raw) ? raw.slice(0, 7) : "";
}

function cents(value: unknown) {
  const amount = Number(value || 0);
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount) : 0;
}

function percent(value: number, total: number) {
  if (!total) return 0;
  return Math.round((value / total) * 1000) / 10;
}

function previousMonths(month: string, count = 6) {
  const [year, monthNumber] = month.split("-").map(Number);
  const result: string[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(year, monthNumber - 1 - offset, 1));
    result.push(date.toISOString().slice(0, 7));
  }
  return result;
}

function requirePlatformAdmin(access: any, user: any) {
  if (!access?.allowed || normalizeRole(access?.rawProfile?.papel) !== "admin" || access?.company?.is_plataforma !== true) {
    throw new TenantError(403, "Acesso restrito à administração da plataforma.", "PLATFORM_ADMIN_REQUIRED");
  }
  if (String(user?.role || "").toLowerCase() !== "admin") {
    throw new TenantError(403, "A criação de novas empresas exige o administrador principal da plataforma.", "NATIVE_ADMIN_REQUIRED");
  }
}

async function nativeUserByEmail(entities: any, email: string) {
  const users = await entities.User.list("-created_date", 500).catch(() => []);
  return (Array.isArray(users) ? users : []).find((item: any) => normalizeEmail(item?.email) === email) || null;
}

function cleanCatalogRecord(item: any, empresaId: string) {
  const blocked = new Set(["id", "created_date", "updated_date", "created_by", "created_by_id", "is_sample", "arquivado_em", "arquivado_por", "motivo_arquivamento"]);
  return Object.fromEntries(Object.entries({ ...item, empresa_id: empresaId, arquivado: false })
    .filter(([key, value]) => !blocked.has(key) && value !== undefined));
}

async function uniqueSlug(entities: any, requested: string) {
  const base = slugify(requested) || `empresa-${Date.now()}`;
  for (let index = 0; index < 100; index += 1) {
    const candidate = index === 0 ? base : `${base}-${index + 1}`;
    const rows = await entities.Empresa.filter({ slug: candidate }, "-created_date", 2);
    if (!Array.isArray(rows) || rows.length === 0) return candidate;
  }
  throw new TenantError(409, "Não foi possível gerar um identificador único para a empresa.", "COMPANY_SLUG_CONFLICT");
}

export async function handleRequest(request: Request, dependencies: ManageTenantsDependencies = {}) {
  const createClient = dependencies.createClient || createClientFromRequest;
  const now = dependencies.now || (() => new Date());
  const base44 = createClient(request);
  try {
    const user = await base44.auth.me();
    if (!user) throw new TenantError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHENTICATED");
    const body = await request.json().catch(() => ({}));
    const operation = text(body?.operation, 80);
    if (!OPS.has(operation)) throw new TenantError(400, "Operação inválida.", "INVALID_OPERATION");
    const entities = base44.asServiceRole.entities;
    const access = await resolveAccessProfile(user, entities, { allowBootstrap: true, touchLastAccess: false, empresaId: text(body?.empresaId, 120) });
    requirePlatformAdmin(access, user);
    const platformEmpresaId = String(access.rawProfile.empresa_id || "");

    if (operation === "platform_dashboard") {
      const currentNow = now();
      const month = safeMonth(body?.month, currentNow);
      const [companyRows, subscriptionRows] = await Promise.all([
        entities.Empresa.list("-created_date", 500),
        entities.AssinaturaSaaS.list("-criado_em", 500),
      ]);

      if (!Array.isArray(companyRows) || !Array.isArray(subscriptionRows)) throw new TenantError(503, "Não foi possível confirmar todos os indicadores.", "SAAS_READ_UNAVAILABLE");
      if (companyRows.length >= 500 || subscriptionRows.length >= 500) throw new TenantError(409, "A leitura atingiu o limite de 500 registros. Os totais não estão confirmados.", "SAAS_SCOPE_INCOMPLETE");
      const companies = companyRows
        .filter((item: any) => item?.arquivado !== true && item?.is_plataforma !== true);
      const subscriptions = (Array.isArray(subscriptionRows) ? subscriptionRows : [])
        .filter((item: any) => item?.arquivado !== true);
      const companyById = new Map(companies.map((company: any) => [String(company.id || ""), company]));
      const active = subscriptions.filter((item: any) => item?.status === "ativa");
      const delinquent = subscriptions.filter((item: any) => item?.status === "inadimplente");
      const canceledThisMonth = subscriptions.filter((item: any) =>
        item?.status === "cancelada" && monthOf(item?.ultimo_evento_em || item?.atualizado_em) === month
      );
      const newThisMonth = subscriptions.filter((item: any) => monthOf(item?.provisionado_em) === month);
      const recoveredThisMonth = subscriptions.filter((item: any) => monthOf(item?.cobranca_recuperada_em) === month);
      const recurringCurrent = [...active, ...delinquent];
      const mrrActiveCents = active.reduce((sum: number, item: any) => sum + cents(item?.valor_mensal_centavos), 0);
      const mrrAtRiskCents = delinquent.reduce((sum: number, item: any) => sum + cents(item?.valor_mensal_centavos), 0);
      const setupProvisionedCents = newThisMonth.reduce((sum: number, item: any) => sum + cents(item?.valor_implantacao_centavos), 0);
      const lostMrrThisMonthCents = canceledThisMonth.reduce((sum: number, item: any) => sum + cents(item?.valor_mensal_centavos), 0);
      const recoveredMrrCents = recoveredThisMonth.reduce((sum: number, item: any) => sum + cents(item?.valor_mensal_centavos), 0);
      const churnDenominator = recurringCurrent.length + canceledThisMonth.length;

      const planDistribution = ["start", "business", "pro", "pro_max"].map((plan) => {
        const planActive = active.filter((item: any) => item?.plano === plan);
        const planDelinquent = delinquent.filter((item: any) => item?.plano === plan);
        return {
          plan,
          active: planActive.length,
          delinquent: planDelinquent.length,
          total: planActive.length + planDelinquent.length,
          mrrActiveCents: planActive.reduce((sum: number, item: any) => sum + cents(item?.valor_mensal_centavos), 0),
          mrrAtRiskCents: planDelinquent.reduce((sum: number, item: any) => sum + cents(item?.valor_mensal_centavos), 0),
        };
      });

      const onboarding = {
        pending: companies.filter((item: any) => item?.onboarding_status === "pendente").length,
        completed: companies.filter((item: any) => item?.onboarding_status === "concluido").length,
        skipped: companies.filter((item: any) => item?.onboarding_status === "ignorado").length,
        legacy: companies.filter((item: any) => !["pendente", "concluido", "ignorado"].includes(String(item?.onboarding_status || ""))).length,
      };
      const workspaces = {
        total: companies.length,
        active: companies.filter((item: any) => item?.status === "ativa").length,
        suspended: companies.filter((item: any) => item?.status === "suspensa").length,
        canceled: companies.filter((item: any) => item?.status === "cancelada").length,
        suspendedBilling: companies.filter((item: any) => item?.status === "suspensa" && item?.suspensao_motivo === "inadimplencia_saas").length,
        suspendedAdministrative: companies.filter((item: any) => item?.status === "suspensa" && item?.suspensao_motivo === "administrativa").length,
      };
      const subscriptionsByStatus = ["ativa", "inadimplente", "cancelada", "checkout_criado", "incompleta", "erro"]
        .map((status) => ({ status, count: subscriptions.filter((item: any) => item?.status === status).length }));

      const attention = new Map<string, any>();
      const ensureAttention = (key: string, company: any, subscription: any) => {
        if (!attention.has(key)) {
          attention.set(key, {
            key,
            companyId: String(company?.id || subscription?.empresa_id || ""),
            companyName: text(company?.nome || company?.nome_fantasia || subscription?.empresa_nome || subscription?.admin_email, 180),
            plan: text(subscription?.plano || company?.plano, 40),
            companyStatus: text(company?.status, 40),
            subscriptionStatus: text(subscription?.status, 40),
            onboardingStatus: text(company?.onboarding_status, 40),
            recoveryStage: text(subscription?.cobranca_recuperacao_etapa, 20),
            delinquentSince: text(subscription?.inadimplencia_desde, 80),
            monthlyCents: cents(subscription?.valor_mensal_centavos),
            reasons: [],
            priority: 0,
          });
        }
        return attention.get(key);
      };

      for (const subscription of subscriptions) {
        const company = companyById.get(String(subscription?.empresa_id || ""));
        const key = String(subscription?.empresa_id || subscription?.id || subscription?.admin_email || crypto.randomUUID());
        const item = ensureAttention(key, company, subscription);
        if (["inadimplente", "incompleta", "erro"].includes(String(subscription?.status || ""))) {
          item.subscriptionStatus = text(subscription?.status, 40);
          item.plan = text(subscription?.plano || company?.plano, 40);
          item.recoveryStage = text(subscription?.cobranca_recuperacao_etapa, 20);
          item.delinquentSince = text(subscription?.inadimplencia_desde, 80);
          item.monthlyCents = cents(subscription?.valor_mensal_centavos);
        }
        if (subscription?.status === "inadimplente") {
          item.reasons.push("Pagamento pendente");
          item.priority = Math.max(item.priority, 90);
        }
        if (["incompleta", "erro"].includes(String(subscription?.status || ""))) {
          item.reasons.push(subscription?.status === "erro" ? "Erro na assinatura" : "Assinatura incompleta");
          item.priority = Math.max(item.priority, 85);
        }
      }
      for (const company of companies) {
        const key = String(company?.id || "");
        const subscription = subscriptions.find((item: any) => String(item?.empresa_id || "") === key) || null;
        const item = ensureAttention(key, company, subscription);
        if (company?.status === "suspensa") {
          item.reasons.push(company?.suspensao_motivo === "inadimplencia_saas" ? "Workspace suspenso por inadimplência" : "Workspace suspenso");
          item.priority = Math.max(item.priority, 100);
        }
        if (company?.onboarding_status === "pendente") {
          item.reasons.push("Onboarding pendente");
          item.priority = Math.max(item.priority, 55);
        }
      }
      const attentionItems = [...attention.values()]
        .filter((item: any) => item.reasons.length > 0)
        .map((item: any) => ({ ...item, reasons: [...new Set(item.reasons)] }))
        .sort((left: any, right: any) => right.priority - left.priority || left.companyName.localeCompare(right.companyName, "pt-BR"))
        .slice(0, 30);

      const activity = previousMonths(month).map((key) => ({
        month: key,
        newSubscriptions: subscriptions.filter((item: any) => monthOf(item?.provisionado_em) === key).length,
        canceledSubscriptions: subscriptions.filter((item: any) => item?.status === "cancelada" && monthOf(item?.ultimo_evento_em || item?.atualizado_em) === key).length,
        recoveredSubscriptions: subscriptions.filter((item: any) => monthOf(item?.cobranca_recuperada_em) === key).length,
        setupProvisionedCents: subscriptions
          .filter((item: any) => monthOf(item?.provisionado_em) === key)
          .reduce((sum: number, item: any) => sum + cents(item?.valor_implantacao_centavos), 0),
      }));

      return Response.json({
        dashboard: {
          generatedAt: currentNow.toISOString(),
          month,
          scopePartial: false,
          financial: {
            mrrActiveCents,
            arrProjectedCents: mrrActiveCents * 12,
            mrrAtRiskCents,
            contractedMrrCents: mrrActiveCents + mrrAtRiskCents,
            setupProvisionedCents,
            lostMrrThisMonthCents,
            recoveredMrrCents,
          },
          subscriptions: {
            total: subscriptions.length,
            active: active.length,
            delinquent: delinquent.length,
            newThisMonth: newThisMonth.length,
            canceledThisMonth: canceledThisMonth.length,
            recoveredThisMonth: recoveredThisMonth.length,
            churnRatePercent: percent(canceledThisMonth.length, churnDenominator),
            byStatus: subscriptionsByStatus,
          },
          workspaces,
          onboarding,
          planDistribution,
          dunning: {
            d0: delinquent.filter((item: any) => item?.cobranca_recuperacao_etapa === "d0").length,
            d3: delinquent.filter((item: any) => item?.cobranca_recuperacao_etapa === "d3").length,
            d5: delinquent.filter((item: any) => item?.cobranca_recuperacao_etapa === "d5").length,
            d7: delinquent.filter((item: any) => item?.cobranca_recuperacao_etapa === "d7").length,
          },
          activity,
          attention: attentionItems,
        },
      });
    }

    if (operation === "list_saas_requests") {
      const [requestRows, companyRows] = await Promise.all([
        entities.SolicitacaoSaaS.list("-criado_em", 500),
        entities.Empresa.list("-created_date", 500),
      ]);
      if (!Array.isArray(requestRows) || !Array.isArray(companyRows)) throw new TenantError(503, "Não foi possível confirmar a lista de protocolos.", "SAAS_READ_UNAVAILABLE");
      if (requestRows.length >= 500 || companyRows.length >= 500) throw new TenantError(409, "A lista de protocolos atingiu o limite de leitura. Não é possível apresentar uma lista completa.", "SAAS_SCOPE_INCOMPLETE");
      const companyById = new Map(companyRows
        .map((company: any) => [String(company.id || ""), company]));
      const requestedStatus = text(body?.status, 40);
      const requests = (Array.isArray(requestRows) ? requestRows : [])
        .filter((item: any) => item?.arquivado !== true)
        .filter((item: any) => !requestedStatus || String(item?.status || "") === requestedStatus)
        .map((item: any) => {
          const company = companyById.get(String(item?.empresa_id || ""));
          return {
            id: String(item.id || ""),
            empresaId: String(item.empresa_id || ""),
            empresaNome: text(company?.nome_fantasia || company?.nome || "Empresa", 180),
            protocolo: text(item.protocolo, 80),
            tipo: text(item.tipo, 60),
            assunto: text(item.assunto, 180),
            mensagem: text(item.mensagem, 5000),
            status: text(item.status, 40),
            prioridade: text(item.prioridade, 40),
            solicitanteNome: text(item.solicitante_nome, 160),
            solicitanteEmail: text(item.solicitante_email, 254),
            resposta: text(item.resposta, 5000),
            criadoEm: text(item.criado_em || item.created_date, 80),
            atualizadoEm: text(item.atualizado_em || item.updated_date, 80),
            resolvidoEm: text(item.resolvido_em, 80),
          };
        });
      return Response.json({ requests, scopePartial: false });
    }

    if (operation === "update_saas_request") {
      const id = text(body?.id, 120);
      if (!id) throw new TenantError(400, "Solicitação inválida.", "INVALID_SAAS_REQUEST");
      const current = await entities.SolicitacaoSaaS.get(id).catch(() => null);
      if (!current || current?.arquivado === true) throw new TenantError(404, "Solicitação não encontrada.", "SAAS_REQUEST_NOT_FOUND");
      const status = text(body?.status, 40);
      if (!["aberto", "em_andamento", "resolvido", "cancelado"].includes(status)) {
        throw new TenantError(400, "Status inválido.", "INVALID_SAAS_REQUEST_STATUS");
      }
      const timestamp = now().toISOString();
      const updated = await entities.SolicitacaoSaaS.update(id, {
        status,
        resposta: text(body?.resposta, 5000),
        atualizado_em: timestamp,
        resolvido_em: status === "resolvido" ? timestamp : "",
      });
      await entities.EventoSistema.create({
        empresa_id: String(current.empresa_id || platformEmpresaId),
        entidade: "SolicitacaoSaaS",
        registro_id: id,
        acao: "saas_request_updated",
        dados_anteriores: JSON.stringify({ status: current.status || "", resposta: current.resposta || "" }),
        dados_posteriores: JSON.stringify({ status, resposta: text(body?.resposta, 5000) }),
        usuario_id: String(user.id || ""),
        origem: "funcao_backend",
        comando: operation,
        correlation_id: crypto.randomUUID(),
        status_processamento: "nao_aplicavel",
        processado_pelo_agente: false,
        data_evento: timestamp,
      }).catch(() => undefined);
      return Response.json({ request: updated });
    }

    if (operation === "list_companies") {
      const rows = await entities.Empresa.list("-created_date", 500);
      const companies = await Promise.all((Array.isArray(rows) ? rows : []).filter((item: any) => item.arquivado !== true).map(async (company: any) => {
        const users = await entities.UsuarioAcesso.filter({ empresa_id: String(company.id) }, "nome", 500).catch(() => []);
        return {
          id: String(company.id || ""), nome: text(company.nome), slug: text(company.slug), status: text(company.status), plano: text(company.plano),
          limite_usuarios: Number(company.limite_usuarios || 0), is_plataforma: company.is_plataforma === true,
          usuarios_ativos: (Array.isArray(users) ? users : []).filter((profile: any) => profile.arquivado !== true && profile.status === "ativo").length,
          usuarios_total: (Array.isArray(users) ? users : []).filter((profile: any) => profile.arquivado !== true).length,
          criado_em: text(company.criado_em || company.created_date, 80),
        };
      }));
      return Response.json({ companies });
    }

    const companyId = text(body?.companyId, 120);
    if (["suspend_company", "reactivate_company", "update_company_plan"].includes(operation)) {
      if (!companyId) throw new TenantError(400, "Empresa não informada.", "COMPANY_REQUIRED");
      const company = await entities.Empresa.get(companyId).catch(() => null);
      if (!company || company.arquivado === true) throw new TenantError(404, "Empresa não encontrada.", "COMPANY_NOT_FOUND");
      if (operation === "update_company_plan") {
        if (company.is_plataforma === true) throw new TenantError(409, "O workspace principal usa o plano interno da plataforma.", "PLATFORM_PLAN_PROTECTED");
        const nextPlan = text(body?.plano, 40);
        if (!["start", "business", "pro", "pro_max"].includes(nextPlan)) throw new TenantError(400, "Plano inválido.", "INVALID_PLAN");
        const nextLimit = PLAN_USER_LIMITS[nextPlan] ?? PLAN_USER_LIMITS.business;
        const updated = await entities.Empresa.update(companyId, { plano: nextPlan, limite_usuarios: nextLimit });
        const admins = await entities.UsuarioAcesso.filter({ empresa_id: companyId, papel: "admin" }, "-updated_date", 500).catch(() => []);
        for (const admin of Array.isArray(admins) ? admins : []) {
          if (admin?.arquivado === true || admin?.status === "revogado") continue;
          await entities.UsuarioAcesso.update(String(admin.id), { modulos_habilitados: [...(PLAN_MAX_MODULES[nextPlan] || PLAN_MAX_MODULES.business)] });
        }
        return Response.json({ company: { id: updated.id, nome: updated.nome, status: updated.status, plano: updated.plano, limite_usuarios: updated.limite_usuarios } });
      }
      if (company.is_plataforma === true) throw new TenantError(409, "A empresa principal da plataforma não pode ser suspensa.", "PLATFORM_COMPANY_PROTECTED");
      const status = operation === "suspend_company" ? "suspensa" : "ativa";
      const updated = await entities.Empresa.update(companyId, {
        status,
        suspensao_motivo: operation === "suspend_company" ? "administrativa" : "",
      });
      return Response.json({ company: { id: updated.id, nome: updated.nome, status: updated.status } });
    }

    const nome = text(body?.nome, 180);
    if (nome.length < 2) throw new TenantError(400, "Informe o nome da empresa.", "COMPANY_NAME_REQUIRED");
    const adminEmail = validEmail(body?.adminEmail);
    const adminNome = text(body?.adminNome || adminEmail, 160);
    const plano = ["start", "business", "pro", "pro_max"].includes(text(body?.plano, 40)) ? text(body?.plano, 40) : "business";
    const limiteUsuarios = PLAN_USER_LIMITS[plano] ?? PLAN_USER_LIMITS.business;
    const slug = await uniqueSlug(entities, body?.slug || nome);
    const existingMembership = await entities.UsuarioAcesso.filter({ email_normalizado: adminEmail }, "-created_date", 500);
    const activeMemberships = (Array.isArray(existingMembership) ? existingMembership : [])
      .filter((item: any) => item.arquivado !== true && item.status !== "revogado");
    if (activeMemberships.some((item: any) => !item.empresa_id)) {
      throw new TenantError(409, "Existe um perfil legado sem empresa para este e-mail. Corrija-o antes de criar a nova empresa.", "LEGACY_PROFILE_CONFLICT");
    }
    if (activeMemberships.length > 0) {
      throw new TenantError(409, "Este e-mail já pertence a uma empresa no Next OS. Na v1.0 cada usuário pertence a um único workspace.", "USER_ALREADY_HAS_COMPANY");
    }

    const timestamp = now().toISOString();
    const company = await entities.Empresa.create({
      nome, nome_fantasia: text(body?.nomeFantasia || nome, 180), slug, status: "ativa", plano,
      limite_usuarios: limiteUsuarios, email: text(body?.email || adminEmail, 254), telefone: text(body?.telefone, 80),
      is_plataforma: false, criado_em: timestamp, arquivado: false,
    });

    let profile: any = null;
    let inviteRequested = false;
    let inviteWarning = "";
    try {
      const native = await nativeUserByEmail(entities, adminEmail);
      profile = await entities.UsuarioAcesso.create({
        empresa_id: String(company.id), user_id: native ? String(native.id || "") : "", email_normalizado: adminEmail,
        nome: adminNome, status: native ? "ativo" : "convidado", papel: "admin", modulos_habilitados: [...(PLAN_MAX_MODULES[plano] || PLAN_MAX_MODULES.business)],
        categorias_responsabilidade: [], criado_por: String(user.id || ""), criado_em: timestamp,
        ativado_em: native ? timestamp : "", suspenso_em: "", revogado_em: "", ultimo_acesso_em: "", observacoes: "Administrador inicial da empresa.", arquivado: false,
      });
      if (!native) {
        await (base44 as any).users.inviteUser(adminEmail, "user");
        inviteRequested = true;
        profile = await entities.UsuarioAcesso.update(profile.id, { convite_nativo_enviado_em: timestamp });
      }

      if (body?.copiarCatalogo !== false) {
        const templates = await entities.Catalogo.filter({ empresa_id: platformEmpresaId, arquivado: false }, "ordem_exibicao_site", 200).catch(() => []);
        for (const template of Array.isArray(templates) ? templates : []) {
          await entities.Catalogo.create(cleanCatalogRecord(template, String(company.id)));
        }
      }
    } catch (error) {
      inviteWarning = "A empresa foi criada, mas a configuração inicial não foi concluída. O workspace foi suspenso automaticamente para impedir uso parcial.";
      await entities.Empresa.update(String(company.id), { status: "suspensa" }).catch(() => undefined);
      if (profile?.id) {
        await entities.UsuarioAcesso.update(String(profile.id), { status: "suspenso", suspenso_em: now().toISOString() }).catch(() => undefined);
      }
    }

    return Response.json({
      company: { id: String(company.id), nome: text(company.nome), slug: text(company.slug), status: text(company.status), plano: text(company.plano), limite_usuarios: Number(company.limite_usuarios || 0) },
      adminProfile: profile ? { id: String(profile.id), email: adminEmail, status: text(profile.status) } : null,
      inviteRequested,
      warnings: inviteWarning ? [inviteWarning] : [],
    });
  } catch (caught) {
    const error = caught instanceof TenantError ? caught : new TenantError(500, "Não foi possível administrar as empresas agora.", "TENANT_MANAGEMENT_FAILED");
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) { return handleRequest(request); }
