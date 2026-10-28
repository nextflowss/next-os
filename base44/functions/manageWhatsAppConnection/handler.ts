import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";
import {
  WhatsAppUazapiError,
  activeWhatsAppConnection,
  buildInstanceName,
  connectPayloadView,
  connectionPublicView,
  decryptConnectionToken,
  encryptWhatsAppToken,
  legacyUazapiInstanceToken,
  normalizeWhatsAppPhone,
  uazapiAdminToken,
  uazapiBaseUrl,
  uazapiJson,
  waText,
  whatsappEncryptionSecret,
} from "../../shared/whatsapp-uazapi.ts";

type Dependencies = {
  createClient?: typeof createClientFromRequest;
  fetchImpl?: typeof fetch;
  envGet?: (name: string) => string | undefined;
  now?: () => Date;
};

function requireAdmin(profile: any) {
  if (normalizeRole(profile?.papel) !== "admin") {
    throw new WhatsAppUazapiError(403, "Somente o administrador da empresa pode configurar o WhatsApp.", "WHATSAPP_ADMIN_REQUIRED");
  }
}

function webhookUrlFromRequest(request: Request) {
  const url = new URL(request.url);
  const parts = url.pathname.split("/");
  parts[parts.length - 1] = "sendNextOSWhatsApp";
  url.pathname = parts.join("/");
  url.search = "";
  url.hash = "";
  return url.toString();
}

function instanceTokenFromCreate(payload: Record<string, any>) {
  return waText(payload?.token || payload?.instance?.token || payload?.data?.token, 5000);
}

function instanceIdFromCreate(payload: Record<string, any>) {
  return waText(payload?.id || payload?.instance?.id || payload?.instanceId || payload?.data?.id, 240);
}

function instanceNameFromPayload(payload: Record<string, any>, fallback = "") {
  return waText(payload?.name || payload?.instance?.name || payload?.instanceName || payload?.data?.name || fallback, 200);
}

function statusFromPayload(payload: Record<string, any>) {
  if (typeof payload?.instance?.status === "string") return waText(payload.instance.status, 80).toLowerCase();
  if (typeof payload?.status === "string") return waText(payload.status, 80).toLowerCase();
  if (typeof payload?.connection?.status === "string") return waText(payload.connection.status, 80).toLowerCase();
  if (typeof payload?.response === "string") return waText(payload.response, 80).toLowerCase();
  return "disconnected";
}

function providerShape(payload: Record<string, any>) {
  const instance = payload?.instance && typeof payload.instance === "object" ? payload.instance : {};
  const data = payload?.data && typeof payload.data === "object" ? payload.data : {};
  const pairing = connectPayloadView(payload);
  return {
    topLevelKeys: Object.keys(payload || {}).filter((key) => !/token|secret|admin/i.test(key)).slice(0, 30),
    instanceKeys: Object.keys(instance).filter((key) => !/token|secret|admin/i.test(key)).slice(0, 30),
    dataKeys: Object.keys(data).filter((key) => !/token|secret|admin/i.test(key)).slice(0, 30),
    status: statusFromPayload(payload),
    hasQr: Boolean(pairing.qrCode),
    qrLength: pairing.qrCode.length,
    hasPaircode: Boolean(pairing.pairingCode),
    paircodeLength: pairing.pairingCode.length,
    requestIdPresent: Boolean(pairing.requestId),
  };
}

function ownerFromPayload(payload: Record<string, any>) {
  return normalizeWhatsAppPhone(payload?.owner || payload?.instance?.owner || payload?.phone || payload?.number);
}

function normalizeStoredStatus(value: string) {
  return ["pending", "connecting", "connected", "hibernated", "disconnected", "error", "revoked"].includes(value)
    ? value
    : "disconnected";
}

async function configureInstanceWebhook(
  fetchImpl: typeof fetch,
  baseUrl: string,
  token: string,
  webhookUrl: string,
  enabled = true,
) {
  if (!baseUrl || !token) return false;
  await uazapiJson(fetchImpl, `${baseUrl}/webhook`, {
    method: "POST",
    token,
    body: JSON.stringify({
      enabled,
      url: webhookUrl,
      events: ["messages", "messages_update", "connection"],
      excludeMessages: ["wasSentByApi", "isGroupYes"],
      addUrlEvents: false,
      addUrlTypesMessages: false,
    }),
  });
  return true;
}

