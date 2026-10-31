import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import {
  createActivationToken,
  enforceCheckoutRateLimit,
  PublicCheckoutSecurityError,
  requestFingerprint,
  requireAllowedOrigin,
  sha256,
} from "../../shared/checkout-public-security.ts";

const PLAN_CONFIG = {
  start: {
    mensal: 12700,
    implantacao: 69000,
    label: "Next OS Start",
    stripeMonthlyLookupKey: "next_os_start_monthly",
    stripeSetupLookupKey: "next_os_start_setup",
    stripeProductId: "",
  },
  business: {
    mensal: 29700,
    implantacao: 129000,
    label: "Next OS Business",
    stripeMonthlyLookupKey: "next_os_business_monthly",
    stripeSetupLookupKey: "next_os_business_setup",
    stripeProductId: "",
  },
  pro: {
    mensal: 59700,
    implantacao: 199000,
    label: "Next OS Pro",
    stripeMonthlyLookupKey: "next_os_pro_monthly",
    stripeSetupLookupKey: "next_os_pro_setup",
    stripeProductId: "prod_VXYld6glzt1xO2",
  },
  pro_max: {
    mensal: 99700,
    implantacao: 299000,
    label: "Next OS Pro Max",
    stripeMonthlyLookupKey: "next_os_pro_max_monthly",
    stripeSetupLookupKey: "next_os_pro_max_setup",
    stripeProductId: "prod_VXYlkQHgIbcoNf",
  },
} as const;

type PlanKey = keyof typeof PLAN_CONFIG;

class CheckoutError extends Error {
  constructor(public status: number, message: string, public code: string) {
    super(message);
  }
}

function text(value: unknown, max = 300) {
  return String(value ?? "").trim().slice(0, max);
}

function normalizeEmail(value: unknown) {
  return text(value, 254).toLowerCase();
}

function validEmail(value: unknown) {
  const email = normalizeEmail(value);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new CheckoutError(400, "Informe um e-mail válido.", "INVALID_EMAIL");
  }
  return email;
}

