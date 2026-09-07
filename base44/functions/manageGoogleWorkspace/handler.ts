import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";
import {
  GOOGLE_WORKSPACE_SCOPES,
  GoogleWorkspaceError,
  activeGoogleConnection,
  createGoogleOauthState,
  encryptGoogleSecret,
  exchangeGoogleCode,
  getCompanyGoogleAccess,
  getGoogleProfile,
  googleApiJson,
  googleClientId,
  googleClientSecret,
  googleEncryptionSecret,
  googleText,
  validateGoogleRedirectUri,
  verifyGoogleOauthState,
} from "../../shared/google-workspace.ts";

function jsonError(error: GoogleWorkspaceError) {
  return Response.json({ error: error.message, code: error.code }, { status: error.status });
}

function requireAdmin(profile: any) {
  if (normalizeRole(profile?.papel) !== "admin") {
    throw new GoogleWorkspaceError(403, "Somente o administrador da empresa pode configurar o Google Workspace.", "GOOGLE_ADMIN_REQUIRED");
  }
}

function escapeDriveQuery(value: string) { return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'"); }

async function ensureDriveRoot(fetchImpl: typeof fetch, accessToken: string, empresaId: string) {
  const q = [
    "mimeType = 'application/vnd.google-apps.folder'",
    "trashed = false",
    "'root' in parents",
    `appProperties has { key='nextos_company_id' and value='${escapeDriveQuery(empresaId)}' }`,
    "appProperties has { key='nextos_folder_role' and value='company_root' }",
  ].join(" and ");
  const params = new URLSearchParams({ q, fields: "files(id,name,webViewLink)", pageSize: "10", spaces: "drive" });
  const listed = await googleApiJson(fetchImpl, `https://www.googleapis.com/drive/v3/files?${params}`, accessToken);
  const existing = Array.isArray(listed?.files) ? listed.files[0] : null;
  if (existing?.id) return { id: googleText(existing.id, 200), url: googleText(existing.webViewLink, 2000) || `https://drive.google.com/drive/folders/${encodeURIComponent(existing.id)}` };

  const createParams = new URLSearchParams({ fields: "id,name,webViewLink" });
  const created = await googleApiJson(fetchImpl, `https://www.googleapis.com/drive/v3/files?${createParams}`, accessToken, {
    method: "POST",
    body: JSON.stringify({
      name: "Next OS",
      mimeType: "application/vnd.google-apps.folder",
      parents: ["root"],
      appProperties: { nextos_company_id: empresaId, nextos_folder_role: "company_root" },
    }),
  });
  const id = googleText(created?.id, 200);
  if (!id) throw new GoogleWorkspaceError(502, "O Google Drive não confirmou a pasta raiz do Next OS.", "GOOGLE_DRIVE_ROOT_MISSING");
  return { id, url: googleText(created?.webViewLink, 2000) || `https://drive.google.com/drive/folders/${encodeURIComponent(id)}` };
}

async function ensureTaskList(fetchImpl: typeof fetch, accessToken: string) {
  const listed = await googleApiJson(fetchImpl, "https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=100", accessToken);
  const existing = (Array.isArray(listed?.items) ? listed.items : []).find((item: any) => googleText(item?.title, 200).toLowerCase() === "next os");
  if (existing?.id) return { id: googleText(existing.id, 300), name: googleText(existing.title, 300) || "Next OS" };
  const created = await googleApiJson(fetchImpl, "https://tasks.googleapis.com/tasks/v1/users/@me/lists", accessToken, { method: "POST", body: JSON.stringify({ title: "Next OS" }) });
  const id = googleText(created?.id, 300);
  if (!id) throw new GoogleWorkspaceError(502, "O Google Tasks não confirmou a lista Next OS.", "GOOGLE_TASKLIST_MISSING");
  return { id, name: googleText(created?.title, 300) || "Next OS" };
}

async function listOptions(fetchImpl: typeof fetch, accessToken: string) {
  const [calendarPayload, taskPayload] = await Promise.all([
    googleApiJson(fetchImpl, "https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=250", accessToken).catch(() => ({ items: [] })),
    googleApiJson(fetchImpl, "https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=100", accessToken).catch(() => ({ items: [] })),
  ]);
  return {
    calendars: (Array.isArray(calendarPayload?.items) ? calendarPayload.items : []).map((item: any) => ({ id: googleText(item?.id, 500), name: googleText(item?.summaryOverride || item?.summary, 300), primary: item?.primary === true })).filter((item: any) => item.id),
    tasklists: (Array.isArray(taskPayload?.items) ? taskPayload.items : []).map((item: any) => ({ id: googleText(item?.id, 500), name: googleText(item?.title, 300) })).filter((item: any) => item.id),
  };
}

export async function handleRequest(request: Request, deps: { fetchImpl?: typeof fetch; envGet?: (name: string) => string | undefined; now?: () => Date } = {}) {
  const base44 = createClientFromRequest(request);
  try {
    const user = await base44.auth.me();
    if (!user) throw new GoogleWorkspaceError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHENTICATED");
    const body = await request.json().catch(() => ({}));
    const operation = googleText(body?.operation, 80);
    const entities = base44.asServiceRole.entities;
    const access = await resolveAccessProfile(user, entities, { allowBootstrap: true, touchLastAccess: false });
    if (!access.allowed || !access.rawProfile) throw new GoogleWorkspaceError(403, "Acesso negado.", "FORBIDDEN");
    const profile = access.rawProfile;
    const empresaId = googleText(profile.empresa_id, 120);
    if (!empresaId) throw new GoogleWorkspaceError(403, "Empresa não vinculada ao acesso.", "TENANT_REQUIRED");

    const envGet = deps.envGet || Deno.env.get;
    const fetchImpl = deps.fetchImpl || fetch;
    const now = deps.now?.() || new Date();
    const clientId = googleClientId(envGet);
    const clientSecret = googleClientSecret(envGet);
    const encryptionSecret = googleEncryptionSecret(envGet);

    if (operation === "status") {
      const connection = await activeGoogleConnection(entities, empresaId);
      return Response.json({
        googleAppConfigured: Boolean(clientId && clientSecret),
        tokenEncryptionConfigured: Boolean(encryptionSecret),
        connection: connection ? {
          status: googleText(connection.status, 40),
          email: googleText(connection.account_email, 320),
          name: googleText(connection.account_name, 320),
          connectedAt: googleText(connection.connected_at, 100),
          expiresAt: googleText(connection.token_expires_at, 100),
          lastCheckedAt: googleText(connection.last_checked_at, 100),
          error: googleText(connection.error_message, 500),
          driveEnabled: connection.drive_enabled !== false,
          calendarEnabled: connection.calendar_enabled !== false,
          tasksEnabled: connection.tasks_enabled !== false,
          driveRootUrl: googleText(connection.drive_parent_folder_url, 2000),
          calendarId: googleText(connection.calendar_id || "primary", 500),
          calendarName: googleText(connection.calendar_name, 300),
          tasklistId: googleText(connection.tasklist_id, 500),
          tasklistName: googleText(connection.tasklist_name, 300),
        } : null,
      });
    }

    if (operation === "start_connection") {
      requireAdmin(profile);
      if (!clientId || !clientSecret) throw new GoogleWorkspaceError(503, "Configure NEXT_GOOGLE_CLIENT_ID e NEXT_GOOGLE_CLIENT_SECRET para liberar a conexão Google por empresa.", "GOOGLE_APP_NOT_CONFIGURED");
      const redirectUri = validateGoogleRedirectUri(body?.redirectUri, envGet);
      const state = await createGoogleOauthState({ empresaId, userId: googleText(user.id, 180), redirectUri, iat: now.getTime(), nonce: crypto.randomUUID() }, clientSecret);
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: GOOGLE_WORKSPACE_SCOPES.join(" "),
        access_type: "offline",
        prompt: "consent",
        include_granted_scopes: "true",
        state,
      });
      return Response.json({ authorizationUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params}`, scopes: GOOGLE_WORKSPACE_SCOPES });
    }

    if (operation === "complete_connection") {
      requireAdmin(profile);
      if (!clientId || !clientSecret || !encryptionSecret) throw new GoogleWorkspaceError(503, "A integração Google não está configurada no ambiente.", "GOOGLE_APP_NOT_CONFIGURED");
      const code = googleText(body?.code, 6000);
      const redirectUri = validateGoogleRedirectUri(body?.redirectUri, envGet);
      const state = await verifyGoogleOauthState(body?.state, clientSecret);
      if (!code) throw new GoogleWorkspaceError(400, "Código do Google não informado.", "GOOGLE_CODE_REQUIRED");
      if (googleText(state?.empresaId, 120) !== empresaId || googleText(state?.userId, 180) !== googleText(user.id, 180) || googleText(state?.redirectUri, 1500) !== redirectUri) {
        throw new GoogleWorkspaceError(400, "A autorização Google não pertence a esta sessão.", "GOOGLE_STATE_MISMATCH");
      }
      const issuedAt = Number(state?.iat || 0);
      if (!issuedAt || Math.abs(now.getTime() - issuedAt) > 15 * 60 * 1000) throw new GoogleWorkspaceError(400, "A autorização Google expirou. Inicie a conexão novamente.", "GOOGLE_STATE_EXPIRED");

      const token = await exchangeGoogleCode(fetchImpl, code, redirectUri, clientId, clientSecret);
      const profileInfo = await getGoogleProfile(fetchImpl, token.accessToken);
      const existingRows = await entities.GoogleConnection.filter({ empresa_id: empresaId, arquivado: false }, "-updated_date", 20).catch(() => []);
      const existing = Array.isArray(existingRows) ? existingRows[0] : null;
      const accessEncrypted = await encryptGoogleSecret(token.accessToken, encryptionSecret);
      let refreshEncrypted = token.refreshToken ? await encryptGoogleSecret(token.refreshToken, encryptionSecret) : null;
      if (!refreshEncrypted && existing?.refresh_token_ciphertext && existing?.refresh_token_iv && googleText(existing?.google_user_id, 240) === profileInfo.id) {
        refreshEncrypted = { ciphertext: existing.refresh_token_ciphertext, iv: existing.refresh_token_iv };
      }
      if (!refreshEncrypted) throw new GoogleWorkspaceError(424, "O Google não forneceu acesso offline. Reconecte e aceite todas as permissões.", "GOOGLE_REFRESH_TOKEN_MISSING");

      const [driveRoot, tasklist] = await Promise.all([
        ensureDriveRoot(fetchImpl, token.accessToken, empresaId),
        ensureTaskList(fetchImpl, token.accessToken),
      ]);
      const connectionPatch = {
        empresa_id: empresaId,
        status: "active",
        account_email: profileInfo.email,
        account_name: profileInfo.name,
        google_user_id: profileInfo.id,
        scopes: GOOGLE_WORKSPACE_SCOPES,
        access_token_ciphertext: accessEncrypted.ciphertext,
        access_token_iv: accessEncrypted.iv,
        refresh_token_ciphertext: refreshEncrypted.ciphertext,
        refresh_token_iv: refreshEncrypted.iv,
        token_expires_at: new Date(now.getTime() + token.expiresIn * 1000).toISOString(),
        drive_enabled: existing?.drive_enabled !== false,
        calendar_enabled: existing?.calendar_enabled !== false,
        tasks_enabled: existing?.tasks_enabled !== false,
        drive_parent_folder_id: driveRoot.id,
        drive_parent_folder_url: driveRoot.url,
        calendar_id: existing?.calendar_id || "primary",
        calendar_name: existing?.calendar_name || "Calendário principal",
        tasklist_id: existing?.tasklist_id || tasklist.id,
        tasklist_name: existing?.tasklist_name || tasklist.name,
        connected_by_user_id: googleText(user.id, 180),
        connected_at: now.toISOString(),
        last_checked_at: now.toISOString(),
        error_message: "",
        arquivado: false,
      };
      const connection = existing ? await entities.GoogleConnection.update(existing.id, connectionPatch) : await entities.GoogleConnection.create(connectionPatch);
      await entities.Empresa.update(empresaId, { drive_root_folder_id: driveRoot.id, drive_root_folder_url: driveRoot.url }).catch(() => undefined);
      return Response.json({ ok: true, email: profileInfo.email, name: profileInfo.name, driveRootUrl: driveRoot.url, tasklistName: tasklist.name, connectionId: googleText(connection.id, 120) });
    }

    if (operation === "list_options") {
      requireAdmin(profile);
      const { accessToken } = await getCompanyGoogleAccess({ entities, empresaId, envGet, fetchImpl });
      return Response.json(await listOptions(fetchImpl, accessToken));
    }

    if (operation === "update_settings") {
      requireAdmin(profile);
      const connection = await activeGoogleConnection(entities, empresaId);
      if (!connection || connection.status !== "active") throw new GoogleWorkspaceError(409, "Conecte o Google Workspace desta empresa primeiro.", "GOOGLE_NOT_CONNECTED");
      const patch: Record<string, unknown> = {};
      if (typeof body?.driveEnabled === "boolean") patch.drive_enabled = body.driveEnabled;
      if (typeof body?.calendarEnabled === "boolean") patch.calendar_enabled = body.calendarEnabled;
      if (typeof body?.tasksEnabled === "boolean") patch.tasks_enabled = body.tasksEnabled;
      if (body?.calendarId !== undefined) { patch.calendar_id = googleText(body.calendarId, 500) || "primary"; patch.calendar_name = googleText(body.calendarName, 300); }
      if (body?.tasklistId !== undefined) { patch.tasklist_id = googleText(body.tasklistId, 500); patch.tasklist_name = googleText(body.tasklistName, 300); }
      const updated = await entities.GoogleConnection.update(connection.id, patch);
      return Response.json({ ok: true, connection: { driveEnabled: updated.drive_enabled !== false, calendarEnabled: updated.calendar_enabled !== false, tasksEnabled: updated.tasks_enabled !== false, calendarId: googleText(updated.calendar_id || "primary", 500), tasklistId: googleText(updated.tasklist_id, 500) } });
    }

    if (operation === "disconnect") {
      requireAdmin(profile);
      const connection = await activeGoogleConnection(entities, empresaId);
      if (connection) await entities.GoogleConnection.update(connection.id, { status: "revoked", access_token_ciphertext: "", access_token_iv: "", refresh_token_ciphertext: "", refresh_token_iv: "", token_expires_at: "", last_checked_at: now.toISOString(), error_message: "" });
      return Response.json({ ok: true });
    }

    return Response.json({ error: "Operação inválida.", code: "INVALID_OPERATION" }, { status: 400 });
  } catch (caught) {
    const error = caught instanceof GoogleWorkspaceError ? caught : new GoogleWorkspaceError(500, "Não foi possível processar a integração Google agora.", "GOOGLE_WORKSPACE_FAILED");
    return jsonError(error);
  } finally {
    base44.cleanup?.();
  }
}
