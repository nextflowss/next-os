import {
  activeWhatsAppConnection,
  decryptConnectionToken,
  normalizeWhatsAppPhone,
  uazapiJson,
  waText,
} from "./whatsapp-uazapi.ts";
import { generatePortalPin, hashPortalPin, portalPinSecret } from "./client-portal-security.ts";

export type NotificationAudience = "internal" | "portal";

function portalCredentialIdentity(client: any) {
  const email = waText(client?.email, 240).toLowerCase();
  const cpf = waText(client?.cpf, 40).replace(/\D/g, "");
  const cnpj = waText(client?.cnpj, 40).replace(/\D/g, "");
  return {
    email_normalized: email,
    cpf_normalized: cpf.length === 11 ? cpf : "",
    cnpj_normalized: cnpj.length === 14 ? cnpj : "",
  };
}

export type MirrorNotificationItem = {
  key: string;
  type: string;
  title: string;
  message: string;
  createdAt?: string;
  route?: string;
  target?: string;
  url?: string;
  priority?: "alta" | "normal";
};

function providerMessageId(payload: Record<string, any>) {
  return waText(
    payload?.messageid
      || payload?.messageId
      || payload?.id
      || payload?.data?.messageid
      || payload?.data?.messageId
      || payload?.data?.id,
    240,
  );
}

export function nextOSPublicOrigin(envGet: (name: string) => string | undefined = Deno.env.get) {
  return waText(envGet("NEXTOS_PUBLIC_ORIGIN") || "https://nextflowss.com", 1000).replace(/\/+$/, "");
}

export function notificationEmoji(type: string) {
  const normalized = waText(type, 80);
  if (normalized.includes("finance")) return "💰";
  if (normalized.includes("agenda")) return "📅";
  if (normalized.includes("ciclo")) return normalized.includes("critico") ? "🚨" : "🔄";
  if (normalized.includes("aprovacao")) return "⏳";
  if (normalized.includes("contrato")) return "📄";
  if (normalized.includes("roteiro")) return normalized.includes("ajuste") ? "🔄" : "📝";
  if (normalized.includes("entregavel")) return normalized.includes("ajuste") ? "🔄" : "🎬";
  if (normalized.includes("publicacao")) return "📣";
  if (normalized.includes("tarefa")) return "📌";
  return "🔔";
}

export function formatNotificationBatch(
  items: MirrorNotificationItem[],
  options: {
    audience: NotificationAudience;
    portalUrl?: string;
    internalOrigin?: string;
    initialPin?: string;
  },
) {
  const rows = (Array.isArray(items) ? items : []).slice(0, 8);
  const lines: string[] = [];

  if (options.audience === "portal" && options.initialPin) {
    lines.push("👋 *Portal do Cliente*");
    lines.push("Seu acesso foi criado e já está pronto para uso.");
    lines.push("");
    lines.push("🔐 *PIN de acesso*");
    lines.push(options.initialPin);
    lines.push("");
  }

  const totalLabel = rows.length === 1 ? "1 nova atualização" : `${rows.length} novas atualizações`;
  if (options.audience === "internal" && rows.length === 1) {
    lines.push("🔔 *Next OS*");
  } else {
    lines.push(options.audience === "portal" ? (options.portalUrl ? "🔔 *Atualizações do seu portal*" : "🔔 *Atualizações da Next*") : "🔔 *Central de notificações*");
    lines.push(`_${totalLabel}_`);
  }

  for (const item of rows) {
    lines.push("");
    lines.push(`${notificationEmoji(item.type)} *${waText(item.title, 220)}*`);
    const message = waText(item.message, 800);
    if (message) {
      const messageLines = message.split(/\n+/).map((line) => line.trim()).filter(Boolean);
      if (messageLines.length) {
        lines.push(`• ${messageLines[0]}`);
        for (const line of messageLines.slice(1)) lines.push(`  ${line}`);
      }
    }
  }

  const link = options.audience === "portal"
    ? waText(options.portalUrl, 1500)
    : waText(options.internalOrigin, 1000);
  if (link) {
    lines.push("");
    lines.push(options.audience === "portal" ? "🔗 *Acessar portal*" : "🔗 *Abrir Next OS*");
    lines.push(link);
  }

  return lines.join("\n");
}

async function transportForTenant(
  entities: any,
  empresaId: string,
  envGet: (name: string) => string | undefined,
) {
  const connection = await activeWhatsAppConnection(entities, empresaId);
  if (!connection || connection.status !== "connected" || connection.notificacoes_habilitadas === false) return null;
  const token = await decryptConnectionToken(connection, envGet);
  const baseUrl = waText(connection.server_url, 1000).replace(/\/+$/, "");
  if (!baseUrl || !token) return null;
  return { connection, token, baseUrl };
}

