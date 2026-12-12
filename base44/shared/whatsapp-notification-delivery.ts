import {
  activeWhatsAppConnection,
  decryptConnectionToken,
  normalizeWhatsAppPhone,
  uazapiJson,
  waText,
} from "./whatsapp-uazapi.ts";
import { generatePortalPin, hashPortalPin, portalPinSecret } from "./client-portal-security.ts";
import { portalGreetingName } from "./client-representative.ts";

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
  summary?: {
    category: "task" | "material";
    client?: string;
    task?: string;
    piece?: string;
    due?: string;
    state?: "late" | "today" | "upcoming" | "review";
    daysLate?: number;
    url?: string;
  };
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

export function notificationHeader(item: MirrorNotificationItem, audience: NotificationAudience) {
  const type = waText(item?.type, 100).toLowerCase();
  const title = waText(item?.title, 220).toLowerCase();
  const combined = `${type} ${title}`;

  if (/gravação amanhã|gravação em 2 horas/.test(title)) return "⏰ *Lembrete*";
  if (combined.includes("agenda") || combined.includes("gravação agendada") || combined.includes("gravação reagendada") || combined.includes("gravação cancelada")) {
    return "📅 *Agenda*";
  }
  if (combined.includes("finance")) {
    return audience === "portal" ? "💰 *Cobrança*" : "💰 *Financeiro*";
  }
  if (combined.includes("ajuste")) return "🔄 *Ajuste*";
  if (combined.includes("aprov") || combined.includes("aguardando aprovação")) {
    return combined.includes("aprovou") || combined.includes("aprovado")
      ? "✅ *Aprovação*"
      : "⏳ *Aprovação*";
  }
  if (combined.includes("publicacao") || combined.includes("publicação") || combined.includes("publicado")) return "📣 *Publicação*";
  if (combined.includes("contrato")) return "📄 *Contrato*";
  if (combined.includes("comercial") || combined.includes("lead")) return "💼 *Comercial*";
  if (combined.includes("ciclo")) return combined.includes("critico") || combined.includes("crítico") ? "🚨 *Alerta*" : "🔄 *Ciclo*";
  if (combined.includes("projeto")) return "📁 *Projeto*";
  if (combined.includes("tarefa")) {
    if (/vence|atras|em andamento|revisar prazo/.test(title)) return "⏰ *Lembrete*";
    return "📌 *Aviso*";
  }
  if (combined.includes("roteiro")) return "📝 *Roteiro*";
  if (combined.includes("entregavel") || combined.includes("entregável") || combined.includes("vídeo")) return "🎬 *Entregável*";
  if (/lembrete|vence|atras|em andamento/.test(title)) return "⏰ *Lembrete*";
  return "📌 *Aviso*";
}

function compactPortalNotificationRows(rows: MirrorNotificationItem[]) {
  const compactTypes = new Set(["financeiro", "publicacao"]);
  const rendered = new Set<string>();
  const output: MirrorNotificationItem[] = [];

  for (const item of rows) {
    const type = waText(item?.type, 80);
    if (!compactTypes.has(type)) {
      output.push(item);
      continue;
    }
    if (rendered.has(type)) continue;
    rendered.add(type);

    const group = rows.filter((candidate) => waText(candidate?.type, 80) === type);
    if (group.length === 1) {
      output.push(group[0]);
      continue;
    }

    output.push({
      ...group[0],
      title: type === "financeiro"
        ? `${group.length} pendências financeiras`
        : `${group.length} conteúdos publicados`,
      message: group
        .map((candidate) => waText(candidate?.message, 700))
        .filter(Boolean)
        .join("\n"),
    });
  }

  return output;
}

