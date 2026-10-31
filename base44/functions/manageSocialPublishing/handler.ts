import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canPerform, normalizeRole, planHasCapability, resolveAccessProfile } from "../../shared/nextos-access.ts";
import {
  SocialPublishingError,
  createOauthState,
  decryptSecretWithFallback,
  discoverMetaAssets,
  encryptSecret,
  exchangeMetaCode,
  fortalezaParts,
  metaAppId,
  metaAppSecret,
  legacySocialSecret,
  safeText,
  safeUrl,
  socialSecret,
  validateMetaRedirectUri,
  verifyOauthState,
} from "../../shared/social-publishing.ts";

const META_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "instagram_basic",
  "instagram_content_publish",
  "business_management",
];

function jsonError(error: SocialPublishingError) {
  return Response.json({ error: error.message, code: error.code, details: error.details }, { status: error.status });
}

function requireAdmin(profile: any) {
  if (normalizeRole(profile?.papel) !== "admin") {
    throw new SocialPublishingError(403, "Somente o administrador da empresa pode configurar a conexão Meta.", "SOCIAL_ADMIN_REQUIRED");
  }
}

function requireTenantRecord(record: any, empresaId: string, label = "Registro") {
  if (!record || record.arquivado === true || safeText(record.empresa_id, 120) !== empresaId) {
    throw new SocialPublishingError(404, `${label} não encontrado.`, "SOCIAL_RECORD_NOT_FOUND");
  }
  return record;
}

function publicChannel(channel: any) {
  return {
    id: safeText(channel?.id, 120),
    status: safeText(channel?.status, 40),
    clientId: safeText(channel?.client_id, 120),
    facebookPageId: safeText(channel?.facebook_page_id, 200),
    facebookPageName: safeText(channel?.facebook_page_name, 300),
    instagramUserId: safeText(channel?.instagram_user_id, 200),
    instagramUsername: safeText(channel?.instagram_username, 300),
    permissions: Array.isArray(channel?.permissions) ? channel.permissions.map((value: unknown) => safeText(value, 100)).filter(Boolean) : [],
    isDefault: channel?.is_default === true,
    hidden: channel?.oculto === true,
    lastSyncedAt: safeText(channel?.last_synced_at, 80),
    lastError: safeText(channel?.last_error, 500),
  };
}

function publicPublication(item: any) {
  return {
    id: safeText(item?.id, 120),
    clientId: safeText(item?.client_id, 120),
    pieceId: safeText(item?.peca_conteudo_id, 120),
    socialChannelId: safeText(item?.social_channel_id, 120),
    networks: Array.isArray(item?.networks) ? item.networks : [],
    status: safeText(item?.status, 40),
    scheduledAt: safeText(item?.scheduled_at, 80),
    caption: safeText(item?.caption, 5000),
    mediaUrl: safeUrl(item?.media_url),
    mediaType: safeText(item?.media_type, 20),
    facebookPostId: safeText(item?.facebook_post_id, 300),
    instagramMediaId: safeText(item?.instagram_media_id, 300),
    publishedAt: safeText(item?.published_at, 80),
    lastError: safeText(item?.last_error, 500),
    createdAt: safeText(item?.created_at, 80),
  };
}

async function activeConnection(entities: any, empresaId: string) {
  const rows = await entities.SocialConnection.filter({ empresa_id: empresaId, provider: "meta", arquivado: false }, "-updated_date", 20).catch(() => []);
  return (Array.isArray(rows) ? rows : []).find((row: any) => row.status === "active") || (Array.isArray(rows) ? rows[0] : null) || null;
}

async function publicationTaskForPiece(entities: any, empresaId: string, pieceId: string) {
  const rows = await entities.Tarefa.filter({ empresa_id: empresaId, peca_conteudo_id: pieceId, tipo: "publicacao" }, "ordem", 50).catch(() => []);
  return (Array.isArray(rows) ? rows : []).find((row: any) => row.arquivado !== true && row.status !== "cancelada") || null;
}