function safeOrigin() {
  const configured = text(Deno.env.get("NEXTOS_PUBLIC_BASE_URL"), 500).replace(/\/$/, "");
  if (configured && /^https:\/\//i.test(configured)) return configured;
  throw new CheckoutError(503, "A URL pública HTTPS do Next OS ainda não foi configurada.", "PUBLIC_BASE_URL_REQUIRED");
}

function stripeSecret() {
  const secret = text(Deno.env.get("STRIPE_SECRET_KEY"), 500);
  if (!secret) throw new CheckoutError(503, "O Stripe ainda não foi configurado no ambiente.", "STRIPE_NOT_CONFIGURED");
  return secret;
}

async function stripeGet(path: string, params?: URLSearchParams) {
  const query = params?.toString();
  const response = await fetch(`https://api.stripe.com/v1/${path}${query ? `?${query}` : ""}`, {
    headers: { Authorization: `Bearer ${stripeSecret()}` },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = text((payload as any)?.error?.message, 500) || "Não foi possível consultar a configuração do Stripe.";
    throw new CheckoutError(502, message, "STRIPE_LOOKUP_FAILED");
  }
  return payload as any;
}

async function stripePost(path: string, params: URLSearchParams) {
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${stripeSecret()}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = text((payload as any)?.error?.message, 500) || "O Stripe recusou a criação do checkout.";
    throw new CheckoutError(502, message, "STRIPE_CHECKOUT_FAILED");
  }
  return payload as any;
}

async function stripePriceByLookupKey(lookupKey: string, expected: { amount: number; recurring: boolean }) {
  const params = new URLSearchParams();
  params.append("lookup_keys[]", lookupKey);
  params.append("active", "true");
  params.append("limit", "10");
  const result = await stripeGet("prices", params);
  const prices = Array.isArray(result?.data) ? result.data : [];
  const price = prices.find((item: any) => (
    item?.active === true
    && item?.currency === "brl"
    && Number(item?.unit_amount) === expected.amount
    && (expected.recurring ? item?.type === "recurring" && item?.recurring?.interval === "month" : item?.type === "one_time")
  ));
  return price?.id ? text(price.id, 200) : "";
}

function requireStoredPrice(priceId: string, lookupKey: string) {
  if (!priceId) {
    throw new CheckoutError(503, `O preço ${lookupKey} não foi encontrado no ambiente Stripe conectado.`, "STRIPE_PRICE_NOT_FOUND");
  }
  return priceId;
}

function addStoredPrice(params: URLSearchParams, index: number, priceId: string) {
  const prefix = `line_items[${index}]`;
  params.append(`${prefix}[quantity]`, "1");
  params.append(`${prefix}[price]`, priceId);
}

function addInlinePrice(
  params: URLSearchParams,
  index: number,
  item: { amount: number; label: string; recurring: boolean; productId?: string },
) {
  const prefix = `line_items[${index}]`;
  params.append(`${prefix}[quantity]`, "1");
  params.append(`${prefix}[price_data][currency]`, "brl");
  params.append(`${prefix}[price_data][unit_amount]`, String(item.amount));
  if (item.productId) params.append(`${prefix}[price_data][product]`, item.productId);
  else params.append(`${prefix}[price_data][product_data][name]`, item.label);
  if (item.recurring) {
    params.append(`${prefix}[price_data][recurring][interval]`, "month");
    params.append(`${prefix}[price_data][recurring][interval_count]`, "1");
  }
}

export async function handleRequest(req: Request) {
  const base44 = createClientFromRequest(req);
  let assinaturaId = "";
  try {
    const publicOrigin = safeOrigin();
    requireAllowedOrigin(req, publicOrigin);
    const caller = await base44.auth.me().catch(() => null);
    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    if (!body || Array.isArray(body)) throw new CheckoutError(400, "Dados do checkout inválidos.", "INVALID_CHECKOUT");

    const plano = text(body.plano, 30).toLowerCase() as PlanKey;
    if (!(plano in PLAN_CONFIG)) throw new CheckoutError(400, "Plano inválido.", "INVALID_PLAN");
    const empresaNome = text(body.empresaNome, 180);
    const adminNome = text(body.adminNome, 160);
    const adminEmail = validEmail(body.adminEmail);
    if (empresaNome.length < 2) throw new CheckoutError(400, "Informe o nome da empresa.", "COMPANY_NAME_REQUIRED");
    if (adminNome.length < 2) throw new CheckoutError(400, "Informe o nome do responsável.", "ADMIN_NAME_REQUIRED");

    const entities = base44.asServiceRole.entities;
    const fingerprint = await requestFingerprint(req, String(caller?.id || caller?.email || ""));
    const [existingProfiles, subscriptionRows, fingerprintAttempts] = await Promise.all([
      entities.UsuarioAcesso.filter({ email_normalizado: adminEmail }, "-created_date", 50).catch(() => []),
      entities.AssinaturaSaaS.filter({ admin_email: adminEmail }, "-criado_em", 50).catch(() => []),
      entities.AssinaturaSaaS.filter({ request_fingerprint: fingerprint }, "-criado_em", 50).catch(() => []),
    ]);
    enforceCheckoutRateLimit({
      fingerprintAttempts,
      emailAttempts: subscriptionRows,
    });
    if ((Array.isArray(existingProfiles) ? existingProfiles : []).some((item: any) => item?.arquivado !== true && item?.status !== "revogado")) {
      throw new CheckoutError(409, "Este e-mail já possui acesso a uma empresa no Next OS.", "EMAIL_ALREADY_HAS_WORKSPACE");
    }
    if ((Array.isArray(subscriptionRows) ? subscriptionRows : []).some((item: any) => item?.arquivado !== true && ["ativa", "inadimplente"].includes(String(item?.status || "")))) {
      throw new CheckoutError(409, "Já existe uma assinatura do Next OS vinculada a este e-mail.", "SUBSCRIPTION_ALREADY_EXISTS");
    }

    const now = new Date().toISOString();
    const plan = PLAN_CONFIG[plano];
    const activationToken = createActivationToken();
    const activationTokenHash = await sha256(activationToken);
    const assinatura = await entities.AssinaturaSaaS.create({
      plano,
      status: "checkout_criado",
      admin_nome: adminNome,
      admin_email: adminEmail,
      empresa_nome: empresaNome,
      valor_mensal_centavos: plan.mensal,
      valor_implantacao_centavos: plan.implantacao,
      moeda: "brl",
      request_fingerprint: fingerprint,
      activation_token_hash: activationTokenHash,
      criado_em: now,
      atualizado_em: now,
      arquivado: false,
    });
    assinaturaId = String(assinatura.id || "");

    const origin = publicOrigin;
    const params = new URLSearchParams();
    params.append("mode", "subscription");
    params.append("customer_email", adminEmail);
    params.append("success_url", `${origin}/next-os/ativar?session_id={CHECKOUT_SESSION_ID}&activation_token=${encodeURIComponent(activationToken)}`);
    params.append("cancel_url", `${origin}/next-os?checkout=cancelado`);
    params.append("client_reference_id", String(assinatura.id));
    params.append("metadata[assinatura_saas_id]", String(assinatura.id));
    params.append("metadata[plano]", plano);
    params.append("metadata[admin_email]", adminEmail);
    params.append("subscription_data[metadata][assinatura_saas_id]", String(assinatura.id));
    params.append("subscription_data[metadata][plano]", plano);
    params.append("subscription_data[metadata][admin_email]", adminEmail);
    const [setupPriceId, monthlyPriceId] = await Promise.all([
      stripePriceByLookupKey(plan.stripeSetupLookupKey, { amount: plan.implantacao, recurring: false }),
      stripePriceByLookupKey(plan.stripeMonthlyLookupKey, { amount: plan.mensal, recurring: true }),
    ]);
    const allowInlinePriceFallback = plano === "pro" || plano === "pro_max";
    if (allowInlinePriceFallback) {
      if (setupPriceId) addStoredPrice(params, 0, setupPriceId);
      else addInlinePrice(params, 0, { amount: plan.implantacao, label: `${plan.label} · Implantação`, recurring: false, productId: plan.stripeProductId });
      if (monthlyPriceId) addStoredPrice(params, 1, monthlyPriceId);
      else addInlinePrice(params, 1, { amount: plan.mensal, label: plan.label, recurring: true, productId: plan.stripeProductId });
    } else {
      addStoredPrice(params, 0, requireStoredPrice(setupPriceId, plan.stripeSetupLookupKey));
      addStoredPrice(params, 1, requireStoredPrice(monthlyPriceId, plan.stripeMonthlyLookupKey));
    }

    const session = await stripePost("checkout/sessions", params);
    await entities.AssinaturaSaaS.update(String(assinatura.id), {
      stripe_checkout_session_id: text(session.id, 200),
      stripe_customer_id: typeof session.customer === "string" ? session.customer : "",
      stripe_subscription_id: typeof session.subscription === "string" ? session.subscription : "",
      atualizado_em: new Date().toISOString(),
    });

    return Response.json({
      checkoutUrl: text(session.url, 1200),
      sessionId: text(session.id, 200),
      plano,
    });
  } catch (caught) {
    const technicalMessage = caught instanceof Error ? text(caught.message, 500) : "Erro interno sem mensagem.";
    const error = caught instanceof CheckoutError
      ? caught
      : caught instanceof PublicCheckoutSecurityError
        ? new CheckoutError(caught.status, caught.message, caught.code)
        : new CheckoutError(500, "Não foi possível iniciar o pagamento agora.", "CHECKOUT_FAILED");
    if (assinaturaId) {
      await base44.asServiceRole.entities.AssinaturaSaaS.update(assinaturaId, {
        status: "incompleta",
        erro_provisionamento: caught instanceof CheckoutError ? error.message : technicalMessage,
        atualizado_em: new Date().toISOString(),
      }).catch(() => undefined);
    }
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  } finally {
    base44.cleanup?.();
  }
}