function formatInternalNotificationMessage(message: string) {
  const sourceLines = waText(message, 800)
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!sourceLines.length) return [] as string[];

  let first = sourceLines[0];
  const meta: Record<string, string> = {};
  const extra: string[] = [];

  const captureMeta = (segment: string) => {
    const value = segment.trim();
    const labels: Array<[string, string]> = [
      ["Cliente:", "client"],
      ["Período:", "period"],
      ["Prazo:", "due"],
      ["Projeto:", "project"],
      ["Data:", "date"],
      ["Status:", "status"],
    ];
    for (const [label, key] of labels) {
      if (value.startsWith(label)) {
        meta[key] = value.slice(label.length).trim();
        return true;
      }
    }
    return false;
  };

  if (captureMeta(first)) first = "";

  for (const line of sourceLines.slice(1)) {
    const parts = line.split(/\s+·\s+/).map((part) => part.trim()).filter(Boolean);
    let captured = false;
    if (parts.length > 1) {
      captured = parts.every((part) => captureMeta(part));
    } else {
      captured = captureMeta(line);
    }
    if (!captured) {
      const normalized = line.replace(/^Sua ação:\s*/i, "Ação: ");
      extra.push(/^Roteiros?:$/i.test(normalized) ? `*${normalized}*` : normalized);
    }
  }

  // Também entende mensagens antigas em linha única:
  // "Título · Cliente: X · Período: Y · Prazo: Z".
  if (sourceLines.length === 1) {
    const parts = first.split(/\s+·\s+/).map((part) => part.trim()).filter(Boolean);
    if (parts.length > 1) {
      const title = parts.shift() || first;
      for (const part of parts) {
        if (!captureMeta(part)) extra.push(part);
      }
      return [
        `• ${title}`,
        "",
        ...(meta.client ? [`Cliente: ${meta.client}`] : []),
        ...(meta.period && meta.due
          ? [`Período: ${meta.period}  Prazo: ${meta.due}`]
          : [
              ...(meta.period ? [`Período: ${meta.period}`] : []),
              ...(meta.due ? [`Prazo: ${meta.due}`] : []),
            ]),
        ...(meta.project ? [`Projeto: ${meta.project}`] : []),
        ...(meta.date ? [`Data: ${meta.date}`] : []),
        ...(meta.status ? [`Status: ${meta.status}`] : []),
        ...extra,
      ].filter((line, index, all) => line !== "" || (index > 0 && index < all.length - 1));
    }
  }

  return [
    ...(first ? [`• ${first}`, ""] : []),
    ...(meta.client ? [`Cliente: ${meta.client}`] : []),
    ...(meta.period && meta.due
      ? [`Período: ${meta.period}  Prazo: ${meta.due}`]
      : [
          ...(meta.period ? [`Período: ${meta.period}`] : []),
          ...(meta.due ? [`Prazo: ${meta.due}`] : []),
        ]),
    ...(meta.project ? [`Projeto: ${meta.project}`] : []),
    ...(meta.date ? [`Data: ${meta.date}`] : []),
    ...(meta.status ? [`Status: ${meta.status}`] : []),
    ...extra,
  ].filter((line, index, all) => line !== "" || (index > 0 && index < all.length - 1));
}

function notificationDue(value: unknown) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(waText(value, 20));
  return match ? `${match[3]}/${match[2]}` : "";
}