async function syncChannels(entities: any, connection: any, assets: any[], empresaId: string, secret: string, now: Date) {
  const existingRows = await entities.SocialChannel.filter({ empresa_id: empresaId, provider: "meta", arquivado: false }, "-updated_date", 500).catch(() => []);
  const existing = Array.isArray(existingRows) ? existingRows : [];
  const found = new Set<string>();
  const synced: any[] = [];

  for (const asset of assets) {
    const pageId = safeText(asset.facebookPageId, 200);
    if (!pageId) continue;
    found.add(pageId);
    const encrypted = await encryptSecret(safeText(asset.pageToken, 5000), secret);
    const match = existing.find((row: any) => safeText(row.facebook_page_id, 200) === pageId);
    const patch = {
      empresa_id: empresaId,
      connection_id: safeText(connection.id, 120),
      provider: "meta",
      status: "active",
      facebook_page_id: pageId,
      facebook_page_name: safeText(asset.facebookPageName, 300),
      instagram_user_id: safeText(asset.instagramUserId, 200),
      instagram_username: safeText(asset.instagramUsername, 300),
      permissions: Array.isArray(asset.permissions) ? asset.permissions : [],
      credential_ciphertext: encrypted.ciphertext,
      credential_iv: encrypted.iv,
      credential_key_version: "social_v1",
      last_synced_at: now.toISOString(),
      last_error: "",
      arquivado: false,
    };
    const saved = match
      ? await entities.SocialChannel.update(match.id, patch)
      : await entities.SocialChannel.create({ ...patch, client_id: "", is_default: false, oculto: false });
    synced.push(saved);
  }

  for (const row of existing) {
    const pageId = safeText(row.facebook_page_id, 200);
    if (!pageId || found.has(pageId) || safeText(row.connection_id, 120) !== safeText(connection.id, 120)) continue;
    await entities.SocialChannel.update(row.id, {
      status: "inactive",
      last_synced_at: now.toISOString(),
      last_error: "Página não encontrada na última sincronização.",
    }).catch(() => undefined);
  }
  return synced;
}

function normalizeNetworks(value: unknown, channel: any) {
  const requested = Array.isArray(value) ? value.map((item) => safeText(item, 30).toLowerCase()) : [];
  const networks = [...new Set(requested.filter((item) => item === "instagram"))];
  if (!networks.length) throw new SocialPublishingError(400, "Escolha o Instagram para publicar.", "SOCIAL_NETWORK_REQUIRED");
  if (networks.includes("instagram") && !safeText(channel?.instagram_user_id, 200)) {
    throw new SocialPublishingError(409, "Esta Página não possui Instagram profissional vinculado.", "INSTAGRAM_ACCOUNT_MISSING");
  }
  return networks;
}

function normalizedPieceStatus(value: unknown) {
  const status = safeText(value, 80);
  if (["briefing", "roteiro", "revisao_interna", "revisao"].includes(status)) return "producao";
  if (status === "aprovacao") return "aguardando_aprovacao";
  return status;
}

