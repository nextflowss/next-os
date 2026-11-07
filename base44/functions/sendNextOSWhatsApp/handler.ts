import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canReadResource, planHasCapability, resolveAccessProfile } from "../../shared/nextos-access.ts";
import {
  WhatsAppUazapiError,
  activeWhatsAppConnection,
  decryptConnectionToken,
  legacyUazapiInstanceToken,
  normalizeWhatsAppPhone,
  whatsappPhonesEquivalent,
  uazapiAdminToken,
  uazapiBaseUrl,
  uazapiJson,
  waText,
} from "../../shared/whatsapp-uazapi.ts";

class WhatsAppRelayError extends Error {
  constructor(public status: number, message: string, public code: string) { super(message); }
}

export type WhatsAppRelayDependencies = {
  createClient?: typeof createClientFromRequest;
  fetchImpl?: typeof fetch;
  envGet?: (name: string) => string | undefined;
  now?: () => Date;
  uuid?: () => string;
};

function text(value: unknown, max = 2000) {
  return waText(value, max);
}

function normalizePhone(value: unknown) {
  return normalizeWhatsAppPhone(value);
}

function portalMessage(client: any, url: string, initialPin = "") {
  const firstName = text(client?.nome, 160).split(/\s+/)[0] || "cliente";
  return [
    `Olá, ${firstName}!`,
    "",
    "Seu Portal do Cliente da Next está disponível. Este é o seu link permanente: guarde para acompanhar todos os meses sem precisar receber um link novo.",
    "",
    "No portal você pode:",
    "• acompanhar o andamento das tarefas e do mês atual;",
    "• consultar meses anteriores no histórico;",
    "• ver gravações, reuniões e publicações agendadas;",
    "• revisar roteiros, aprovar ou solicitar ajustes;",
    "• acessar entregáveis, vídeos e arquivos finais;",
    "• consultar cobranças, pagamentos e vencimentos por competência;",
    "• abrir o contrato quando precisar — ele fica oculto por padrão.",
    "",
    "Acesse seu portal:",
    url,
    ...(initialPin ? ["", `PIN de acesso: ${initialPin}`, "Guarde também este PIN: ele continua o mesmo nos próximos meses."] : ["", "Use o PIN do Portal que você já recebeu."]),
  ].join("\n");
}

