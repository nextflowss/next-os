import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";

const OPERATIONS = new Set(["get_subscription", "create_portal_session"]);

class BillingError extends Error {
  constructor(public status: number, message: string, public code: string) {
    super(message);
  }
}

function text(value: unknown, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}

function requireHttpsOrigin(envGet: (name: string) => string | undefined) {
  const origin = text(envGet("NEXTOS_PUBLIC_BASE_URL"), 500).replace(/\/$/, "");
  if (!origin || !/^https:\/\//i.test(origin)) {
    throw new BillingError(503, "A URL pública HTTPS do Next OS ainda não foi configurada.", "PUBLIC_BASE_URL_REQUIRED");
  }
  return origin;
}

function stripeSecret(envGet: (name: string) => string | undefined) {
  const secret = text(envGet("STRIPE_SECRET_KEY"), 500);
  if (!secret) throw new BillingError(503, "O Stripe ainda não foi configurado no ambiente.", "STRIPE_NOT_CONFIGURED");
  return secret;
}

async function stripePost(
  fetchImpl: typeof fetch,
  envGet: (name: string) => string | undefined,
  path: string,
  params: URLSearchParams,
) {
  const response = await fetchImpl(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${stripeSecret(envGet)}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new BillingError(502, "Não foi possível abrir a área de cobrança agora.", "STRIPE_PORTAL_FAILED");
  }
  return payload as any;
}

async function findSubscription(entities: any, empresaId: string) {
  const rows = await entities.AssinaturaSaaS
    .filter({ empresa_id: empresaId }, "-atualizado_em", 50)
    .catch(() => []);
  return (Array.isArray(rows) ? rows : []).find((item: any) => item?.arquivado !== true) || null;
}

function publicSummary(company: any, record: any) {
  const companyPlan = text(company?.plano, 40) || "business";
  const plan = text(record?.plano, 40) || companyPlan;
  const internal = company?.is_plataforma === true;
  const billingAvailable = Boolean(record?.stripe_customer_id) && !internal;

  const delinquentSince = text(record?.inadimplencia_desde, 80);
  const delinquentAt = delinquentSince ? new Date(delinquentSince) : null;
  const graceEndsAt = delinquentAt && !Number.isNaN(delinquentAt.getTime())
    ? new Date(delinquentAt.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString()
    : "";

  return {
    empresaId: text(company?.id, 160),
    empresaNome: text(company?.nome || company?.nome_fantasia, 180),
    empresaStatus: text(company?.status, 40),
    billingRecoveryOnly: company?.status === "suspensa" && text(company?.suspensao_motivo, 80) === "inadimplencia_saas",
    plano: plan,
    status: record ? text(record.status, 40) : (internal ? "interno" : "nao_vinculada"),
    valorMensalCentavos: record ? Number(record.valor_mensal_centavos || 0) : 0,
    currentPeriodEnd: text(record?.current_period_end, 80),
    cancelAtPeriodEnd: record?.cancel_at_period_end === true,
    delinquentSince,
    graceEndsAt,
    recoveryStage: text(record?.cobranca_recuperacao_etapa, 20) || "nenhuma",
    lastPaymentFailureAt: text(record?.ultima_falha_pagamento_em, 80),
    lastBillingNoticeAt: text(record?.cobranca_ultimo_aviso_em, 80),
    suspendedAt: text(record?.cobranca_suspensa_em, 80),
    recoveredAt: text(record?.cobranca_recuperada_em, 80),
    hostedInvoiceUrl: /^https:\/\//i.test(text(record?.stripe_hosted_invoice_url, 1800)) ? text(record?.stripe_hosted_invoice_url, 1800) : "",
    invoicePdfUrl: /^https:\/\//i.test(text(record?.stripe_invoice_pdf_url, 1800)) ? text(record?.stripe_invoice_pdf_url, 1800) : "",
    billingAvailable,
    billingSource: internal ? "interno" : (record ? "stripe" : "manual"),
  };
}

function requireAdmin(access: any) {
  const billingRecovery = access?.reason === "billing_recovery"
    && access?.profile?.empresa_billing_recovery_only === true;
  if ((!access?.allowed && !billingRecovery) || !access?.company || normalizeRole(access?.rawProfile?.papel) !== "admin") {
    throw new BillingError(403, "A assinatura só pode ser administrada por um administrador da empresa.", "BILLING_ADMIN_REQUIRED");
  }
}

export async function handleRequest(
  request: Request,
  dependencies: {
    createClient?: typeof createClientFromRequest;
    fetchImpl?: typeof fetch;
    envGet?: (name: string) => string | undefined;
    resolveAccess?: typeof resolveAccessProfile;
  } = {},
) {
  const createClient = dependencies.createClient || createClientFromRequest;
  const fetchImpl = dependencies.fetchImpl || fetch;
  const envGet = dependencies.envGet || ((name: string) => Deno.env.get(name));
  const resolveAccess = dependencies.resolveAccess || resolveAccessProfile;
  const base44 = createClient(request);

  try {
    const user = await base44.auth.me().catch(() => null);
    if (!user) throw new BillingError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHENTICATED");

    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const operation = text(body?.operation, 80);
    if (!OPERATIONS.has(operation)) throw new BillingError(400, "Operação de cobrança inválida.", "INVALID_OPERATION");

    const entities = base44.asServiceRole.entities;
    const access = await resolveAccess(user, entities, { allowBootstrap: false, touchLastAccess: false, empresaId: text(body?.empresaId, 160) });
    requireAdmin(access);

    const company = access.company;
    const empresaId = text(access?.rawProfile?.empresa_id || company?.id, 160);
    if (!empresaId || text(company?.id, 160) !== empresaId) {
      throw new BillingError(403, "Não foi possível confirmar a empresa ativa.", "TENANT_SCOPE_MISMATCH");
    }

    const record = await findSubscription(entities, empresaId);
    if (operation === "get_subscription") {
      return Response.json({ subscription: publicSummary(company, record) });
    }

    if (company?.is_plataforma === true) {
      throw new BillingError(409, "O workspace principal usa o plano interno da plataforma.", "INTERNAL_WORKSPACE_BILLING");
    }
    if (!record) {
      throw new BillingError(409, "Este workspace não possui uma assinatura Stripe vinculada.", "SUBSCRIPTION_NOT_LINKED");
    }

    const customerId = text(record?.stripe_customer_id, 200);
    if (!/^cus_[A-Za-z0-9_]+$/.test(customerId)) {
      throw new BillingError(409, "A assinatura ainda não possui um cliente Stripe válido.", "STRIPE_CUSTOMER_NOT_READY");
    }

    const params = new URLSearchParams();
    params.append("customer", customerId);
    params.append("return_url", `${requireHttpsOrigin(envGet)}/os/config/assinatura`);
    const session = await stripePost(fetchImpl, envGet, "billing_portal/sessions", params);
    const url = text(session?.url, 1200);
    if (!/^https:\/\//i.test(url)) {
      throw new BillingError(502, "O Stripe não retornou uma URL segura para a cobrança.", "INVALID_STRIPE_PORTAL_URL");
    }

    return Response.json({ url });
  } catch (caught) {
    const error = caught instanceof BillingError
      ? caught
      : new BillingError(500, "Não foi possível consultar a assinatura agora.", "BILLING_FAILED");
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
