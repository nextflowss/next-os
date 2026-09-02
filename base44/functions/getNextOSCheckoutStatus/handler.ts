import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import {
  normalizeActivationToken,
  PublicCheckoutSecurityError,
  requireAllowedOrigin,
  safeEqual,
  sha256,
} from "../../shared/checkout-public-security.ts";

function text(value: unknown, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}

function safeOrigin() {
  const configured = text(Deno.env.get("NEXTOS_PUBLIC_BASE_URL"), 500).replace(/\/$/, "");
  if (configured && /^https:\/\//i.test(configured)) return configured;
  throw new PublicCheckoutSecurityError(
    503,
    "A URL pública HTTPS do Next OS ainda não foi configurada.",
    "PUBLIC_BASE_URL_REQUIRED",
  );
}

function maskEmail(value: unknown) {
  const email = text(value, 254).toLowerCase();
  const [local, domain] = email.split("@");
  if (!local || !domain) return "";
  return `${local.slice(0, 2)}***@${domain}`;
}

export async function handleRequest(req: Request) {
  const base44 = createClientFromRequest(req);
  try {
    requireAllowedOrigin(req, safeOrigin());
    await base44.auth.me().catch(() => null);

    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    const sessionId = text(body?.sessionId, 200);
    const activationToken = normalizeActivationToken(body?.activationToken);
    if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) {
      return Response.json({ error: "Sessão de checkout inválida.", code: "INVALID_SESSION" }, { status: 400 });
    }

    const rows = await base44.asServiceRole.entities.AssinaturaSaaS.filter(
      { stripe_checkout_session_id: sessionId },
      "-created_date",
      5,
    ).catch(() => []);
    const record = Array.isArray(rows) ? rows[0] : null;
    const tokenHash = await sha256(activationToken);
    if (
      !record
      || record?.arquivado === true
      || !safeEqual(tokenHash, text(record.activation_token_hash, 256))
    ) {
      return Response.json({ error: "Checkout não encontrado.", code: "CHECKOUT_NOT_FOUND" }, { status: 404 });
    }

    return Response.json({
      status: text(record.status, 40),
      plano: text(record.plano, 40),
      empresaCriada: Boolean(record.empresa_id),
      provisionado: Boolean(record.provisionado_em),
      adminEmailMasked: maskEmail(record.admin_email),
    });
  } catch (caught) {
    const error = caught instanceof PublicCheckoutSecurityError
      ? caught
      : new PublicCheckoutSecurityError(500, "Não foi possível consultar o pagamento agora.", "CHECKOUT_STATUS_FAILED");
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  } finally {
    base44.cleanup?.();
  }
}