export async function sentNotificationKeys(
  entities: any,
  empresaId: string,
  audience: NotificationAudience,
  recipientId: string,
  keys: string[],
) {
  const wanted = new Set(keys.map((key) => waText(key, 700)).filter(Boolean));
  if (!wanted.size) return new Set<string>();
  const rows = await entities.WhatsAppNotificationDelivery.filter({
    empresa_id: empresaId,
    audience,
    recipient_id: recipientId,
    status: "sent",
  }, "-sent_at", 500).catch(() => []);
  return new Set((Array.isArray(rows) ? rows : [])
    .map((row: any) => waText(row.notification_key, 700))
    .filter((key: string) => wanted.has(key)));
}

async function recordDelivery(
  entities: any,
  payload: {
    empresaId: string;
    audience: NotificationAudience;
    recipientId: string;
    phone: string;
    notificationKey: string;
    status: "sent" | "failed";
    sentAt: string;
    providerMessageId?: string;
    errorCode?: string;
  },
) {
  await entities.WhatsAppNotificationDelivery.create({
    empresa_id: payload.empresaId,
    audience: payload.audience,
    recipient_id: payload.recipientId,
    recipient_phone_last4: normalizeWhatsAppPhone(payload.phone).slice(-4),
    notification_key: waText(payload.notificationKey, 700),
    status: payload.status,
    sent_at: payload.sentAt,
    provider_message_id: waText(payload.providerMessageId, 240),
    error_code: waText(payload.errorCode, 300),
  }).catch(() => undefined);
}

export async function sendPortalAccessOnce(options: {
  entities: any;
  empresaId: string;
  client: any;
  portalUrl: string;
  initialPin?: string;
  notificationKey: string;
  envGet?: (name: string) => string | undefined;
  fetchImpl?: typeof fetch;
  now?: Date;
}) {
  const envGet = options.envGet || Deno.env.get;
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now || new Date();
  const recipientId = waText(options.client?.id, 120);
  const phone = normalizeWhatsAppPhone(options.client?.telefone_whatsapp);
  const key = waText(options.notificationKey, 700);
  if (!recipientId || !phone || !key || !options.portalUrl) return { sent: false, unavailable: true };

  const existing = await sentNotificationKeys(options.entities, options.empresaId, "portal", recipientId, [key]);
  if (existing.has(key)) return { sent: false, duplicate: true };

  const transport = await transportForTenant(options.entities, options.empresaId, envGet).catch(() => null);
  if (!transport) return { sent: false, unavailable: true };
  if (phone === normalizeWhatsAppPhone(transport.connection?.numero_conectado)) {
    return { sent: false, unavailable: false, selfRecipient: true };
  }

  const clientName = waText(options.client?.nome_fantasia || options.client?.nome || "cliente", 160);
  const lines = [
    "👋 *Portal do Cliente*",
    `Olá, ${clientName}! Seu acesso ao Portal do Cliente já está disponível.`,
    "",
    "🔗 *Acesso*",
    options.portalUrl,
  ];
  if (options.initialPin) {
    lines.push("", "🔐 *PIN de acesso*", options.initialPin, "", "_Guarde este PIN para os próximos acessos._");
  } else {
    lines.push("", "_Use o PIN que você já cadastrou anteriormente._");
  }
  const message = lines.join("\n");
  try {
    const provider = await uazapiJson(fetchImpl, `${transport.baseUrl}/send/text`, {
      method: "POST",
      token: transport.token,
      body: JSON.stringify({
        number: phone,
        text: message,
        delay: Math.min(1800, Math.max(700, Math.round(message.length * 1.4))),
      }),
    });
    await recordDelivery(options.entities, {
      empresaId: options.empresaId,
      audience: "portal",
      recipientId,
      phone,
      notificationKey: key,
      status: "sent",
      sentAt: now.toISOString(),
      providerMessageId: providerMessageId(provider),
    });
    return { sent: true };
  } catch (error) {
    await recordDelivery(options.entities, {
      empresaId: options.empresaId,
      audience: "portal",
      recipientId,
      phone,
      notificationKey: key,
      status: "failed",
      sentAt: now.toISOString(),
      errorCode: (error as any)?.code || (error as any)?.message || "SEND_FAILED",
    });
    return { sent: false };
  }
}

