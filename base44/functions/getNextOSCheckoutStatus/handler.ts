import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";

function text(value: unknown, max = 500) {
  return String(value ?? "").trim().slice(0, max);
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
    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    const sessionId = text(body?.sessionId, 200);
    if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) {
      return Response.json({ error: "Sessão de checkout inválida.", code: "INVALID_SESSION" }, { status: 400 });
    }
    const rows = await base44.asServiceRole.entities.AssinaturaSaaS.filter({ stripe_checkout_session_id: sessionId }, "-created_date", 5).catch(() => []);
    const record = Array.isArray(rows) ? rows[0] : null;
    if (!record || record?.arquivado === true) {
      return Response.json({ error: "Checkout não encontrado.", code: "CHECKOUT_NOT_FOUND" }, { status: 404 });
    }
    return Response.json({
      status: text(record.status, 40),
      plano: text(record.plano, 40),
      empresaCriada: Boolean(record.empresa_id),
      provisionado: Boolean(record.provisionado_em),
      adminEmailMasked: maskEmail(record.admin_email),
    });
  } finally {
    base44.cleanup?.();
  }
}
