import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { resolveAccessProfile } from "../../shared/nextos-access.ts";

function safeText(value: unknown, max = 5000) {
  return String(value ?? "").trim().slice(0, max);
}

function publicKey() {
  return safeText(Deno.env.get("VAPID_PUBLIC_KEY"), 2000);
}

function validSubscription(body: any) {
  const subscription = body?.subscription || {};
  const endpoint = safeText(subscription?.endpoint, 5000);
  const p256dh = safeText(subscription?.keys?.p256dh, 1000);
  const auth = safeText(subscription?.keys?.auth, 1000);
  if (!endpoint.startsWith("https://") || !p256dh || !auth) return null;
  return { endpoint, p256dh, auth };
}

export async function handleRequest(request: Request) {
  const base44 = createClientFromRequest(request);
  try {
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });

    const entities = base44.asServiceRole.entities;
    const access = await resolveAccessProfile(user, entities, { allowBootstrap: true, touchLastAccess: false, empresaId: String(body?.empresaId || "") });
    if (!access.allowed || !access.rawProfile) return Response.json({ error: "Access denied." }, { status: 403 });

    const body = await request.json().catch(() => ({}));
    const operation = safeText(body?.operation, 80);
    const key = publicKey();

    if (operation === "config") {
      return Response.json({ configured: Boolean(key), publicKey: key });
    }

    const empresaId = safeText(access.rawProfile.empresa_id, 160);
    const usuarioId = safeText(access.rawProfile.id || user.id, 180);
    if (!empresaId || !usuarioId) return Response.json({ error: "Invalid user context." }, { status: 403 });

    if (operation === "subscribe") {
      if (!key) return Response.json({ error: "Web Push is not configured.", code: "VAPID_NOT_CONFIGURED" }, { status: 503 });
      const parsed = validSubscription(body);
      if (!parsed) return Response.json({ error: "Invalid push subscription." }, { status: 400 });

      const now = new Date().toISOString();
      const rows = await entities.WebPushSubscription.filter(
        { empresa_id: empresaId, usuario_id: usuarioId, audience: "internal" },
        "-last_seen_at",
        100,
      ).catch(() => []);
      const current = (Array.isArray(rows) ? rows : []).find((item: any) => safeText(item.endpoint, 5000) === parsed.endpoint);
      const payload = {
        empresa_id: empresaId,
        usuario_id: usuarioId,
        client_id: "",
        audience: "internal",
        endpoint: parsed.endpoint,
        p256dh: parsed.p256dh,
        auth: parsed.auth,
        target_url: "/os/hoje",
        user_agent: safeText(body?.userAgent, 1200),
        platform: safeText(body?.platform, 120),
        active: true,
        last_seen_at: now,
        disabled_at: "",
        failure_count: 0,
        last_error: "",
      };
      const saved = current?.id
        ? await entities.WebPushSubscription.update(current.id, payload)
        : await entities.WebPushSubscription.create({ ...payload, subscribed_at: now });

      return Response.json({ ok: true, subscriptionId: safeText(saved?.id, 180) });
    }

    if (operation === "unsubscribe") {
      const endpoint = safeText(body?.endpoint, 5000);
      const rows = await entities.WebPushSubscription.filter(
        { empresa_id: empresaId, usuario_id: usuarioId, audience: "internal" },
        "-last_seen_at",
        100,
      ).catch(() => []);
      const now = new Date().toISOString();
      let updated = 0;
      for (const item of (Array.isArray(rows) ? rows : [])) {
        if (endpoint && safeText(item.endpoint, 5000) !== endpoint) continue;
        if (item.active !== false) {
          await entities.WebPushSubscription.update(item.id, { active: false, disabled_at: now, last_seen_at: now }).catch(() => undefined);
          updated += 1;
        }
      }
      return Response.json({ ok: true, updated });
    }

    return Response.json({ error: "Invalid operation." }, { status: 400 });
  } catch {
    return Response.json({ error: "Push notification setup failed." }, { status: 500 });
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