async function configureGlobalWebhook(
  fetchImpl: typeof fetch,
  baseUrl: string,
  adminToken: string,
  webhookUrl: string,
) {
  if (!baseUrl || !adminToken) return false;
  await uazapiJson(fetchImpl, `${baseUrl}/globalwebhook`, {
    method: "POST",
    adminToken,
    body: JSON.stringify({
      enabled: true,
      url: webhookUrl,
      events: ["messages", "messages_update", "connection"],
      excludeMessages: ["wasSentByApi", "isGroupYes"],
      addUrlEvents: false,
      addUrlTypesMessages: false,
    }),
  });
  return true;
}

async function migrateLegacyPlatformConnection(params: {
  entities: any;
  empresaId: string;
  company: any;
  userId: string;
  baseUrl: string;
  encryptionSecret: string;
  legacyToken: string;
  fetchImpl: typeof fetch;
  now: Date;
}) {
  const { entities, empresaId, company, userId, baseUrl, encryptionSecret, legacyToken, fetchImpl, now } = params;
  if (!company?.is_plataforma || !legacyToken || !baseUrl || !encryptionSecret) return null;
  const existing = await activeWhatsAppConnection(entities, empresaId);
  if (existing) return existing;

  const statusPayload = await uazapiJson(fetchImpl, `${baseUrl}/instance/status`, {
    method: "GET",
    token: legacyToken,
  }).catch(() => ({}));
  const encrypted = await encryptWhatsAppToken(legacyToken, encryptionSecret);
  const status = normalizeStoredStatus(statusFromPayload(statusPayload));
  const phone = ownerFromPayload(statusPayload);
  return entities.WhatsAppConnection.create({
    empresa_id: empresaId,
    provider: "uazapi",
    server_url: baseUrl,
    instance_name: instanceNameFromPayload(statusPayload, "nextos-next"),
    instance_id: "",
    token_ciphertext: encrypted.ciphertext,
    token_iv: encrypted.iv,
    token_key_version: "whatsapp_v1",
    numero_conectado: phone,
    status,
    agente_habilitado: true,
    notificacoes_habilitadas: true,
    primary: true,
    provisioned_by_nextos: false,
    connected_by_user_id: userId,
    connected_at: status === "connected" ? now.toISOString() : "",
    last_checked_at: now.toISOString(),
    last_error: "",
    arquivado: false,
  });
}

function isWhatsAppConnectionAutomation(body: Record<string, any>) {
  const event = body?.event && typeof body.event === "object" ? body.event : {};
  return event?.entity_name === "WhatsAppConnection"
    && ["create", "update"].includes(waText(event?.type, 30));
}

async function syncWebhookForConnection(
  request: Request,
  connection: any,
  envGet: (name: string) => string | undefined,
  fetchImpl: typeof fetch,
) {
  if (!connection || connection?.arquivado === true || connection?.status === "revoked") {
    return { ok: true, ignored: true, reason: "connection_inactive" };
  }
  if (waText(connection?.status, 80).toLowerCase() !== "connected") {
    return { ok: true, ignored: true, reason: "connection_not_connected" };
  }

  const baseUrl = waText(connection?.server_url, 1000).replace(/\/+$/, "") || uazapiBaseUrl(envGet);
  if (!baseUrl) {
    throw new WhatsAppUazapiError(503, "A URL do servidor Uazapi não está configurada.", "UAZAPI_BASE_URL_REQUIRED");
  }
  const token = await decryptConnectionToken(connection, envGet);
  const targetWebhookUrl = webhookUrlFromRequest(request);
  const adminToken = uazapiAdminToken(envGet);

  if (adminToken) {
    await configureGlobalWebhook(fetchImpl, baseUrl, adminToken, targetWebhookUrl);
    await configureInstanceWebhook(fetchImpl, baseUrl, token, targetWebhookUrl, false).catch(() => undefined);
    console.info("whatsapp_webhook_sync", JSON.stringify({
      scope: "global",
      connectionId: waText(connection?.id, 120),
      instanceName: waText(connection?.instance_name, 200),
    }));
    return { ok: true, synced: true, scope: "global" };
  }

  await configureInstanceWebhook(fetchImpl, baseUrl, token, targetWebhookUrl, true);
  console.info("whatsapp_webhook_sync", JSON.stringify({
    scope: "instance",
    connectionId: waText(connection?.id, 120),
    instanceName: waText(connection?.instance_name, 200),
  }));
  return { ok: true, synced: true, scope: "instance" };
}