function formatInternalDigest(items: MirrorNotificationItem[], origin: string) {
  const entries = items.map((item) => item.summary).filter(Boolean) as NonNullable<MirrorNotificationItem["summary"]>[];
  const category = entries[0]?.category;
  const lines: string[] = [];
  if (category === "material") {
    lines.push("🎬 *Materiais disponíveis para edição*");
    for (const entry of entries) {
      lines.push("");
      lines.push(`• ${waText(entry.client || "Cliente", 120)} — ${waText(entry.task || "Gravação", 120)}`);
      if (entry.piece) lines.push(`  Peça: ${waText(entry.piece, 120)}`);
      if (entry.due) lines.push(`  Prazo da edição: ${notificationDue(entry.due)}`);
      if (entry.url) lines.push(`  Pasta: ${waText(entry.url, 700)}`);
    }
  } else {
    lines.push("📋 *Resumo de tarefas*");
    const groups = [
      { state: "late", title: "em atraso" },
      { state: "review", title: "com prazo para revisar" },
      { state: "today", title: "vencem hoje" },
      { state: "upcoming", title: "vencem no próximo dia útil" },
    ];
    for (const group of groups) {
      const selected = entries.filter((entry) => entry.state === group.state);
      if (!selected.length) continue;
      lines.push("");
      const singular = group.state === "today" ? "vence hoje"
        : group.state === "upcoming" ? "vence no próximo dia útil"
        : group.state === "late" ? "em atraso"
        : "com prazo para revisar";
      lines.push(`*${selected.length} ${selected.length === 1 ? "tarefa" : "tarefas"} ${selected.length === 1 ? singular : group.title}*`);
      for (const entry of selected) {
        const client = waText(entry.client, 110);
        const task = waText(entry.task || "Tarefa", 150);
        const due = notificationDue(entry.due);
        const late = Number(entry.daysLate || 0);
        lines.push(`• ${client ? client + " — " : ""}${task}${due ? ` · ${due}` : ""}${late > 0 ? ` (${late}d)` : ""}`);
      }
    }
  }
  if (origin) lines.push("", "🔗 *Abrir Next OS*", origin);
  return lines.join("\n");
}

export function formatNotificationBatch(
  items: MirrorNotificationItem[],
  options: {
    audience: NotificationAudience;
    portalUrl?: string;
    internalOrigin?: string;
    initialPin?: string;
    recipientLabel?: string;
  },
) {
  const rawRows = (Array.isArray(items) ? items : []).slice(0, 8);
  if (options.audience === "internal" && rawRows.length && rawRows.every((item) =>
    item.summary?.category && item.summary.category === rawRows[0]?.summary?.category)) {
    return formatInternalDigest(rawRows, waText(options.internalOrigin, 1000));
  }
  const rows = options.audience === "portal" ? compactPortalNotificationRows(rawRows) : rawRows;
  const lines: string[] = [];
  const recipientLabel = waText(options.recipientLabel, 160);
  const singlePortalAgenda = options.audience === "portal"
    && rows.length === 1
    && String(rows[0]?.type || "").startsWith("agenda");

  if (options.audience === "portal" && options.initialPin) {
    lines.push("🔐 *Acesso ao portal*");
    if (recipientLabel) lines.push(`Empresa: ${recipientLabel}`);
    lines.push("");
    lines.push("Seu acesso foi criado e já está pronto para uso.");
    lines.push("");
    lines.push("*PIN de acesso*");
    lines.push(options.initialPin);
    lines.push("");
  }

  const totalLabel = rawRows.length === 1 ? "1 nova atualização" : `${rawRows.length} novas atualizações`;
  if (options.audience === "internal" && rows.length === 1) {
    lines.push(notificationHeader(rows[0], "internal"));
  } else if (options.audience === "portal") {
    if (!options.initialPin && rows.length === 1) {
      lines.push(notificationHeader(rows[0], "portal"));
      if (recipientLabel && !singlePortalAgenda) lines.push(`Empresa: ${recipientLabel}`);
    } else if (!options.initialPin) {
      lines.push("📌 *Avisos*");
      if (recipientLabel) lines.push(`Empresa: ${recipientLabel}`);
    }
    if (rawRows.length > 1) lines.push(`_${totalLabel}_`);
  } else {
    lines.push("🔔 *Central de notificações*");
    lines.push(`_${totalLabel}_`);
  }

  for (const item of rows) {
    lines.push("");
    lines.push(`*${waText(item.title, 220)}*`);
    const message = waText(item.message, 800);
    if (message) {
      if (options.audience === "internal") {
        lines.push(...formatInternalNotificationMessage(message));
      } else {
        const messageLines = message.split(/\n+/).map((line) => line.trim()).filter(Boolean);
        if (messageLines.length) {
          for (const [index, line] of messageLines.entries()) {
            if (/^•\s+/.test(line)) lines.push(line);
            else if (/^Roteiros?:$/i.test(line)) lines.push(`*${line}*`);
            else if (/^(Empresa|Cliente|Período|Data|Horário|Status|Projeto):/i.test(line)) lines.push(line);
            else lines.push(index === 0 ? `• ${line}` : `  ${line}`);
          }
        }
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
  const wanted = [...new Set(keys.map((key) => waText(key, 700)).filter(Boolean))];
  if (!wanted.length) return new Set<string>();

  // Consulta cada chave de forma sequencial. O espelho pode produzir muitos itens
  // ao mesmo tempo; consultas paralelas aqui pressionavam o backend e, quando uma
  // leitura falhava, o erro era tratado como "não enviado", causando reenvios.
  // Em falha transitória, adotamos fail-closed: pulamos a chave nesta execução e
  // deixamos a próxima rodada tentar novamente, evitando spam duplicado.
  const found = new Set<string>();
  for (const key of wanted) {
    let rows: any[] | null = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const result = await entities.WhatsAppNotificationDelivery.filter({
          empresa_id: empresaId,
          audience,
          recipient_id: recipientId,
          notification_key: key,
          status: "sent",
        }, "-sent_at", 1);
        rows = Array.isArray(result) ? result : [];
        break;
      } catch {
        if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 80));
      }
    }
    if (rows === null) {
      found.add(key);
      continue;
    }
    if (rows.length) found.add(key);
  }
  return found;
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