export async function sendNotificationBatch(
  options: {
    entities: any;
    empresaId: string;
    audience: NotificationAudience;
    recipientId: string;
    phone: string;
    items: MirrorNotificationItem[];
    portalUrl?: string;
    internalOrigin?: string;
    initialPin?: string;
    envGet?: (name: string) => string | undefined;
    fetchImpl?: typeof fetch;
    now?: Date;
  },
) {
  const {
    entities,
    empresaId,
    audience,
    recipientId,
    items,
    portalUrl = "",
    internalOrigin = "",
    initialPin = "",
  } = options;
  const envGet = options.envGet || Deno.env.get;
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now || new Date();
  const phone = normalizeWhatsAppPhone(options.phone);
  if (!phone || !items.length) return { sent: 0, skipped: items.length, unavailable: !phone };

  const transport = await transportForTenant(entities, empresaId, envGet).catch(() => null);
  if (!transport) return { sent: 0, skipped: items.length, unavailable: true };
  if (phone === normalizeWhatsAppPhone(transport.connection?.numero_conectado)) {
    return { sent: 0, skipped: items.length, unavailable: false, selfRecipient: true };
  }

  const keys = items.map((item) => waText(item.key, 700)).filter(Boolean);
  const alreadySent = await sentNotificationKeys(entities, empresaId, audience, recipientId, keys);
  const seenPending = new Set<string>();
  const pending = items.filter((item) => {
    const key = waText(item.key, 700);
    if (!key || alreadySent.has(key) || seenPending.has(key)) return false;
    seenPending.add(key);
    return true;
  });
  if (!pending.length) return { sent: 0, skipped: items.length, unavailable: false };

  let sent = 0;
  for (let index = 0; index < pending.length; index += 8) {
    const batch = pending.slice(index, index + 8);
    const message = formatNotificationBatch(batch, {
      audience,
      portalUrl,
      internalOrigin,
      initialPin: index === 0 ? initialPin : "",
    });
    const delay = Math.min(1800, Math.max(700, Math.round(message.length * 1.4)));

    try {
      const provider = await uazapiJson(fetchImpl, `${transport.baseUrl}/send/text`, {
        method: "POST",
        token: transport.token,
        body: JSON.stringify({ number: phone, text: message, delay }),
      });
      const messageId = providerMessageId(provider);
      for (const item of batch) {
        await recordDelivery(entities, {
          empresaId,
          audience,
          recipientId,
          phone,
          notificationKey: waText(item.key, 700),
          status: "sent",
          sentAt: now.toISOString(),
          providerMessageId: messageId,
        });
        sent += 1;
      }
    } catch (error) {
      const errorCode = waText((error as any)?.code || (error as any)?.message || "SEND_FAILED", 300);
      for (const item of batch) {
        await recordDelivery(entities, {
          empresaId,
          audience,
          recipientId,
          phone,
          notificationKey: waText(item.key, 700),
          status: "failed",
          sentAt: now.toISOString(),
          errorCode,
        });
      }
    }
  }

  return { sent, skipped: items.length - sent, unavailable: false };
}

function randomPortalToken() {
  return `${crypto.randomUUID().replaceAll("-", "")}${crypto.randomUUID().replaceAll("-", "")}`;
}

export async function ensureClientPortalAccess(
  entities: any,
  empresaId: string,
  client: any,
  anchorCycle: any,
  envGet: (name: string) => string | undefined = Deno.env.get,
) {
  const clientId = waText(client?.id, 120);
  const cycleId = waText(anchorCycle?.id, 120);
  if (!empresaId || !clientId || !cycleId) return null;

  const shares = await entities.CycleShare.filter({
    empresa_id: empresaId,
    client_id: clientId,
    enabled: true,
  }, "created_at", 20).catch(() => []);
  let share = Array.isArray(shares) ? shares[0] || null : null;
  if (!share) {
    share = await entities.CycleShare.create({
      empresa_id: empresaId,
      client_id: clientId,
      cycle_id: cycleId,
      token: randomPortalToken(),
      enabled: true,
      created_at: new Date().toISOString(),
      created_by_user_id: "automacao:whatsapp_notifications",
    });
  }

  const credentials = await entities.ClientPortalCredential.filter({
    empresa_id: empresaId,
    cliente_id: clientId,
  }, "-pin_updated_at", 2).catch(() => []);
  let credential = Array.isArray(credentials) ? credentials[0] || null : null;
  let initialPin = "";
  if (!credential?.pin_hash) {
    const secret = portalPinSecret(envGet);
    if (!secret) return {
      share,
      portalUrl: `${nextOSPublicOrigin(envGet)}/portal?c=${encodeURIComponent(cycleId)}`,
      initialPin: "",
      pinConfigured: false,
    };
    initialPin = generatePortalPin();
    const timestamp = new Date().toISOString();
    credential = await entities.ClientPortalCredential.create({
      empresa_id: empresaId,
      cliente_id: clientId,
      pin_hash: await hashPortalPin(initialPin, clientId, secret),
      pin_updated_at: timestamp,
      created_at: timestamp,
      failed_attempts: 0,
      last_failed_at: "",
      locked_until: "",
      share_failed_attempts: 0,
      share_locked_until: "",
      ...portalCredentialIdentity(client),
    });
  }

  if (credential?.id) await entities.ClientPortalCredential.update(credential.id, portalCredentialIdentity(client)).catch(() => undefined);

  return {
    share,
    credential,
    portalUrl: `${nextOSPublicOrigin(envGet)}/portal?c=${encodeURIComponent(cycleId)}`,
    initialPin,
    pinConfigured: Boolean(credential?.pin_hash),
  };
}