async function refreshConnection(
  entities: any,
  connection: any,
  envGet: (name: string) => string | undefined,
  fetchImpl: typeof fetch,
  now: Date,
) {
  const token = await decryptConnectionToken(connection, envGet);
  const baseUrl = waText(connection?.server_url, 1000).replace(/\/+$/, "");
  const payload = await uazapiJson(fetchImpl, `${baseUrl}/instance/status`, {
    method: "GET",
    token,
  });
  const status = normalizeStoredStatus(statusFromPayload(payload));
  const phone = ownerFromPayload(payload) || normalizeWhatsAppPhone(connection?.numero_conectado);
  const patch: Record<string, unknown> = {
    status,
    numero_conectado: phone,
    last_checked_at: now.toISOString(),
    last_error: "",
  };
  if (status === "connected" && !connection?.connected_at) patch.connected_at = now.toISOString();
  const updated = await entities.WhatsAppConnection.update(connection.id, patch);
  return { connection: updated, provider: payload };
}

export async function handleRequest(request: Request, deps: Dependencies = {}) {
  const base44 = (deps.createClient || createClientFromRequest)(request);
  try {
    const body = await request.json().catch(() => ({})) as Record<string, any>;
    const entities = base44.asServiceRole.entities;
    const envGet = deps.envGet || Deno.env.get;
    const fetchImpl = deps.fetchImpl || fetch;

    if (isWhatsAppConnectionAutomation(body)) {
      const event = body.event || {};
      let connection = body?.data && typeof body.data === "object" ? body.data : null;
      if ((!connection || body?.payload_too_large === true) && event?.entity_id) {
        connection = await entities.WhatsAppConnection.get(waText(event.entity_id, 120)).catch(() => null);
      }
      const result = await syncWebhookForConnection(request, connection, envGet, fetchImpl);
      if (result?.synced === true && entities.EventoSistema?.create) {
        const syncedAt = new Date().toISOString();
        await entities.EventoSistema.create({
          empresa_id: waText(connection?.empresa_id, 120),
          entidade: "WhatsAppWebhookSync",
          registro_id: waText(connection?.id, 120),
          acao: "update",
          dados_anteriores: "{}",
          dados_posteriores: JSON.stringify({
            scope: result.scope,
            instance_name: waText(connection?.instance_name, 200),
            connected_number_last4: normalizeWhatsAppPhone(connection?.numero_conectado).slice(-4),
            excludes_api_messages: true,
            excludes_groups: true,
            allows_self_chat: true,
          }),
          usuario_id: "",
          origem: "funcao_backend",
          comando: "whatsapp_webhook_auto_sync",
          correlation_id: `whatsapp-webhook-sync:${waText(connection?.id, 120)}:${syncedAt}`.slice(0, 500),
          causation_id: waText(event?.entity_id, 120),
          status_processamento: "processado",
          processado_pelo_agente: false,
          erro_processamento: "",
          data_evento: syncedAt,
        }).catch(() => undefined);
      }
      return Response.json(result);
    }

    const user = await base44.auth.me();
    if (!user) throw new WhatsAppUazapiError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHENTICATED");
    const operation = waText(body?.operation, 80);
    const access = await resolveAccessProfile(user, entities, { allowBootstrap: true, touchLastAccess: false });
    if (!access.allowed || !access.rawProfile) throw new WhatsAppUazapiError(403, "Acesso negado.", "FORBIDDEN");
    const profile = access.rawProfile;
    const empresaId = waText(profile.empresa_id, 120);
    if (!empresaId) throw new WhatsAppUazapiError(403, "Empresa não vinculada ao acesso.", "TENANT_REQUIRED");

    const now = deps.now?.() || new Date();
    const baseUrl = uazapiBaseUrl(envGet);
    const adminToken = uazapiAdminToken(envGet);
    const encryptionSecret = whatsappEncryptionSecret(envGet);
    const legacyToken = legacyUazapiInstanceToken(envGet);

    let connection = await activeWhatsAppConnection(entities, empresaId);
    if (!connection) {
      connection = await migrateLegacyPlatformConnection({
        entities,
        empresaId,
        company: access.company,
        userId: waText(user.id || user.email, 180),
        baseUrl,
        encryptionSecret,
        legacyToken,
        fetchImpl,
        now,
      });
    }

    if (operation === "status") {
      let pairing = null;
      if (connection?.id && connection.status !== "revoked") {
        try {
          const refreshed = await refreshConnection(entities, connection, envGet, fetchImpl, now);
          connection = refreshed.connection;
          pairing = connectPayloadView(refreshed.provider);
          if (access.company?.is_plataforma === true && !adminToken) {
            const token = await decryptConnectionToken(connection, envGet);
            await configureInstanceWebhook(fetchImpl, baseUrl, token, webhookUrlFromRequest(request), true).catch(() => undefined);
          }
        } catch (error) {
          if (error instanceof WhatsAppUazapiError) {
            connection = await entities.WhatsAppConnection.update(connection.id, {
              last_checked_at: now.toISOString(),
              last_error: error.message,
            }).catch(() => connection);
          }
        }
      }
      return Response.json({
        provider: "uazapi",
        serverConfigured: Boolean(baseUrl),
        provisioningConfigured: Boolean(baseUrl && adminToken && encryptionSecret),
        adminTokenConfigured: Boolean(adminToken),
        tokenEncryptionConfigured: Boolean(encryptionSecret),
        connection: connectionPublicView(connection),
        pairing,
        canManage: normalizeRole(profile?.papel) === "admin",
        canConfigureServer: normalizeRole(profile?.papel) === "admin" && access.company?.is_plataforma === true,
      });
    }

    requireAdmin(profile);
    if (!baseUrl) throw new WhatsAppUazapiError(503, "A URL do servidor Uazapi não está configurada.", "UAZAPI_BASE_URL_REQUIRED");
    if (!encryptionSecret) throw new WhatsAppUazapiError(503, "A criptografia do WhatsApp não está configurada.", "WHATSAPP_ENCRYPTION_NOT_CONFIGURED");

    if (operation === "configure_global_webhook") {
      if (access.company?.is_plataforma !== true) {
        throw new WhatsAppUazapiError(403, "Somente a empresa da plataforma pode configurar o webhook global.", "WHATSAPP_PLATFORM_ADMIN_REQUIRED");
      }
      if (!adminToken) throw new WhatsAppUazapiError(503, "Configure NEXTOS_UAZAPI_ADMIN_TOKEN no backend.", "UAZAPI_ADMIN_TOKEN_REQUIRED");
      const targetWebhookUrl = webhookUrlFromRequest(request);
      await configureGlobalWebhook(fetchImpl, baseUrl, adminToken, targetWebhookUrl);
      if (connection?.id) {
        const token = await decryptConnectionToken(connection, envGet);
        await configureInstanceWebhook(fetchImpl, baseUrl, token, targetWebhookUrl, false).catch(() => undefined);
      }
      return Response.json({ ok: true, globalWebhookConfigured: true });
    }

    if (operation === "provision") {
      if (connection && connection.status !== "revoked") {
        return Response.json({ ok: true, alreadyProvisioned: true, connection: connectionPublicView(connection) });
      }
      if (!adminToken) throw new WhatsAppUazapiError(503, "A conexão automática ainda não foi habilitada pela Next.", "UAZAPI_ADMIN_TOKEN_REQUIRED");

      const instanceName = buildInstanceName(empresaId);
      const createdPayload = await uazapiJson(fetchImpl, `${baseUrl}/instance/create`, {
        method: "POST",
        adminToken,
        body: JSON.stringify({ name: instanceName }),
      });
      const instanceToken = instanceTokenFromCreate(createdPayload);
      if (!instanceToken) {
        throw new WhatsAppUazapiError(502, "A Uazapi criou a instância sem retornar a credencial esperada.", "UAZAPI_INSTANCE_TOKEN_MISSING");
      }
      const encrypted = await encryptWhatsAppToken(instanceToken, encryptionSecret);
      connection = await entities.WhatsAppConnection.create({
        empresa_id: empresaId,
        provider: "uazapi",
        server_url: baseUrl,
        instance_name: instanceNameFromPayload(createdPayload, instanceName),
        instance_id: instanceIdFromCreate(createdPayload),
        token_ciphertext: encrypted.ciphertext,
        token_iv: encrypted.iv,
        token_key_version: "whatsapp_v1",
        numero_conectado: "",
        status: "pending",
        agente_habilitado: true,
        notificacoes_habilitadas: true,
        primary: true,
        provisioned_by_nextos: true,
        connected_by_user_id: waText(user.id || user.email, 180),
        connected_at: "",
        last_checked_at: now.toISOString(),
        last_error: "",
        arquivado: false,
      });

      // O webhook global é idempotente e usa uma URL fixa da plataforma.
      await configureGlobalWebhook(fetchImpl, baseUrl, adminToken, webhookUrlFromRequest(request)).catch(() => undefined);
      return Response.json({ ok: true, connection: connectionPublicView(connection) });
    }

    if (operation === "start_connect") {
      if (!connection || connection.status === "revoked") {
        throw new WhatsAppUazapiError(409, "Crie a conexão do WhatsApp desta empresa primeiro.", "WHATSAPP_CONNECTION_REQUIRED");
      }
      const token = await decryptConnectionToken(connection, envGet);
      const mode = waText(body?.mode, 40) === "pairing" ? "pairing" : "qr";
      const phone = mode === "pairing" ? normalizeWhatsAppPhone(body?.phone) : "";
      if (mode === "pairing" && !phone) {
        throw new WhatsAppUazapiError(400, "Informe o número do WhatsApp para gerar o código de pareamento.", "WHATSAPP_PAIRING_PHONE_REQUIRED");
      }
      const provider = await uazapiJson(fetchImpl, `${baseUrl}/instance/connect`, {
        method: "POST",
        token,
        body: JSON.stringify(phone ? { phone } : {}),
      });
      console.info("whatsapp_uazapi_connect_shape", JSON.stringify({
        mode,
        ...providerShape(provider),
      }));
      const connectionPatch = {
        status: "connecting",
        last_checked_at: now.toISOString(),
        last_error: "",
      };
      connection = await entities.WhatsAppConnection.update(connection.id, connectionPatch);
      return Response.json({
        ok: true,
        connection: connectionPublicView(connection),
        pairing: connectPayloadView(provider),
      });
    }

    if (operation === "refresh_status") {
      if (!connection || connection.status === "revoked") {
        throw new WhatsAppUazapiError(404, "Conexão WhatsApp não encontrada para esta empresa.", "WHATSAPP_CONNECTION_NOT_FOUND");
      }
      try {
        const refreshed = await refreshConnection(entities, connection, envGet, fetchImpl, now);
        console.info("whatsapp_uazapi_status_shape", JSON.stringify(providerShape(refreshed.provider)));
        return Response.json({
          ok: true,
          connection: connectionPublicView(refreshed.connection),
          pairing: connectPayloadView(refreshed.provider),
        });
      } catch (error) {
        const message = error instanceof Error ? waText(error.message, 500) : "Falha ao consultar o status da Uazapi.";
        console.warn("whatsapp_uazapi_status_error", JSON.stringify({
          code: error instanceof WhatsAppUazapiError ? error.code : "UNEXPECTED",
          message,
        }));
        await entities.WhatsAppConnection.update(connection.id, {
          last_checked_at: now.toISOString(),
          last_error: message,
        }).catch(() => undefined);
        throw error;
      }
    }

    if (operation === "disconnect") {
      if (!connection || connection.status === "revoked") {
        throw new WhatsAppUazapiError(404, "Conexão WhatsApp não encontrada para esta empresa.", "WHATSAPP_CONNECTION_NOT_FOUND");
      }
      const token = await decryptConnectionToken(connection, envGet);
      await uazapiJson(fetchImpl, baseUrl + "/instance/disconnect", {
        method: "POST",
        token,
        body: JSON.stringify({}),
      });
      const updated = await entities.WhatsAppConnection.update(connection.id, {
        status: "disconnected",
        last_checked_at: now.toISOString(),
        last_error: "",
      });
      return Response.json({
        ok: true,
        disconnected: true,
        connection: connectionPublicView(updated),
      });
    }

    if (operation === "update_settings") {
      if (!connection || connection.status === "revoked") {
        throw new WhatsAppUazapiError(404, "Conexão WhatsApp não encontrada para esta empresa.", "WHATSAPP_CONNECTION_NOT_FOUND");
      }
      const patch: Record<string, unknown> = {};
      if (typeof body?.agentEnabled === "boolean") patch.agente_habilitado = body.agentEnabled;
      if (typeof body?.notificationsEnabled === "boolean") patch.notificacoes_habilitadas = body.notificationsEnabled;
      const updated = await entities.WhatsAppConnection.update(connection.id, patch);
      return Response.json({ ok: true, connection: connectionPublicView(updated) });
    }

    return Response.json({ error: "Operação inválida.", code: "WHATSAPP_OPERATION_INVALID" }, { status: 400 });
  } catch (caught) {
    if (!(caught instanceof WhatsAppUazapiError)) {
      console.error("whatsapp_connection_unexpected_error", caught instanceof Error ? caught.message : String(caught));
    }
    const error = caught instanceof WhatsAppUazapiError
      ? caught
      : new WhatsAppUazapiError(500, "Não foi possível processar a integração do WhatsApp.", "WHATSAPP_CONNECTION_FAILED");
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  } finally {
    base44.cleanup?.();
  }
}