const DELIVERY_RESERVATION_TTL_MS = 2 * 60 * 1000;

async function finalizeReservedDelivery(
  entities: any,
  reservation: any,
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
  if (reservation?.id) {
    const updated = await entities.WhatsAppNotificationDelivery.update(reservation.id, {
      status: payload.status,
      sent_at: payload.sentAt,
      provider_message_id: waText(payload.providerMessageId, 240),
      error_code: waText(payload.errorCode, 300),
    }).then(() => true).catch(() => false);
    if (updated) return;
  }
  await recordDelivery(entities, payload);
}

async function reserveNotificationDelivery(
  entities: any,
  payload: {
    empresaId: string;
    audience: NotificationAudience;
    recipientId: string;
    phone: string;
    notificationKey: string;
    now: Date;
  },
) {
  const key = waText(payload.notificationKey, 700);
  if (!key) return { reservation: null, reason: "invalid" as const };

  const existing = await sentNotificationKeys(
    entities,
    payload.empresaId,
    payload.audience,
    payload.recipientId,
    [key],
  );
  if (existing.has(key)) return { reservation: null, reason: "duplicate" as const };

  const reservation = await entities.WhatsAppNotificationDelivery.create({
    empresa_id: payload.empresaId,
    audience: payload.audience,
    recipient_id: payload.recipientId,
    recipient_phone_last4: normalizeWhatsAppPhone(payload.phone).slice(-4),
    notification_key: key,
    status: "pending",
    sent_at: payload.now.toISOString(),
    provider_message_id: "",
    error_code: "",
  }).catch(() => null);
  if (!reservation?.id) return { reservation: null, reason: "reservation_failed" as const };

  const sentAfterClaim = await sentNotificationKeys(
    entities,
    payload.empresaId,
    payload.audience,
    payload.recipientId,
    [key],
  );
  if (sentAfterClaim.has(key)) {
    await finalizeReservedDelivery(entities, reservation, {
      ...payload,
      notificationKey: key,
      status: "failed",
      sentAt: payload.now.toISOString(),
      errorCode: "DUPLICATE_AFTER_RESERVATION",
    });
    return { reservation: null, reason: "duplicate" as const };
  }

  const pendingRows = await entities.WhatsAppNotificationDelivery.filter({
    empresa_id: payload.empresaId,
    audience: payload.audience,
    recipient_id: payload.recipientId,
    notification_key: key,
    status: "pending",
  }, "-sent_at", 50).catch(() => []);
  const nowMs = payload.now.getTime();
  const freshReservations = (Array.isArray(pendingRows) ? pendingRows : [])
    .filter((row: any) => {
      if (!row?.id) return false;
      const reservedAt = Date.parse(String(row.sent_at || ""));
      return Number.isFinite(reservedAt) && nowMs - reservedAt <= DELIVERY_RESERVATION_TTL_MS;
    })
    .sort((left: any, right: any) => {
      const leftAt = Date.parse(String(left?.sent_at || "")) || 0;
      const rightAt = Date.parse(String(right?.sent_at || "")) || 0;
      if (leftAt !== rightAt) return leftAt - rightAt;
      return String(left?.id || "").localeCompare(String(right?.id || ""));
    });
  const winner = freshReservations[0];

  if (winner?.id && String(winner.id) !== String(reservation.id)) {
    await finalizeReservedDelivery(entities, reservation, {
      ...payload,
      notificationKey: key,
      status: "failed",
      sentAt: payload.now.toISOString(),
      errorCode: "DELIVERY_RESERVATION_CONTENDED",
    });
    return { reservation: null, reason: "contended" as const };
  }

  return { reservation, reason: "claimed" as const };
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

  const transport = await transportForTenant(options.entities, options.empresaId, envGet).catch(() => null);
  if (!transport) return { sent: false, unavailable: true };
  if (phone === normalizeWhatsAppPhone(transport.connection?.numero_conectado)) {
    return { sent: false, unavailable: false, selfRecipient: true };
  }

  const claim = await reserveNotificationDelivery(options.entities, {
    empresaId: options.empresaId,
    audience: "portal",
    recipientId,
    phone,
    notificationKey: key,
    now,
  });
  if (!claim.reservation) {
    return {
      sent: false,
      duplicate: claim.reason === "duplicate" || claim.reason === "contended",
      unavailable: claim.reason === "reservation_failed",
    };
  }

  const clientName = waText(options.client?.nome_fantasia || options.client?.nome || "cliente", 160);
  const lines = [
    `👋 *Portal do Cliente · ${clientName}*`,
    `Olá, ${portalGreetingName(options.client)}! Seu acesso ao Portal do Cliente já está disponível.`,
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
    await finalizeReservedDelivery(options.entities, claim.reservation, {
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
    await finalizeReservedDelivery(options.entities, claim.reservation, {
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
    recipientLabel?: string;
    groupInternal?: boolean;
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
    recipientLabel = "",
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
  const candidates = items.filter((item) => {
    const key = waText(item.key, 700);
    if (!key || alreadySent.has(key) || seenPending.has(key)) return false;
    seenPending.add(key);
    return true;
  });
  if (!candidates.length) return { sent: 0, skipped: items.length, unavailable: false };

  const reserved: Array<{ item: MirrorNotificationItem; reservation: any }> = [];
  for (const item of candidates) {
    const claim = await reserveNotificationDelivery(entities, {
      empresaId,
      audience,
      recipientId,
      phone,
      notificationKey: waText(item.key, 700),
      now,
    });
    if (claim.reservation) reserved.push({ item, reservation: claim.reservation });
  }
  if (!reserved.length) return { sent: 0, skipped: items.length, unavailable: false };

  let sent = 0;
  // Consolidar somente resumos internos e liberacoes de materiais. Outros avisos
  // (financeiro, aprovacoes, portal) preservam o contrato de envio individual.
  const batches: typeof reserved[] = [];
  const pending = [...reserved];
  while (pending.length) {
    const first = pending.shift()!;
    const category = audience === "internal" && options.groupInternal ? first.item.summary?.category : "";
    if (!category) {
      batches.push([first]);
      continue;
    }
    const batch = [first];
    for (let i = 0; i < pending.length && batch.length < 8;) {
      if (pending[i].item.summary?.category === category) batch.push(pending.splice(i, 1)[0]);
      else i += 1;
    }
    batches.push(batch);
  }
  for (let index = 0; index < batches.length; index += 1) {
    const batch = batches[index];
    const batchItems = batch.map((entry) => entry.item);
    const message = formatNotificationBatch(batchItems, {
      audience,
      portalUrl,
      internalOrigin,
      initialPin: index === 0 ? initialPin : "",
      recipientLabel,
    });
    const delay = Math.min(1800, Math.max(700, Math.round(message.length * 1.4)));

    try {
      const provider = await uazapiJson(fetchImpl, `${transport.baseUrl}/send/text`, {
        method: "POST",
        token: transport.token,
        body: JSON.stringify({ number: phone, text: message, linkPreview: false, delay }),
      });
      const messageId = providerMessageId(provider);
      for (const entry of batch) {
        await finalizeReservedDelivery(entities, entry.reservation, {
          empresaId,
          audience,
          recipientId,
          phone,
          notificationKey: waText(entry.item.key, 700),
          status: "sent",
          sentAt: now.toISOString(),
          providerMessageId: messageId,
        });
        sent += 1;
      }
    } catch (error) {
      const errorCode = waText((error as any)?.code || (error as any)?.message || "SEND_FAILED", 300);
      for (const entry of batch) {
        await finalizeReservedDelivery(entities, entry.reservation, {
          empresaId,
          audience,
          recipientId,
          phone,
          notificationKey: waText(entry.item.key, 700),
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

async function portalFilterWithRetry(
  entity: any,
  query: Record<string, unknown>,
  sort: string,
  limit: number,
) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const rows = await entity.filter(query, sort, limit);
      return Array.isArray(rows) ? rows : [];
    } catch (error) {
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 80));
        continue;
      }
      throw error;
    }
  }
  return [];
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

  let shares: any[] = [];
  try {
    shares = await portalFilterWithRetry(entities.CycleShare, {
      empresa_id: empresaId,
      client_id: clientId,
      enabled: true,
    }, "created_at", 20);
  } catch {
    return null;
  }
  let share = shares[0] || null;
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

  let credentials: any[] = [];
  try {
    credentials = await portalFilterWithRetry(entities.ClientPortalCredential, {
      empresa_id: empresaId,
      cliente_id: clientId,
    }, "-pin_updated_at", 100);
    credentials = [...credentials].sort((a: any, b: any) => {
      const aLastLogin = waText(a?.last_login_at, 80);
      const bLastLogin = waText(b?.last_login_at, 80);
      if (Boolean(aLastLogin) !== Boolean(bLastLogin)) return bLastLogin ? 1 : -1;
      return bLastLogin.localeCompare(aLastLogin)
        || waText(b?.pin_updated_at, 80).localeCompare(waText(a?.pin_updated_at, 80))
        || waText(b?.created_at, 80).localeCompare(waText(a?.created_at, 80))
        || waText(b?.id, 120).localeCompare(waText(a?.id, 120));
    });
  } catch {
    return null;
  }
  let credential = credentials[0] || null;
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

  if (credential?.id) {
    const refreshed = await entities.ClientPortalCredential.update(credential.id, portalCredentialIdentity(client)).catch(() => null);
    if (refreshed) credential = refreshed;
    const keepId = waText(credential?.id, 120);
    if (keepId && credentials.length > 1) {
      await Promise.all(credentials
        .filter((item: any) => waText(item?.id, 120) && waText(item.id, 120) !== keepId)
        .map((item: any) => entities.ClientPortalCredential.delete(String(item.id)).catch(() => undefined)));
    }
  }

  return {
    share,
    credential,
    portalUrl: `${nextOSPublicOrigin(envGet)}/portal?c=${encodeURIComponent(cycleId)}`,
    initialPin,
    pinConfigured: Boolean(credential?.pin_hash),
  };
}
