import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";

const PLAN_CONFIG = {
  start: { mensal: 19700, implantacao: 69000, label: "Next OS Start" },
  business: { mensal: 39700, implantacao: 169000, label: "Next OS Business" },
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

function safeOrigin(req: Request) {
  const configured = text(Deno.env.get("NEXTOS_PUBLIC_BASE_URL"), 500).replace(/\/$/, "");
  if (configured && /^https?:\/\//i.test(configured)) return configured;
  const origin = text(req.headers.get("origin"), 500).replace(/\/$/, "");
  if (origin && /^https?:\/\//i.test(origin)) return origin;
  throw new CheckoutError(503, "A URL pública do Next OS ainda não foi configurada.", "PUBLIC_BASE_URL_REQUIRED");
}

async function stripePost(path: string, params: URLSearchParams) {
  const secret = text(Deno.env.get("STRIPE_SECRET_KEY"), 500);
  if (!secret) throw new CheckoutError(503, "O Stripe ainda não foi configurado no ambiente.", "STRIPE_NOT_CONFIGURED");
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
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

function addInlinePrice(
  params: URLSearchParams,
  index: number,
  input: { name: string; amount: number; recurring?: boolean },
) {
  const prefix = `line_items[${index}]`;
  params.append(`${prefix}[quantity]`, "1");
  params.append(`${prefix}[price_data][currency]`, "brl");
  params.append(`${prefix}[price_data][unit_amount]`, String(input.amount));
  params.append(`${prefix}[price_data][product_data][name]`, input.name);
  if (input.recurring) params.append(`${prefix}[price_data][recurring][interval]`, "month");
}

export async function handleRequest(req: Request) {
  const base44 = createClientFromRequest(req);
  try {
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
    const existingProfiles = await entities.UsuarioAcesso.filter({ email_normalizado: adminEmail }, "-created_date", 50).catch(() => []);
    if ((Array.isArray(existingProfiles) ? existingProfiles : []).some((item: any) => item?.arquivado !== true && item?.status !== "revogado")) {
      throw new CheckoutError(409, "Este e-mail já possui acesso a uma empresa no Next OS.", "EMAIL_ALREADY_HAS_WORKSPACE");
    }
    const activeSubscriptions = await entities.AssinaturaSaaS.filter({ admin_email: adminEmail }, "-created_date", 50).catch(() => []);
    if ((Array.isArray(activeSubscriptions) ? activeSubscriptions : []).some((item: any) => item?.arquivado !== true && ["ativa", "inadimplente"].includes(String(item?.status || "")))) {
      throw new CheckoutError(409, "Já existe uma assinatura do Next OS vinculada a este e-mail.", "SUBSCRIPTION_ALREADY_EXISTS");
    }

    const now = new Date().toISOString();
    const plan = PLAN_CONFIG[plano];
    const assinatura = await entities.AssinaturaSaaS.create({
      plano,
      status: "checkout_criado",
      admin_nome: adminNome,
      admin_email: adminEmail,
      empresa_nome: empresaNome,
      valor_mensal_centavos: plan.mensal,
      valor_implantacao_centavos: plan.implantacao,
      moeda: "brl",
      criado_em: now,
      atualizado_em: now,
      arquivado: false,
    });

    const origin = safeOrigin(req);
    const params = new URLSearchParams();
    params.append("mode", "subscription");
    params.append("customer_email", adminEmail);
    params.append("success_url", `${origin}/next-os/ativar?session_id={CHECKOUT_SESSION_ID}`);
    params.append("cancel_url", `${origin}/next-os?checkout=cancelado`);
    params.append("client_reference_id", String(assinatura.id));
    params.append("metadata[assinatura_saas_id]", String(assinatura.id));
    params.append("metadata[plano]", plano);
    params.append("metadata[admin_email]", adminEmail);
    params.append("subscription_data[metadata][assinatura_saas_id]", String(assinatura.id));
    params.append("subscription_data[metadata][plano]", plano);
    params.append("subscription_data[metadata][admin_email]", adminEmail);
    addInlinePrice(params, 0, { name: `${plan.label} · Implantação`, amount: plan.implantacao });
    addInlinePrice(params, 1, { name: `${plan.label} · Mensalidade`, amount: plan.mensal, recurring: true });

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
    const error = caught instanceof CheckoutError
      ? caught
      : new CheckoutError(500, "Não foi possível iniciar o pagamento agora.", "CHECKOUT_FAILED");
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  } finally {
    base44.cleanup?.();
  }
}
