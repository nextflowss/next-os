import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";

const OPERATIONS = new Set(["get_status", "complete", "skip"]);
const COMPANY_CONFIG_KEY = "next_legal_contracting_party";
const TRACKED_STATUSES = new Set(["pendente", "concluido", "ignorado"]);

class OnboardingError extends Error {
  constructor(public status: number, message: string, public code: string, public details?: Record<string, unknown>) {
    super(message);
  }
}

function text(value: unknown) {
  return String(value ?? "").trim();
}

function activeRows(rows: any[]) {
  return (Array.isArray(rows) ? rows : []).filter((item) => item?.arquivado !== true);
}

function onboardingStatus(company: any) {
  if (company?.is_plataforma === true) return "nao_aplicavel";
  const value = text(company?.onboarding_status);
  return TRACKED_STATUSES.has(value) ? value : "legado";
}

async function loadProgress(entities: any, company: any) {
  const empresaId = text(company?.id);
  const [
    configs,
    catalog,
    profiles,
    google,
    whatsapp,
    social,
    clients,
  ] = await Promise.all([
    entities.AppConfig.filter({ empresa_id: empresaId, config_key: COMPANY_CONFIG_KEY }, "-updated_date", 5),
    entities.Catalogo.filter({ empresa_id: empresaId, arquivado: false }, "-updated_date", 5),
    entities.UsuarioAcesso.filter({ empresa_id: empresaId }, "-updated_date", 100),
    entities.GoogleConnection.filter({ empresa_id: empresaId }, "-updated_date", 10),
    entities.WhatsAppConnection.filter({ empresa_id: empresaId }, "-updated_date", 10),
    entities.SocialConnection.filter({ empresa_id: empresaId, provider: "meta" }, "-updated_date", 10),
    entities.Cliente.filter({ empresa_id: empresaId, arquivado: false }, "-updated_date", 5),
  ]);

  const legal = activeRows(configs)[0] || null;
  const validProfiles = activeRows(profiles).filter((item) => item?.status !== "revogado");
  const companyReady = Boolean(
    legal
    && text(legal.cpf_cnpj)
    && (text(legal.razao_social) || text(legal.nome_fantasia))
  );

  const steps = [
    {
      id: "empresa",
      title: "Dados da empresa",
      description: "Complete a identidade jurídica e, se desejar, envie o logotipo.",
      href: "/os/config#company-legal-settings-title",
      required: true,
      completed: companyReady,
    },
    {
      id: "catalogo",
      title: "Catálogo de serviços",
      description: "Cadastre pelo menos um serviço ou pacote que sua empresa vende.",
      href: "/os/catalogo",
      required: true,
      completed: activeRows(catalog).length > 0,
    },
    {
      id: "equipe",
      title: "Equipe e acessos",
      description: "Convide quem vai operar produção, comercial ou financeiro.",
      href: "/os/config/usuarios",
      required: false,
      completed: validProfiles.length > 1,
    },
    {
      id: "google",
      title: "Google Drive e Agenda",
      description: "Conecte a conta Google da empresa para organizar arquivos e agenda.",
      href: "/os/config#google-workspace",
      required: false,
      completed: activeRows(google).some((item) => item?.status === "active"),
    },
    {
      id: "whatsapp",
      title: "WhatsApp",
      description: "Conecte o número da empresa para agente e notificações.",
      href: "/os/config#whatsapp-integration",
      required: false,
      completed: activeRows(whatsapp).some((item) => item?.status === "connected"),
    },
    {
      id: "meta",
      title: "Facebook e Instagram",
      description: "Conecte a Meta para publicação e gestão das contas sociais.",
      href: "/os/config#social-integrations",
      required: false,
      completed: activeRows(social).some((item) => item?.status === "active"),
    },
    {
      id: "cliente",
      title: "Primeiro cliente",
      description: "Cadastre o primeiro cliente para iniciar contrato, ciclo e produção.",
      href: "/os/clientes",
      required: true,
      completed: activeRows(clients).length > 0,
    },
  ];

  const required = steps.filter((step) => step.required);
  const completed = steps.filter((step) => step.completed).length;
  const requiredCompleted = required.filter((step) => step.completed).length;

  return {
    status: onboardingStatus(company),
    tracked: TRACKED_STATUSES.has(text(company?.onboarding_status)) && company?.is_plataforma !== true,
    startedAt: text(company?.onboarding_iniciado_em),
    completedAt: text(company?.onboarding_concluido_em),
    skippedAt: text(company?.onboarding_ignorado_em),
    company: {
      id: empresaId,
      name: text(company?.nome || company?.nome_fantasia),
      plan: text(company?.plano),
    },
    steps,
    summary: {
      total: steps.length,
      completed,
      requiredTotal: required.length,
      requiredCompleted,
      canComplete: requiredCompleted === required.length,
      percent: Math.round((completed / Math.max(steps.length, 1)) * 100),
    },
  };
}