function safeSecretEqual(left: string, right: string) {
  if (!left || !right || left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return mismatch === 0;
}

function providerMessageId(payload: Record<string, any>) {
  return text(payload?.messageid || payload?.messageId || payload?.id || payload?.message?.messageid || payload?.message?.id, 240);
}

function webhookCorrelation(payload: Record<string, any>) {
  const eventType = text(payload?.EventType, 80).toLowerCase();
  if (eventType === "connection") {
    return text(payload?.event_id || `connection:${payload?.instanceName || ""}:${payload?.instance?.status || ""}:${payload?.instance?.lastDisconnect || ""}`, 500);
  }
  if (eventType === "messages") {
    return text(payload?.message?.messageid || payload?.message?.id || `message:${payload?.message?.chatid || ""}:${payload?.message?.messageTimestamp || ""}`, 500);
  }
  if (eventType === "messages_update") {
    const ids = Array.isArray(payload?.event?.MessageIDs) ? payload.event.MessageIDs.map((value: unknown) => text(value, 120)).filter(Boolean) : [];
    return text(`update:${ids.join(",")}:${payload?.state || payload?.event?.Type || ""}:${payload?.event?.Timestamp || ""}`, 500);
  }
  return text(`${eventType}:${payload?.event_id || payload?.instanceName || ""}:${payload?.owner || ""}`, 500);
}

function inboundMessageSender(payload: Record<string, any>) {
  const message = payload?.message && typeof payload.message === "object" ? payload.message : {};
  if (message?.fromMe === true) return "";
  return normalizePhone(message?.sender_pn || message?.sender || message?.chatid);
}

async function authorizedWhatsAppUser(entities: any, empresaId: string, sender: string) {
  if (!sender) return null;
  const rows = await entities.UsuarioAcesso.filter({ empresa_id: empresaId }, "-updated_date", 500).catch(() => []);
  const matches = (Array.isArray(rows) ? rows : []).filter((profile: any) =>
    profile?.arquivado !== true
    && profile?.status === "ativo"
    && profile?.whatsapp_agente_habilitado === true
    && Boolean(String(profile?.user_id || "").trim())
    && whatsappPhonesEquivalent(profile?.whatsapp_numero_autorizado, sender)
  );
  return matches.length === 1 ? matches[0] : null;
}

function webhookSnapshot(payload: Record<string, any>, authorizedProfile: any = null) {
  const eventType = text(payload?.EventType, 80).toLowerCase();
  const owner = normalizePhone(payload?.owner);
  const message = payload?.message && typeof payload.message === "object" ? payload.message : {};
  const content = message?.content && typeof message.content === "object" && !Array.isArray(message.content) ? message.content : {};
  const sender = inboundMessageSender(payload) || normalizePhone(message?.sender || message?.sender_pn || payload?.event?.sender_pn || payload?.event?.Sender);
  const messageIds = Array.isArray(payload?.event?.MessageIDs)
    ? payload.event.MessageIDs.map((value: unknown) => text(value, 120)).filter(Boolean).slice(0, 20)
    : [];
  const interactiveResponseId = text(message?.buttonOrListid, 240);
  const messageText = text(
    interactiveResponseId
      || message?.text
      || message?.body
      || (typeof message?.content === "string" ? message.content : "")
      || content?.caption
      || content?.text,
    8000,
  );
  const messageType = text(message?.messageType, 80);
  const mimetype = text(content?.mimetype || content?.mimeType || message?.mimetype, 160);
  const mediaType = text(message?.mediaType || content?.mediaType || content?.type, 80).toLowerCase();
  const hasMedia = Boolean(
    message?.fileURL
      || mimetype
      || mediaType
      || /(image|audio|document|video|sticker|ptt)/i.test(messageType),
  );
  return {
    event_type: eventType,
    instance_name: text(payload?.instanceName, 160),
    owner_last4: owner.slice(-4),
    message_id: text(message?.messageid || message?.id, 240),
    message_type: messageType,
    media_type: mediaType,
    media_mimetype: mimetype,
    media_filename: text(content?.fileName || content?.filename || message?.fileName, 260),
    has_media: hasMedia,
    message_text: messageText,
    text_preview: text(messageText, 160),
    interactive_response_id: interactiveResponseId,
    chat_phone: sender || normalizePhone(message?.chatid),
    sender_last4: sender.slice(-4),
    authorized_profile_id: text(authorizedProfile?.id, 120),
    authorized_user_id: text(authorizedProfile?.user_id, 120),
    connection_id: text(payload?.__nextos_connection_id, 120),
    authorized_role: text(authorizedProfile?.papel, 80),
    connection_status: text(payload?.instance?.status, 80),
    disconnect_reason: text(payload?.instance?.lastDisconnectReason, 160),
    delivery_state: text(payload?.state || payload?.event?.Type, 80),
    message_ids: messageIds,
    received_at: new Date().toISOString(),
  };
}

async function platformCompany(entities: any) {
  const rows = await entities.Empresa.filter({ is_plataforma: true, status: "ativa" }, "-created_date", 5).catch(() => []);
  const company = Array.isArray(rows) ? rows.find((item: any) => item?.arquivado !== true) : null;
  if (!company?.id) throw new WhatsAppRelayError(503, "A empresa da plataforma não está disponível.", "PLATFORM_COMPANY_UNAVAILABLE");
  return company;
}

async function connectionByInstance(entities: any, instanceName: string) {
  if (!instanceName) return null;
  const rows = await entities.WhatsAppConnection.filter({ instance_name: instanceName, arquivado: false }, "-updated_date", 20).catch(() => []);
  return (Array.isArray(rows) ? rows : []).find((row: any) => row?.status !== "revoked") || null;
}

async function webhookConnectionContext(
  entities: any,
  body: Record<string, any>,
  envGet: (name: string) => string | undefined,
) {
  const suppliedToken = text(body?.token, 5000);
  const instanceName = text(body?.instanceName || body?.instance?.name, 200);
  const connection = await connectionByInstance(entities, instanceName);
  if (connection) {
    const expectedToken = await decryptConnectionToken(connection, envGet);
    if (!safeSecretEqual(suppliedToken, expectedToken)) {
      throw new WhatsAppRelayError(401, "Webhook não autorizado.", "WHATSAPP_WEBHOOK_UNAUTHORIZED");
    }
    return {
      connection,
      empresaId: text(connection.empresa_id, 120),
      baseUrl: text(connection.server_url, 1000).replace(/\/+$/, ""),
    };
  }

  // Compatibilidade durante a migração da primeira instância da Next.
  const legacyToken = legacyUazapiInstanceToken(envGet);
  if (legacyToken && safeSecretEqual(suppliedToken, legacyToken)) {
    const company = await platformCompany(entities);
    return {
      connection: null,
      empresaId: text(company.id, 120),
      baseUrl: uazapiBaseUrl(envGet),
    };
  }
  return null;
}

const WEBHOOK_CONFIG_VERSION = "inbound-users-v2";
const WEBHOOK_SYNC_INTERVAL_MS = 60 * 60 * 1000;

function webhookCallbackUrl(request: Request) {
  const url = new URL(request.url);
  url.search = "";
  url.hash = "";
  return url.toString();
}

async function ensureCurrentWebhookConfig(
  request: Request,
  body: Record<string, any>,
  context: any,
  entities: any,
  empresaId: string,
  envGet: (name: string) => string | undefined,
  fetchImpl: typeof fetch,
  now: Date,
) {
  const connectionId = text(context?.connection?.id, 120);
  if (!connectionId || !context?.baseUrl) return false;

  // A Uazapi pode perder/alterar a assinatura ativa sem que o Next OS saiba.
  // Não tratamos um sync antigo como prova permanente: revalidamos no máximo
  // uma vez por hora por conexão, usando os próprios receipts/connection events
  // como gatilho leve de auto-reparo.
  const syncWindow = Math.floor(now.getTime() / WEBHOOK_SYNC_INTERVAL_MS);
  const correlationId = `whatsapp-webhook-sync:${WEBHOOK_CONFIG_VERSION}:${connectionId}:${syncWindow}`;
  const existing = await entities.EventoSistema.filter(
    { empresa_id: empresaId, correlation_id: correlationId },
    "-created_date",
    1,
  ).catch(() => []);
  if (Array.isArray(existing) && existing.length) return false;

  const callbackUrl = webhookCallbackUrl(request);
  const instanceToken = text(body?.token, 5000);
  const adminToken = uazapiAdminToken(envGet);
  const config = {
    enabled: true,
    url: callbackUrl,
    events: ["messages", "messages_update", "connection"],
    excludeMessages: ["wasSentByApi", "fromMeYes", "isGroupYes"],
    addUrlEvents: false,
    addUrlTypesMessages: false,
  };

  let scope = "instance";
  if (adminToken) {
    await uazapiJson(fetchImpl, `${context.baseUrl}/globalwebhook`, {
      method: "POST",
      adminToken,
      body: JSON.stringify(config),
    });
    scope = "global";
    if (instanceToken) {
      await uazapiJson(fetchImpl, `${context.baseUrl}/webhook`, {
        method: "POST",
        token: instanceToken,
        body: JSON.stringify({ ...config, enabled: false }),
      }).catch(() => undefined);
    }
  } else if (instanceToken) {
    await uazapiJson(fetchImpl, `${context.baseUrl}/webhook`, {
      method: "POST",
      token: instanceToken,
      body: JSON.stringify(config),
    });
  } else {
    return false;
  }

  await entities.EventoSistema.create({
    empresa_id: empresaId,
    entidade: "WhatsAppWebhookSync",
    registro_id: connectionId,
    acao: "update",
    dados_anteriores: "{}",
    dados_posteriores: JSON.stringify({
      version: WEBHOOK_CONFIG_VERSION,
      scope,
      instance_name: text(context?.connection?.instance_name, 160),
      connected_number_last4: normalizePhone(context?.connection?.numero_conectado).slice(-4),
      excludes_from_me: true,
      excludes_api_messages: true,
      excludes_groups: true,
      sync_window: syncWindow,
    }),
    usuario_id: "uazapi",
    origem: "funcao_backend",
    comando: "whatsapp_webhook_sync",
    correlation_id: correlationId,
    causation_id: webhookCorrelation(body),
    status_processamento: "processado",
    processado_pelo_agente: false,
    erro_processamento: "",
    data_evento: now.toISOString(),
  }).catch(() => undefined);
  return true;
}

async function kickWhatsAppAgent(base44: any, eventId = "", drainPending = false) {
  const invoke = base44?.asServiceRole?.functions?.invoke;
  if (typeof invoke !== "function") return null;
  try {
    const invoked = await invoke("processWhatsAppAgent", eventId
      ? { mode: "event_whatsapp_agent", event_id: eventId }
      : { mode: drainPending ? "scheduled_whatsapp_agent" : "event_whatsapp_agent" });
    return invoked?.data && typeof invoked.data === "object" ? invoked.data : invoked;
  } catch (error) {
    console.warn("whatsapp_agent_kick_failed", error instanceof Error ? error.message : String(error));
    return null;
  }
}

async function handleUazapiWebhook(
  request: Request,
  body: Record<string, any>,
  deps: WhatsAppRelayDependencies,
) {
  const envGet = deps.envGet || Deno.env.get;
  const eventType = text(body?.EventType, 80).toLowerCase();
  if (!["messages", "messages_update", "connection"].includes(eventType)) {
    return Response.json({ ok: true, ignored: true });
  }

  const base44 = (deps.createClient || createClientFromRequest)(request);
  try {
    const entities = base44.asServiceRole.entities;
    const context = await webhookConnectionContext(entities, body, envGet);
    if (!context?.empresaId) return Response.json({ ok: true, ignored: true });

    const eventBaseUrl = text(body?.BaseUrl, 1000).replace(/\/+$/, "");
    if (eventBaseUrl && context.baseUrl && eventBaseUrl !== context.baseUrl) {
      throw new WhatsAppRelayError(401, "Webhook não autorizado.", "WHATSAPP_WEBHOOK_SERVER_MISMATCH");
    }

    const empresaId = context.empresaId;
    const company = await entities.Empresa.get(empresaId).catch(() => null);
    if (!company || company.arquivado === true || company.status !== "ativa" || !planHasCapability(company.plano, "whatsapp")) {
      return Response.json({ ok: true, ignored: true, reason: "plan_not_available" });
    }
    const now = deps.now?.() || new Date();
    const fetchImpl = deps.fetchImpl || fetch;

    if (["messages_update", "connection"].includes(eventType) && context.connection?.id) {
      await ensureCurrentWebhookConfig(
        request,
        body,
        context,
        entities,
        empresaId,
        envGet,
        fetchImpl,
        now,
      ).catch((error) => {
        console.warn("whatsapp_webhook_sync_failed", error instanceof Error ? error.message : String(error));
      });
    }

    if (eventType === "connection" && context.connection?.id) {
      const providerStatus = text(body?.instance?.status, 80).toLowerCase();
      const allowedStatus = ["pending", "connecting", "connected", "hibernated", "disconnected", "error", "revoked"].includes(providerStatus)
        ? providerStatus
        : context.connection.status;
      const owner = normalizePhone(body?.owner);
      await entities.WhatsAppConnection.update(context.connection.id, {
        status: allowedStatus,
        numero_conectado: owner || normalizePhone(context.connection.numero_conectado),
        connected_at: allowedStatus === "connected" ? (context.connection.connected_at || now.toISOString()) : context.connection.connected_at,
        last_checked_at: now.toISOString(),
        last_error: allowedStatus === "error" ? text(body?.instance?.lastDisconnectReason, 500) : "",
      }).catch(() => undefined);
    }

    let authorizedProfile: any = null;
    if (eventType === "messages") {
      const message = body?.message && typeof body.message === "object" ? body.message : {};
      if (message?.fromMe === true || message?.isGroup === true || context.connection?.agente_habilitado === false) {
        return Response.json({ ok: true, ignored: true });
      }
      const sender = inboundMessageSender(body);
      if (!sender) return Response.json({ ok: true, ignored: true });
      authorizedProfile = await authorizedWhatsAppUser(entities, empresaId, sender);
      if (!authorizedProfile) return Response.json({ ok: true, ignored: true });
    }

    const correlationId = webhookCorrelation(body) || (deps.uuid || (() => crypto.randomUUID()))();
    const duplicate = await entities.EventoSistema.filter({ empresa_id: empresaId, correlation_id: correlationId }, "-created_date", 5).catch(() => []);
    if (Array.isArray(duplicate) && duplicate.length) return Response.json({ ok: true, duplicate: true });

    if (context.connection?.id) body.__nextos_connection_id = context.connection.id;
    const snapshot = webhookSnapshot(body, authorizedProfile);
    const timestamp = now.toISOString();
    const sourceEvent = await entities.EventoSistema.create({
      empresa_id: empresaId,
      entidade: "WhatsAppWebhook",
      registro_id: snapshot.message_id || correlationId,
      acao: "create",
      dados_anteriores: "{}",
      dados_posteriores: JSON.stringify(snapshot),
      usuario_id: eventType === "messages" ? text(authorizedProfile?.user_id || authorizedProfile?.id, 180) : "uazapi",
      origem: "automacao",
      comando: `whatsapp_webhook_${eventType}`,
      correlation_id: correlationId,
      causation_id: "",
      status_processamento: eventType === "messages" ? "pendente" : "nao_aplicavel",
      processado_pelo_agente: false,
      erro_processamento: "",
      data_evento: timestamp,
    });

    // Caminho critico: nao depender de CRON/automation para responder.
    // A mensagem ja foi autenticada e autorizada acima; o service role apenas
    // acorda o worker, que volta a validar perfil/tenant antes de usar o MCP.
    if (eventType === "messages" && sourceEvent?.id) {
      await kickWhatsAppAgent(base44, text(sourceEvent.id, 120), false);
    } else if (eventType === "messages_update") {
      // Recibos de entrega/leitura funcionam como recuperacao para qualquer
      // mensagem autorizada que tenha ficado pendente por falha transitoria.
      await kickWhatsAppAgent(base44, "", true);
    }

    return Response.json({ ok: true, accepted: true });
  } finally {
    base44.cleanup?.();
  }
}

function isPlatformAdmin(access: any) {
  return access?.allowed === true
    && access?.rawProfile?.papel === "admin"
    && access?.company?.is_plataforma === true;
}

async function tenantUazapiConnection(
  entities: any,
  empresaId: string,
  access: any,
  envGet: (name: string) => string | undefined,
) {
  const connection = await activeWhatsAppConnection(entities, empresaId);
  if (connection?.id && connection.status !== "revoked") {
    const token = await decryptConnectionToken(connection, envGet);
    return {
      connection,
      baseUrl: text(connection.server_url, 1000).replace(/\/+$/, ""),
      token,
    };
  }
  if (access?.company?.is_plataforma === true) {
    const baseUrl = uazapiBaseUrl(envGet);
    const token = legacyUazapiInstanceToken(envGet);
    if (baseUrl && token) return { connection: null, baseUrl, token };
  }
  return null;
}

async function sendUazapiText(fetchImpl: typeof fetch, baseUrl: string, token: string, phone: string, message: string) {
  return uazapiJson(fetchImpl, `${baseUrl}/send/text`, {
    method: "POST",
    token,
    body: JSON.stringify({ number: phone, text: message }),
  });
}

function isConnectedNumberRecipient(tenantConnection: any, phone: string) {
  const connected = normalizePhone(tenantConnection?.connection?.numero_conectado);
  return Boolean(connected && phone && connected === normalizePhone(phone));
}

export async function handleRequest(request: Request, deps: WhatsAppRelayDependencies = {}) {
  const body = await request.json().catch(() => ({})) as Record<string, any>;
  try {
    if (text(body?.EventType, 80) && text(body?.token, 5000)) {
      return await handleUazapiWebhook(request, body, deps);
    }

    const base44 = (deps.createClient || createClientFromRequest)(request);
    try {
      const user = await base44.auth.me();
      if (!user) throw new WhatsAppRelayError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHENTICATED");
      const entities = base44.asServiceRole.entities;
      const access = await resolveAccessProfile(user, entities, { allowBootstrap: true, touchLastAccess: false, empresaId: String(body?.empresaId || "") });
      const empresaId = text(access?.rawProfile?.empresa_id, 120);
      if (!access.allowed || !access.rawProfile) throw new WhatsAppRelayError(403, "Acesso negado.", "FORBIDDEN");
      if (!planHasCapability(access.company?.plano, "whatsapp")) {
        throw new WhatsAppRelayError(403, "A integração com WhatsApp está disponível a partir do plano Business.", "WHATSAPP_PLAN_REQUIRED");
      }

      const envGet = deps.envGet || Deno.env.get;
      const fetchImpl = deps.fetchImpl || fetch;
      const operation = text(body?.operation, 80).toLowerCase();
      const tenantConnection = await tenantUazapiConnection(entities, empresaId, access, envGet);

      // Compatibilidade do painel antigo da primeira instância e manutenção automática.
      if (["status", "configure_webhook", "test", "test_message", "test_messages", "maintain_webhook"].includes(operation)) {
        if (!isPlatformAdmin(access)) throw new WhatsAppRelayError(403, "Acesso negado.", "FORBIDDEN");
        if (!tenantConnection) throw new WhatsAppRelayError(503, "A Uazapi ainda não foi configurada.", "WHATSAPP_UAZAPI_NOT_CONFIGURED");

        if (operation === "status") {
          const provider = await uazapiJson(fetchImpl, `${tenantConnection.baseUrl}/instance/status`, {
            method: "GET",
            token: tenantConnection.token,
          });
          const status = text(provider?.instance?.status || provider?.status, 80).toLowerCase();
          const owner = normalizePhone(provider?.owner || provider?.instance?.owner || provider?.phone || provider?.number);
          return Response.json({
            ok: true,
            provider: "uazapi",
            configured: true,
            status: status || "unknown",
            connected: status === "connected",
            number_last4: owner.slice(-4),
            instance_name: text(provider?.instance?.name || provider?.name || tenantConnection.connection?.instance_name, 160),
          });
        }

        if (operation === "configure_webhook" || operation === "maintain_webhook") {
          const callbackUrl = new URL(request.url);
          callbackUrl.search = "";
          callbackUrl.hash = "";
          const config = {
            enabled: true,
            url: callbackUrl.toString(),
            events: ["messages", "messages_update", "connection"],
            excludeMessages: ["wasSentByApi", "fromMeYes", "isGroupYes"],
            addUrlEvents: false,
            addUrlTypesMessages: false,
          };

          let scope = "instance";
          const adminToken = uazapiAdminToken(envGet);
          if (operation === "maintain_webhook" && adminToken) {
            await uazapiJson(fetchImpl, `${tenantConnection.baseUrl}/globalwebhook`, {
              method: "POST",
              adminToken,
              body: JSON.stringify(config),
            });
            scope = "global";
            await uazapiJson(fetchImpl, `${tenantConnection.baseUrl}/webhook`, {
              method: "POST",
              token: tenantConnection.token,
              body: JSON.stringify({ ...config, enabled: false }),
            }).catch(() => undefined);
          } else {
            await uazapiJson(fetchImpl, `${tenantConnection.baseUrl}/webhook`, {
              method: "POST",
              token: tenantConnection.token,
              body: JSON.stringify(config),
            });
          }

          if (operation === "maintain_webhook") {
            const timestamp = (deps.now || (() => new Date()))();
            const window = Math.floor(timestamp.getTime() / (15 * 60 * 1000));
            await entities.EventoSistema.create({
              empresa_id: empresaId,
              entidade: "WhatsAppWebhookSync",
              registro_id: text(tenantConnection.connection?.id, 120),
              acao: "update",
              dados_anteriores: "{}",
              dados_posteriores: JSON.stringify({
                version: WEBHOOK_CONFIG_VERSION,
                scope,
                source: "scheduled_maintenance",
                connected_number_last4: normalizePhone(tenantConnection.connection?.numero_conectado).slice(-4),
                excludes_from_me: true,
                excludes_api_messages: true,
                excludes_groups: true,
              }),
              usuario_id: text(user.id || user.email, 180),
              origem: "automacao",
              comando: "whatsapp_webhook_maintenance",
              correlation_id: `whatsapp-webhook-maintenance:${WEBHOOK_CONFIG_VERSION}:${empresaId}:${window}`,
              causation_id: "",
              status_processamento: "processado",
              processado_pelo_agente: false,
              erro_processamento: "",
              data_evento: timestamp.toISOString(),
            }).catch(() => undefined);
          }

          return Response.json({
            ok: true,
            provider: "uazapi",
            webhookConfigured: true,
            ...(operation === "maintain_webhook" ? { maintained: true, scope } : {}),
          });
        }

        const phone = normalizePhone(body?.phone);
        if (!phone) throw new WhatsAppRelayError(400, "Informe um número válido para o teste.", "WHATSAPP_TEST_PHONE_REQUIRED");
        if (isConnectedNumberRecipient(tenantConnection, phone)) {
          throw new WhatsAppRelayError(400, "Use outro número para testar o WhatsApp. O número conectado não pode enviar mensagem para si mesmo.", "WHATSAPP_SELF_RECIPIENT_BLOCKED");
        }
        if (operation === "test_message") {
          const message = text(body?.message, 8000);
          if (!message) throw new WhatsAppRelayError(400, "Informe a mensagem de teste.", "WHATSAPP_TEST_MESSAGE_REQUIRED");
          const sent = await uazapiJson(fetchImpl, `${tenantConnection.baseUrl}/send/text`, {
            method: "POST",
            token: tenantConnection.token,
            body: JSON.stringify({ number: phone, text: message, linkPreview: false }),
          });
          return Response.json({ ok: true, provider: "uazapi", sent: true, providerMessageId: providerMessageId(sent) });
        }
        if (operation === "test_messages") {
          const messages = Array.isArray(body?.messages)
            ? body.messages.map((item: unknown) => text(item, 8000)).filter(Boolean).slice(0, 80)
            : [];
          if (!messages.length) throw new WhatsAppRelayError(400, "Informe as mensagens de teste.", "WHATSAPP_TEST_MESSAGES_REQUIRED");
          const providerMessageIds: string[] = [];
          for (const message of messages) {
            const sent = await uazapiJson(fetchImpl, `${tenantConnection.baseUrl}/send/text`, {
              method: "POST",
              token: tenantConnection.token,
              body: JSON.stringify({ number: phone, text: message, linkPreview: false }),
            });
            providerMessageIds.push(providerMessageId(sent));
            await new Promise((resolve) => setTimeout(resolve, 350));
          }
          return Response.json({
            ok: true,
            provider: "uazapi",
            sent: providerMessageIds.length,
            providerMessageIds,
          });
        }
        const sent = await sendUazapiText(fetchImpl, tenantConnection.baseUrl, tenantConnection.token, phone, "Teste Next OS: integração com WhatsApp conectada com sucesso.");
        return Response.json({ ok: true, provider: "uazapi", sent: true, providerMessageId: providerMessageId(sent) });
      }

      const cycleId = text(body?.cycleId, 120);
      const token = text(body?.token, 240);
      if (!cycleId || !token) throw new WhatsAppRelayError(400, "Ciclo ou link do portal não informado.", "WHATSAPP_PAYLOAD_INVALID");
      if (!canReadResource(access.rawProfile, "CicloMensal")) throw new WhatsAppRelayError(403, "Acesso negado.", "FORBIDDEN");

      const cycle = await entities.CicloMensal.get(cycleId).catch(() => null);
      if (!cycle || cycle.arquivado === true || text(cycle.empresa_id, 120) !== empresaId) {
        throw new WhatsAppRelayError(404, "Ciclo não encontrado.", "CYCLE_NOT_FOUND");
      }
      const client = await entities.Cliente.get(text(cycle.cliente_id, 120)).catch(() => null);
      if (!client || client.arquivado === true || text(client.empresa_id, 120) !== empresaId) {
        throw new WhatsAppRelayError(404, "Cliente não encontrado.", "CLIENT_NOT_FOUND");
      }
      const shares = await entities.CycleShare.filter({ token, enabled: true, empresa_id: empresaId }, "created_at", 20).catch(() => []);
      const share = Array.isArray(shares) ? shares[0] : null;
      if (!share) throw new WhatsAppRelayError(404, "Link do portal inválido.", "PORTAL_LINK_NOT_FOUND");
      const anchorCycle = await entities.CicloMensal.get(text(share.cycle_id, 120)).catch(() => null);
      const shareClientId = text(share.client_id || anchorCycle?.cliente_id, 120);
      if (shareClientId !== text(client.id, 120)) throw new WhatsAppRelayError(404, "Este link não pertence a este cliente.", "PORTAL_LINK_CLIENT_MISMATCH");

      const phone = normalizePhone(client.telefone_whatsapp);
      if (!phone) throw new WhatsAppRelayError(400, "Este cliente não possui WhatsApp cadastrado.", "CLIENT_WHATSAPP_REQUIRED");
      if (tenantConnection && isConnectedNumberRecipient(tenantConnection, phone)) {
        throw new WhatsAppRelayError(400, "O WhatsApp do cliente não pode ser o mesmo número conectado à instância.", "WHATSAPP_SELF_RECIPIENT_BLOCKED");
      }
      const suppliedPortalUrl = text(body?.portalUrl, 1500);
      let portalUrl = "";
      try {
        const parsed = new URL(suppliedPortalUrl);
        const expectedPath = `/acompanhar/${token}`;
        if (!["https:", "http:"].includes(parsed.protocol) || parsed.pathname !== expectedPath) throw new Error("invalid portal url");
        portalUrl = parsed.toString();
      } catch {
        throw new WhatsAppRelayError(400, "URL do Portal do Cliente inválida.", "PORTAL_URL_INVALID");
      }
      const initialPin = /^\d{4}$/.test(text(body?.initialPin, 10)) ? text(body?.initialPin, 10) : "";
      const payload = {
        event: "client_portal_share",
        empresa_id: empresaId,
        cycle_id: cycleId,
        client_id: text(client.id, 120),
        client_name: text(client.nome, 180),
        phone,
        portal_url: portalUrl,
        message: portalMessage(client, portalUrl, initialPin),
        competence: text(cycle.mes_referencia, 7),
      };

      let channel = "n8n_whatsapp";
      let messageId = "";
      if (tenantConnection && tenantConnection.connection?.notificacoes_habilitadas !== false) {
        const sent = await sendUazapiText(fetchImpl, tenantConnection.baseUrl, tenantConnection.token, phone, payload.message);
        channel = "uazapi";
        messageId = providerMessageId(sent);
      } else {
        const webhookUrl = text(envGet("NEXTOS_N8N_WHATSAPP_WEBHOOK_URL"), 1000);
        const webhookSecret = text(envGet("NEXTOS_N8N_WEBHOOK_SECRET"), 1000);
        if (!webhookUrl) throw new WhatsAppRelayError(503, "A automação de WhatsApp desta empresa ainda não foi configurada.", "WHATSAPP_AUTOMATION_NOT_CONFIGURED");
        const response = await fetchImpl(webhookUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(webhookSecret ? { "x-nextos-webhook-secret": webhookSecret } : {}),
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(12_000),
        });
        if (!response.ok) throw new WhatsAppRelayError(502, "O provedor de WhatsApp não confirmou o envio.", "WHATSAPP_RELAY_FAILED");
      }

      const timestamp = (deps.now || (() => new Date()))().toISOString();
      await entities.EventoSistema.create({
        empresa_id: empresaId,
        entidade: "WhatsAppNotification",
        registro_id: cycleId,
        acao: "create",
        dados_anteriores: "{}",
        dados_posteriores: JSON.stringify({ event: payload.event, client_id: payload.client_id, phone_last4: phone.slice(-4), channel, provider_message_id: messageId }),
        usuario_id: text(user.id || user.email, 180),
        origem: "automacao",
        comando: "whatsapp_client_portal_sent",
        correlation_id: (deps.uuid || (() => crypto.randomUUID()))(),
        causation_id: "",
        status_processamento: "nao_aplicavel",
        processado_pelo_agente: false,
        erro_processamento: "",
        data_evento: timestamp,
      }).catch(() => undefined);

      return Response.json({ ok: true, channel, cycleId, ...(messageId ? { providerMessageId: messageId } : {}) });
    } finally {
      base44.cleanup?.();
    }
  } catch (caught) {
    const error = caught instanceof WhatsAppRelayError
      ? caught
      : caught instanceof WhatsAppUazapiError
        ? new WhatsAppRelayError(caught.status, caught.message, caught.code)
        : new WhatsAppRelayError(500, "Não foi possível processar a integração com o WhatsApp.", "WHATSAPP_OPERATION_FAILED");
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
}