export async function handleRequest(
  request: Request,
  deps: { fetchImpl?: typeof fetch; envGet?: (name: string) => string | undefined; now?: () => Date } = {},
) {
  const base44 = createClientFromRequest(request);
  try {
    const user = await base44.auth.me();
    if (!user) throw new SocialPublishingError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHENTICATED");
    const body = await request.json().catch(() => ({}));
    const operation = safeText(body?.operation, 80);
    const entities = base44.asServiceRole.entities;
    const access = await resolveAccessProfile(user, entities, { allowBootstrap: true, touchLastAccess: false, empresaId: String(body?.empresaId || "") });
    if (!access.allowed || !access.rawProfile) throw new SocialPublishingError(403, "Acesso negado.", "FORBIDDEN");
    const profile = access.rawProfile;
    const empresaId = safeText(profile.empresa_id, 120);
    if (!empresaId) throw new SocialPublishingError(403, "Empresa não vinculada ao acesso.", "TENANT_REQUIRED");
    if (!planHasCapability(profile?.empresa_plano, "social")) {
      throw new SocialPublishingError(403, "A integração com Facebook e Instagram está disponível a partir do plano Business.", "SOCIAL_PLAN_REQUIRED");
    }

    const envGet = deps.envGet || Deno.env.get;
    const fetchImpl = deps.fetchImpl || fetch;
    const now = deps.now?.() || new Date();
    const appId = metaAppId(envGet);
    const appSecret = metaAppSecret(envGet);
    const encryptionSecret = socialSecret(envGet);
    const legacyEncryptionSecret = legacySocialSecret(envGet);
    const missingMetaConfig = [
      ...(!appId ? ["NEXT_META_APP_ID"] : []),
      ...(!appSecret ? ["NEXT_META_APP_SECRET"] : []),
    ];

    if (operation === "status") {
      const connection = await activeConnection(entities, empresaId);
      const channels = await entities.SocialChannel.filter({ empresa_id: empresaId, provider: "meta", arquivado: false }, "facebook_page_name", 500).catch(() => []);
      return Response.json({
        metaAppConfigured: missingMetaConfig.length === 0,
        metaConfigurationMissing: missingMetaConfig,
        tokenEncryptionConfigured: Boolean(encryptionSecret),
        tokenEncryptionMigrationNeeded: Boolean(connection) && (
          (!encryptionSecret && Boolean(legacyEncryptionSecret))
          || (Boolean(encryptionSecret) && safeText(connection?.token_key_version, 40) !== "social_v1")
        ),
        connection: connection ? {
          status: safeText(connection.status, 40),
          accountName: safeText(connection.provider_user_name, 300),
          connectedAt: safeText(connection.connected_at, 80),
          expiresAt: safeText(connection.token_expires_at, 80),
          lastCheckedAt: safeText(connection.last_checked_at, 80),
          error: safeText(connection.error_message, 500),
        } : null,
        channels: (Array.isArray(channels) ? channels : []).map(publicChannel),
      });
    }

    if (operation === "start_connection") {
      requireAdmin(profile);
      if (missingMetaConfig.length || !encryptionSecret) {
        throw new SocialPublishingError(
          503,
          `Configure ${[...missingMetaConfig, ...(!encryptionSecret ? ["NEXTOS_SOCIAL_TOKEN_KEY"] : [])].join(" e ")} no backend para ativar a conexão Meta.`,
          "META_APP_NOT_CONFIGURED",
          { missing: [...missingMetaConfig, ...(!encryptionSecret ? ["NEXTOS_SOCIAL_TOKEN_KEY"] : [])] },
        );
      }
      const redirectUri = validateMetaRedirectUri(body?.redirectUri, envGet);
      const state = await createOauthState({
        empresaId,
        userId: safeText(user.id, 180),
        redirectUri,
        iat: now.getTime(),
        nonce: crypto.randomUUID(),
      }, appSecret);
      const params = new URLSearchParams({
        client_id: appId,
        redirect_uri: redirectUri,
        state,
        response_type: "code",
        scope: META_SCOPES.join(","),
        auth_type: "rerequest",
      });
      return Response.json({ authorizationUrl: `https://www.facebook.com/dialog/oauth?${params}`, scopes: META_SCOPES });
    }

    if (operation === "complete_connection") {
      requireAdmin(profile);
      if (missingMetaConfig.length || !encryptionSecret) {
        throw new SocialPublishingError(
          503,
          "A integração Meta não está configurada no ambiente.",
          "META_APP_NOT_CONFIGURED",
          { missing: [...missingMetaConfig, ...(!encryptionSecret ? ["NEXTOS_SOCIAL_TOKEN_KEY"] : [])] },
        );
      }
      const code = safeText(body?.code, 5000);
      const state = await verifyOauthState(body?.state, appSecret);
      const redirectUri = validateMetaRedirectUri(body?.redirectUri, envGet);
      if (!code) throw new SocialPublishingError(400, "Código da Meta não informado.", "META_CODE_REQUIRED");
      if (
        safeText(state?.empresaId, 120) !== empresaId
        || safeText(state?.userId, 180) !== safeText(user.id, 180)
        || safeText(state?.redirectUri, 1500) !== redirectUri
      ) {
        throw new SocialPublishingError(400, "A autorização Meta não pertence a esta sessão.", "META_STATE_MISMATCH");
      }
      const issuedAt = Number(state?.iat || 0);
      if (!issuedAt || Math.abs(now.getTime() - issuedAt) > 15 * 60 * 1000) {
        throw new SocialPublishingError(400, "A autorização Meta expirou. Inicie a conexão novamente.", "META_STATE_EXPIRED");
      }

      const token = await exchangeMetaCode(fetchImpl, code, redirectUri, appId, appSecret);
      const discovered = await discoverMetaAssets(fetchImpl, token.accessToken);
      if (!discovered.assets.length) {
        throw new SocialPublishingError(409, "A Meta conectou a conta, mas não retornou nenhuma Página administrável com permissão de publicação.", "META_NO_PAGES");
      }
      const encrypted = await encryptSecret(token.accessToken, encryptionSecret);
      const existingRows = await entities.SocialConnection.filter({ empresa_id: empresaId, provider: "meta", arquivado: false }, "-updated_date", 20).catch(() => []);
      const existing = Array.isArray(existingRows) ? existingRows[0] : null;
      const connectionPatch = {
        empresa_id: empresaId,
        provider: "meta",
        status: "active",
        provider_user_id: discovered.user.id,
        provider_user_name: discovered.user.name,
        scopes: META_SCOPES,
        token_ciphertext: encrypted.ciphertext,
        token_iv: encrypted.iv,
        token_key_version: "social_v1",
        token_expires_at: token.expiresIn ? new Date(now.getTime() + token.expiresIn * 1000).toISOString() : "",
        connected_by_user_id: safeText(user.id, 180),
        connected_at: now.toISOString(),
        last_checked_at: now.toISOString(),
        error_message: "",
        arquivado: false,
      };
      const connection = existing
        ? await entities.SocialConnection.update(existing.id, connectionPatch)
        : await entities.SocialConnection.create(connectionPatch);
      const channels = await syncChannels(entities, connection, discovered.assets, empresaId, encryptionSecret, now);
      return Response.json({ ok: true, accountName: discovered.user.name, channels: channels.map(publicChannel) });
    }

    if (operation === "refresh_channels") {
      requireAdmin(profile);
      if (!encryptionSecret) throw new SocialPublishingError(503, "Configure NEXTOS_SOCIAL_TOKEN_KEY antes de atualizar as contas Meta.", "SOCIAL_ENCRYPTION_NOT_CONFIGURED");
      const connection = await activeConnection(entities, empresaId);
      if (!connection || connection.status !== "active") throw new SocialPublishingError(409, "Conecte a conta Meta desta empresa primeiro.", "META_NOT_CONNECTED");
      const decrypted = await decryptSecretWithFallback(
        safeText(connection.token_ciphertext, 5000),
        safeText(connection.token_iv, 500),
        [encryptionSecret, legacyEncryptionSecret],
      );
      const token = decrypted.value;
      if (decrypted.keyIndex > 0 || safeText(connection.token_key_version, 40) !== "social_v1") {
        const migrated = await encryptSecret(token, encryptionSecret);
        await entities.SocialConnection.update(connection.id, {
          token_ciphertext: migrated.ciphertext,
          token_iv: migrated.iv,
          token_key_version: "social_v1",
        });
      }
      try {
        const discovered = await discoverMetaAssets(fetchImpl, token);
        const channels = await syncChannels(entities, connection, discovered.assets, empresaId, encryptionSecret, now);
        await entities.SocialConnection.update(connection.id, {
          last_checked_at: now.toISOString(),
          provider_user_name: discovered.user.name,
          error_message: "",
          status: "active",
        });
        return Response.json({ ok: true, channels: channels.map(publicChannel) });
      } catch (caught) {
        await entities.SocialConnection.update(connection.id, {
          last_checked_at: now.toISOString(),
          status: "error",
          error_message: safeText((caught as Error)?.message, 500),
        }).catch(() => undefined);
        throw caught;
      }
    }

    if (operation === "disconnect") {
      requireAdmin(profile);
      const connection = await activeConnection(entities, empresaId);
      if (connection) {
        await entities.SocialConnection.update(connection.id, {
          status: "revoked",
          token_ciphertext: "",
          token_iv: "",
          token_expires_at: "",
          error_message: "",
          last_checked_at: now.toISOString(),
        });
      }
      const channels = await entities.SocialChannel.filter({ empresa_id: empresaId, provider: "meta", arquivado: false }, "-updated_date", 500).catch(() => []);
      for (const channel of Array.isArray(channels) ? channels : []) {
        await entities.SocialChannel.update(channel.id, {
          status: "inactive",
          credential_ciphertext: "",
          credential_iv: "",
          last_error: "Conta Meta desconectada.",
        });
      }
      return Response.json({ ok: true });
    }

    if (operation === "list_channels") {
      const rows = await entities.SocialChannel.filter({ empresa_id: empresaId, provider: "meta", arquivado: false }, "facebook_page_name", 500).catch(() => []);
      return Response.json({ channels: (Array.isArray(rows) ? rows : []).filter((row: any) => row.oculto !== true).map(publicChannel) });
    }

    if (["hide_channel", "restore_channel"].includes(operation)) {
      requireAdmin(profile);
      const channelId = safeText(body?.channelId, 120);
      const channel = requireTenantRecord(await entities.SocialChannel.get(channelId).catch(() => null), empresaId, "Canal social");
      if (operation === "hide_channel") {
        if (safeText(channel.client_id, 120)) {
          throw new SocialPublishingError(409, "Desvincule este canal do cliente antes de ocultá-lo.", "SOCIAL_CHANNEL_LINKED");
        }
        const updated = await entities.SocialChannel.update(channel.id, { oculto: true, is_default: false });
        return Response.json({ ok: true, channel: publicChannel(updated) });
      }
      const updated = await entities.SocialChannel.update(channel.id, { oculto: false });
      return Response.json({ ok: true, channel: publicChannel(updated) });
    }

    if (["link_channel", "unlink_channel"].includes(operation)) {
      if (!canPerform(profile, "update", "Cliente")) throw new SocialPublishingError(403, "Seu perfil não pode alterar os canais deste cliente.", "FORBIDDEN");
      const channelId = safeText(body?.channelId, 120);
      const channel = requireTenantRecord(await entities.SocialChannel.get(channelId).catch(() => null), empresaId, "Canal social");
      if (operation === "unlink_channel") {
        const clientId = safeText(channel.client_id, 120);
        await entities.SocialChannel.update(channel.id, { client_id: "", is_default: false });
        return Response.json({ ok: true, channel: publicChannel({ ...channel, client_id: "", is_default: false }), clientId });
      }
      const clientId = safeText(body?.clientId, 120);
      const client = requireTenantRecord(await entities.Cliente.get(clientId).catch(() => null), empresaId, "Cliente");
      const currentClientId = safeText(channel.client_id, 120);
      if (currentClientId && currentClientId !== clientId) {
        throw new SocialPublishingError(409, "Este canal já está vinculado a outro cliente. Desvincule antes de trocar.", "SOCIAL_CHANNEL_ALREADY_LINKED");
      }
      const makeDefault = body?.isDefault !== false;
      if (makeDefault) {
        const siblings = await entities.SocialChannel.filter({ empresa_id: empresaId, client_id: clientId, arquivado: false }, "-updated_date", 100).catch(() => []);
        for (const sibling of Array.isArray(siblings) ? siblings : []) {
          if (sibling.id !== channel.id && sibling.is_default === true) await entities.SocialChannel.update(sibling.id, { is_default: false });
        }
      }
      const updated = await entities.SocialChannel.update(channel.id, { client_id: client.id, is_default: makeDefault, status: "active" });
      return Response.json({ ok: true, channel: publicChannel(updated) });
    }

    if (operation === "list_publications") {
      if (!canPerform(profile, "read", "PecaConteudo")) throw new SocialPublishingError(403, "Acesso negado.", "FORBIDDEN");
      const pieceId = safeText(body?.pieceId, 120);
      const clientId = safeText(body?.clientId, 120);
      const query: Record<string, unknown> = { empresa_id: empresaId };
      if (pieceId) query.peca_conteudo_id = pieceId;
      if (clientId) query.client_id = clientId;
      const rows = await entities.SocialPublication.filter(query, "-scheduled_at", 200).catch(() => []);
      return Response.json({ publications: (Array.isArray(rows) ? rows : []).map(publicPublication) });
    }

    if (operation === "schedule_publication") {
      if (!canPerform(profile, "publish", "PecaConteudo")) throw new SocialPublishingError(403, "Seu perfil não pode programar publicações.", "FORBIDDEN");
      const pieceId = safeText(body?.pieceId, 120);
      const channelId = safeText(body?.channelId, 120);
      const piece = requireTenantRecord(await entities.PecaConteudo.get(pieceId).catch(() => null), empresaId, "Entregável");
      if (normalizedPieceStatus(piece.status_da_peca) !== "aprovado") {
        throw new SocialPublishingError(409, "O entregável precisa estar aprovado antes de ser programado.", "DELIVERABLE_NOT_APPROVED");
      }
      const channel = requireTenantRecord(await entities.SocialChannel.get(channelId).catch(() => null), empresaId, "Canal social");
      if (channel.status !== "active") throw new SocialPublishingError(409, "Este canal social não está ativo.", "SOCIAL_CHANNEL_INACTIVE");
      const clientId = safeText(piece.cliente_id, 120);
      if (!clientId || safeText(channel.client_id, 120) !== clientId) {
        throw new SocialPublishingError(409, "O canal selecionado não pertence ao cliente deste entregável.", "SOCIAL_CHANNEL_CLIENT_MISMATCH");
      }
      const networks = normalizeNetworks(body?.networks, channel);
      const mediaUrl = safeUrl(body?.mediaUrl);
      if (!mediaUrl) throw new SocialPublishingError(400, "Envie o arquivo final para publicação.", "SOCIAL_MEDIA_URL_REQUIRED");
      const mediaType = safeText(body?.mediaType, 20);
      if (!["image", "video"].includes(mediaType)) throw new SocialPublishingError(400, "Tipo de mídia inválido.", "SOCIAL_MEDIA_TYPE_INVALID");
      const scheduledAt = new Date(safeText(body?.scheduledAt, 80));
      if (Number.isNaN(scheduledAt.getTime())) throw new SocialPublishingError(400, "Data e hora da publicação inválidas.", "SOCIAL_SCHEDULE_INVALID");
      if (scheduledAt.getTime() < now.getTime() - 5 * 60 * 1000) throw new SocialPublishingError(400, "Escolha um horário atual ou futuro.", "SOCIAL_SCHEDULE_PAST");
      if (scheduledAt.getTime() > now.getTime() + 370 * 24 * 60 * 60 * 1000) throw new SocialPublishingError(400, "A publicação não pode ser programada com mais de um ano de antecedência.", "SOCIAL_SCHEDULE_TOO_FAR");
      const activeRows = await entities.SocialPublication.filter({ empresa_id: empresaId, peca_conteudo_id: pieceId }, "-created_at", 50).catch(() => []);
      const duplicate = (Array.isArray(activeRows) ? activeRows : []).find((row: any) => ["scheduled", "processing"].includes(safeText(row.status, 40)));
      if (duplicate) throw new SocialPublishingError(409, "Este entregável já possui uma publicação ativa. Cancele ou aguarde a atual.", "SOCIAL_PUBLICATION_ALREADY_ACTIVE");

      const caption = safeText(body?.caption ?? piece.legenda_pronta, 10000);
      const publicationTask = await publicationTaskForPiece(entities, empresaId, pieceId);
      const publication = await entities.SocialPublication.create({
        empresa_id: empresaId,
        client_id: clientId,
        peca_conteudo_id: pieceId,
        social_channel_id: channelId,
        networks,
        status: "scheduled",
        scheduled_at: scheduledAt.toISOString(),
        caption,
        media_url: mediaUrl,
        media_type: mediaType,
        facebook_post_id: "",
        instagram_creation_id: "",
        instagram_media_id: "",
        attempt_count: 0,
        last_error: "",
        created_by_user_id: safeText(user.id, 180),
        created_at: now.toISOString(),
      });

      const local = fortalezaParts(scheduledAt);
      const agenda = await entities.Agenda.create({
        empresa_id: empresaId,
        titulo: `Publicar ${safeText(piece.tema_titulo || piece.nome_peca || "entregável", 220)}`,
        tipo: "publicacao",
        cliente_id: clientId,
        ciclo_mensal_id: safeText(piece.ciclo_mensal_id, 120),
        projeto_id: safeText(piece.projeto_id, 120),
        peca_conteudo_id: pieceId,
        tarefa_id: safeText(publicationTask?.id, 120),
        responsavel_id: safeText(publicationTask?.responsavel_id, 120),
        data: local.date,
        hora_inicio: local.time,
        hora_fim: local.time,
        local: "Meta · Instagram",
        observacoes: `Publicação automática Next OS · ${networks.join(" + ")}`,
        status: "agendado",
        arquivado: false,
      }).catch(() => null);
      if (agenda?.id) {
        await entities.SocialPublication.update(publication.id, { agenda_id: agenda.id });
        await base44.functions.invoke("syncGoogleAgenda", { agendaId: agenda.id }).catch(() => undefined);
      }
      await entities.PecaConteudo.update(pieceId, { data_publicacao_prevista: local.date }).catch(() => undefined);
      await entities.EventoSistema.create({
        empresa_id: empresaId,
        entidade: "SocialPublication",
        registro_id: safeText(publication.id, 120),
        acao: "create",
        dados_anteriores: "{}",
        dados_posteriores: JSON.stringify({ pieceId, channelId, networks, scheduledAt: scheduledAt.toISOString(), taskId: safeText(publicationTask?.id, 120), responsibleId: safeText(publicationTask?.responsavel_id, 120) }),
        usuario_id: safeText(user.id || user.email, 180),
        origem: "usuario",
        comando: "schedule_social_publication",
        correlation_id: crypto.randomUUID(),
        causation_id: pieceId,
        status_processamento: "pendente",
        processado_pelo_agente: false,
        erro_processamento: "",
        data_evento: now.toISOString(),
      }).catch(() => undefined);
      return Response.json({ ok: true, publication: publicPublication({ ...publication, agenda_id: agenda?.id || "" }) });
    }

    if (operation === "cancel_publication") {
      if (!canPerform(profile, "publish", "PecaConteudo")) throw new SocialPublishingError(403, "Seu perfil não pode cancelar publicações.", "FORBIDDEN");
      const publicationId = safeText(body?.publicationId, 120);
      const publication = requireTenantRecord(await entities.SocialPublication.get(publicationId).catch(() => null), empresaId, "Publicação");
      if (!["scheduled", "processing", "error"].includes(safeText(publication.status, 40))) {
        throw new SocialPublishingError(409, "Esta publicação não pode mais ser cancelada.", "SOCIAL_PUBLICATION_NOT_CANCELLABLE");
      }
      const updated = await entities.SocialPublication.update(publication.id, { status: "cancelled", cancelled_at: now.toISOString(), last_error: "" });
      if (publication.agenda_id) {
        await entities.Agenda.update(publication.agenda_id, { status: "cancelado" }).catch(() => undefined);
        await base44.functions.invoke("syncGoogleAgenda", { agendaId: publication.agenda_id }).catch(() => undefined);
      }
      return Response.json({ ok: true, publication: publicPublication(updated) });
    }

    return Response.json({ error: "Operação inválida.", code: "INVALID_OPERATION" }, { status: 400 });
  } catch (caught) {
    const error = caught instanceof SocialPublishingError
      ? caught
      : new SocialPublishingError(500, "Não foi possível processar a integração social agora.", "SOCIAL_PUBLISHING_FAILED");
    return jsonError(error);
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