function requireAdmin(access: any) {
  if (!access?.allowed || !access?.rawProfile || !access?.company) {
    throw new OnboardingError(403, "Acesso negado.", "FORBIDDEN");
  }
  if (normalizeRole(access.rawProfile.papel) !== "admin") {
    throw new OnboardingError(403, "Somente o administrador da empresa pode concluir o onboarding.", "ADMIN_REQUIRED");
  }
}

async function recordEvent(entities: any, empresaId: string, userId: string, action: string, timestamp: string) {
  await entities.EventoSistema.create({
    empresa_id: empresaId,
    entidade: "Empresa",
    registro_id: empresaId,
    acao: action,
    dados_anteriores: "{}",
    dados_posteriores: JSON.stringify({ timestamp }),
    usuario_id: userId,
    origem: "funcao_backend",
    comando: action,
    correlation_id: crypto.randomUUID(),
    status_processamento: "nao_aplicavel",
    processado_pelo_agente: false,
    erro_processamento: "",
    data_evento: timestamp,
  }).catch(() => undefined);
}

export async function handleRequest(
  request: Request,
  dependencies: {
    createClient?: typeof createClientFromRequest;
    resolveAccess?: typeof resolveAccessProfile;
    now?: () => Date;
  } = {},
) {
  const createClient = dependencies.createClient || createClientFromRequest;
  const resolveAccess = dependencies.resolveAccess || resolveAccessProfile;
  const now = dependencies.now || (() => new Date());
  const base44 = createClient(request);

  try {
    const user = await base44.auth.me().catch(() => null);
    if (!user) throw new OnboardingError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHENTICATED");

    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const operation = text(body.operation);
    if (!OPERATIONS.has(operation)) throw new OnboardingError(400, "Operação de onboarding inválida.", "INVALID_OPERATION");

    const entities = base44.asServiceRole.entities;
    const access = await resolveAccess(user, entities, { allowBootstrap: false, touchLastAccess: false });
    requireAdmin(access);

    const company = access.company;
    const empresaId = text(company.id);
    const currentStatus = onboardingStatus(company);

    if (operation === "get_status") {
      return Response.json({ onboarding: await loadProgress(entities, company) });
    }

    if (!TRACKED_STATUSES.has(text(company.onboarding_status)) || company?.is_plataforma === true) {
      throw new OnboardingError(409, "Este workspace não faz parte do onboarding automático.", "ONBOARDING_NOT_TRACKED");
    }

    const timestamp = now().toISOString();
    if (operation === "complete") {
      const progress = await loadProgress(entities, company);
      if (!progress.summary.canComplete) {
        throw new OnboardingError(409, "Conclua as etapas essenciais antes de finalizar o onboarding.", "ONBOARDING_CORE_INCOMPLETE", {
          missingSteps: progress.steps.filter((step) => step.required && !step.completed).map((step) => step.id),
        });
      }
      const completedAt = currentStatus === "concluido" && text(company.onboarding_concluido_em)
        ? text(company.onboarding_concluido_em)
        : timestamp;
      if (currentStatus !== "concluido") {
        await entities.Empresa.update(empresaId, {
          onboarding_status: "concluido",
          onboarding_concluido_em: completedAt,
        });
        await recordEvent(entities, empresaId, text(user.id || user.email), "saas_onboarding_completed", completedAt);
      }
      const updatedCompany = { ...company, onboarding_status: "concluido", onboarding_concluido_em: completedAt };
      return Response.json({ onboarding: await loadProgress(entities, updatedCompany) });
    }

    const skippedAt = currentStatus === "ignorado" && text(company.onboarding_ignorado_em)
      ? text(company.onboarding_ignorado_em)
      : timestamp;
    if (currentStatus !== "ignorado") {
      await entities.Empresa.update(empresaId, {
        onboarding_status: "ignorado",
        onboarding_ignorado_em: skippedAt,
      });
      await recordEvent(entities, empresaId, text(user.id || user.email), "saas_onboarding_skipped", skippedAt);
    }
    const updatedCompany = { ...company, onboarding_status: "ignorado", onboarding_ignorado_em: skippedAt };
    return Response.json({ onboarding: await loadProgress(entities, updatedCompany) });
  } catch (caught) {
    const error = caught instanceof OnboardingError
      ? caught
      : new OnboardingError(500, "Não foi possível consultar o onboarding agora.", "ONBOARDING_FAILED");
    return Response.json({
      error: error.message,
      code: error.code,
      ...(error.details ? { details: error.details } : {}),
    }, { status: error.status });
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
