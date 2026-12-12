export class GoogleWorkspaceError extends Error {
  constructor(public status: number, message: string, public code: string) { super(message); }
}

// Uma única URI pública do aplicativo é utilizada por todos os tenants.
// A identidade da empresa é protegida no state OAuth, nunca na URL de callback.
export const GOOGLE_OAUTH_REDIRECT_URI = "https://nextflowss.com/oauth/google/callback";

export const GOOGLE_WORKSPACE_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
];

export function googleText(value: unknown, max = 2000) {
  return String(value ?? "").trim().slice(0, max);
}

function bytesToBase64(bytes: Uint8Array) { return btoa(String.fromCharCode(...bytes)); }
function base64ToBytes(value: string) { return Uint8Array.from(atob(value), (char) => char.charCodeAt(0)); }
function base64Url(bytes: Uint8Array) { return bytesToBase64(bytes).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", ""); }
function fromBase64Url(value: string) {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  return base64ToBytes(normalized + "=".repeat((4 - (normalized.length % 4)) % 4));
}

async function aesKey(secret: string, usages: KeyUsage[]) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, usages);
}

export async function encryptGoogleSecret(value: string, secret: string) {
  if (!value || !secret) throw new GoogleWorkspaceError(503, "A criptografia da integração Google não está configurada.", "GOOGLE_ENCRYPTION_NOT_CONFIGURED");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await aesKey(secret, ["encrypt"]);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(value));
  return { ciphertext: bytesToBase64(new Uint8Array(encrypted)), iv: bytesToBase64(iv) };
}

export async function decryptGoogleSecret(ciphertext: string, iv: string, secret: string) {
  if (!ciphertext || !iv || !secret) throw new GoogleWorkspaceError(503, "A credencial Google não está disponível.", "GOOGLE_CREDENTIAL_MISSING");
  try {
    const key = await aesKey(secret, ["decrypt"]);
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64ToBytes(iv) }, key, base64ToBytes(ciphertext));
    return new TextDecoder().decode(decrypted);
  } catch {
    throw new GoogleWorkspaceError(424, "A conta Google precisa ser reconectada.", "GOOGLE_CREDENTIAL_INVALID");
  }
}

async function hmac(secret: string, payload: Uint8Array) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  // Garantir um buffer proprio compativel com WebCrypto em todos os runtimes.
  const safePayload = new Uint8Array(payload.byteLength);
  safePayload.set(payload);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, safePayload));
}

export async function createGoogleOauthState(payload: Record<string, unknown>, secret: string) {
  const encoded = base64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = base64Url(await hmac(secret, new TextEncoder().encode(encoded)));
  return `${encoded}.${signature}`;
}

export async function verifyGoogleOauthState(value: unknown, secret: string) {
  const state = googleText(value, 5000);
  const [encoded, signature, extra] = state.split(".");
  if (!encoded || !signature || extra) throw new GoogleWorkspaceError(400, "Estado OAuth Google inválido.", "GOOGLE_STATE_INVALID");
  const expected = base64Url(await hmac(secret, new TextEncoder().encode(encoded)));
  if (expected !== signature) throw new GoogleWorkspaceError(400, "Estado OAuth Google inválido.", "GOOGLE_STATE_INVALID");
  try { return JSON.parse(new TextDecoder().decode(fromBase64Url(encoded))); }
  catch { throw new GoogleWorkspaceError(400, "Estado OAuth Google inválido.", "GOOGLE_STATE_INVALID"); }
}

export function googleOAuthAuthorizationUrl(clientId: string, redirectUri: string, state: string) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GOOGLE_WORKSPACE_SCOPES.join(" "),
    access_type: "offline",
    // Oferece escolha de conta a cada empresa e nas trocas autorizadas.
    prompt: "consent select_account",
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

export function googleClientId(envGet: (name: string) => string | undefined) { return googleText(envGet("NEXT_GOOGLE_CLIENT_ID"), 500); }
export function googleClientSecret(envGet: (name: string) => string | undefined) { return googleText(envGet("NEXT_GOOGLE_CLIENT_SECRET"), 5000); }
export function googleEncryptionSecret(envGet: (name: string) => string | undefined) { return googleText(envGet("NEXTOS_GOOGLE_TOKEN_KEY") || envGet("NEXT_GOOGLE_CLIENT_SECRET"), 5000); }

export function validateGoogleRedirectUri(value: unknown, envGet: (name: string) => string | undefined) {
  const raw = googleText(value, 1500);
  try {
    const parsed = new URL(raw);
    const expectedOrigin = new URL(GOOGLE_OAUTH_REDIRECT_URI).origin;
    const local = ["localhost", "127.0.0.1"].includes(parsed.hostname);
    if ((!local && parsed.protocol !== "https:") || (local && !["http:", "https:"].includes(parsed.protocol))) throw new Error("protocol");
    if (parsed.pathname !== "/oauth/google/callback" || parsed.search || parsed.hash) throw new Error("path");
    if (expectedOrigin && parsed.origin !== new URL(expectedOrigin).origin) throw new Error("origin");
    return parsed.toString();
  } catch {
    throw new GoogleWorkspaceError(400, "URL de retorno do Google inválida.", "GOOGLE_REDIRECT_INVALID");
  }
}

async function tokenRequest(fetchImpl: typeof fetch, params: URLSearchParams) {
  const response = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: params.toString(),
    signal: AbortSignal.timeout(20_000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.access_token) {
    const providerCode = googleText(payload?.error, 120);
    const errorCode = providerCode === "invalid_grant" ? "GOOGLE_REFRESH_REVOKED" : "GOOGLE_TOKEN_EXCHANGE_FAILED";
    throw new GoogleWorkspaceError(response.status || 424, googleText(payload?.error_description || payload?.error, 500) || "Não foi possível obter acesso ao Google.", errorCode);
  }
  return payload;
}

export async function exchangeGoogleCode(fetchImpl: typeof fetch, code: string, redirectUri: string, clientId: string, clientSecret: string) {
  const payload = await tokenRequest(fetchImpl, new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }));
  return { accessToken: googleText(payload.access_token, 5000), refreshToken: googleText(payload.refresh_token, 5000), expiresIn: Number(payload.expires_in) || 3600 };
}

export async function refreshGoogleToken(fetchImpl: typeof fetch, refreshToken: string, clientId: string, clientSecret: string) {
  const payload = await tokenRequest(fetchImpl, new URLSearchParams({ refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret, grant_type: "refresh_token" }));
  return { accessToken: googleText(payload.access_token, 5000), expiresIn: Number(payload.expires_in) || 3600 };
}

export async function googleApiJson(fetchImpl: typeof fetch, url: string, accessToken: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers || {});
  headers.set("authorization", `Bearer ${accessToken}`);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetchImpl(url, { ...init, headers, signal: AbortSignal.timeout(20_000) });
  const payload = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    throw new GoogleWorkspaceError(response.status || 502, googleText(payload?.error?.message, 500) || "O Google recusou a solicitação.", "GOOGLE_API_ERROR");
  }
  return payload;
}

export async function getGoogleProfile(fetchImpl: typeof fetch, accessToken: string) {
  const data = await googleApiJson(fetchImpl, "https://openidconnect.googleapis.com/v1/userinfo", accessToken);
  return { id: googleText(data?.sub, 240), email: googleText(data?.email, 320), name: googleText(data?.name, 320) };
}

export async function activeGoogleConnection(entities: any, empresaId: string) {
  // Erro de leitura não equivale a conta desconectada. O fallback [] anterior
  // gerava GOOGLE_NOT_CONNECTED durante um upload com OAuth ainda ativo.
  let rows: any[];
  try {
    rows = await entities.GoogleConnection.filter({ empresa_id: empresaId }, "-updated_date", 40);
  } catch {
    // Uma repetição curta cobre falhas transitórias sem esconder falhas persistentes.
    await new Promise((resolve) => setTimeout(resolve, 180));
    try {
      rows = await entities.GoogleConnection.filter({ empresa_id: empresaId }, "-updated_date", 40);
    } catch {
      throw new GoogleWorkspaceError(503, "Não foi possível consultar a conexão Google agora. Tente novamente sem desconectar a conta.", "GOOGLE_CONNECTION_LOOKUP_FAILED");
    }
  }
  if (!Array.isArray(rows)) {
    throw new GoogleWorkspaceError(503, "Não foi possível consultar a conexão Google agora. Tente novamente sem desconectar a conta.", "GOOGLE_CONNECTION_LOOKUP_FAILED");
  }
  // Filtrar tenant e arquivamento localmente: nenhuma conexão de outra empresa.
  const owned = rows.filter((row: any) =>
    String(row?.empresa_id || "") === empresaId && row?.arquivado !== true);
  return owned.find((row: any) => row.status === "active") || owned[0] || null;
}

export async function getCompanyGoogleAccess(options: { entities: any; empresaId: string; envGet?: (name: string) => string | undefined; fetchImpl?: typeof fetch; requireService?: "drive" | "calendar" | "tasks" }) {
  const envGet = options.envGet || Deno.env.get;
  const fetchImpl = options.fetchImpl || fetch;
  const connection = await activeGoogleConnection(options.entities, options.empresaId);
  if (!connection) {
    throw new GoogleWorkspaceError(409, "Conecte o Google Workspace desta empresa.", "GOOGLE_NOT_CONNECTED");
  }
  if (connection.status !== "active") {
    const mustReconnect = ["expired", "revoked", "error"].includes(String(connection.status || ""));
    throw new GoogleWorkspaceError(
      409,
      mustReconnect
        ? "A conexão com o Google Workspace expirou ou foi revogada. Reconecte esta empresa em Configurações."
        : "Conecte o Google Workspace desta empresa.",
      "GOOGLE_NOT_CONNECTED",
    );
  }
  const enabledField = options.requireService === "drive" ? "drive_enabled" : options.requireService === "calendar" ? "calendar_enabled" : options.requireService === "tasks" ? "tasks_enabled" : "";
  if (enabledField && connection?.[enabledField] === false) throw new GoogleWorkspaceError(409, `A integração Google ${options.requireService} está desativada para esta empresa.`, "GOOGLE_SERVICE_DISABLED");

  const secret = googleEncryptionSecret(envGet);
  const clientId = googleClientId(envGet);
  const clientSecret = googleClientSecret(envGet);
  let accessToken = await decryptGoogleSecret(googleText(connection.access_token_ciphertext, 6000), googleText(connection.access_token_iv, 600), secret);
  const expiry = Date.parse(googleText(connection.token_expires_at, 100));
  const shouldRefresh = !Number.isFinite(expiry) || expiry < Date.now() + 90_000;
  if (shouldRefresh) {
    try {
      const refreshToken = await decryptGoogleSecret(googleText(connection.refresh_token_ciphertext, 6000), googleText(connection.refresh_token_iv, 600), secret);
      const refreshed = await refreshGoogleToken(fetchImpl, refreshToken, clientId, clientSecret);
      accessToken = refreshed.accessToken;

      // O token renovado já é válido para a requisição atual. Persisti-lo é
      // importante para as próximas chamadas, mas uma falha transitória do
      // armazenamento não pode derrubar uma operação do Drive que já possui
      // autorização Google válida.
      try {
        const encrypted = await encryptGoogleSecret(accessToken, secret);
        await options.entities.GoogleConnection.update(connection.id, {
          access_token_ciphertext: encrypted.ciphertext,
          access_token_iv: encrypted.iv,
          token_expires_at: new Date(Date.now() + refreshed.expiresIn * 1000).toISOString(),
          last_checked_at: new Date().toISOString(),
          error_message: "",
          status: "active",
        });
      } catch {
        // Mantém o token fresco somente em memória nesta requisição.
        // A próxima chamada poderá renovar e tentar persistir novamente.
      }
    } catch (error) {
      const code = error instanceof GoogleWorkspaceError ? error.code : "";
      const requiresReconnect = ["GOOGLE_REFRESH_REVOKED", "GOOGLE_CREDENTIAL_INVALID", "GOOGLE_CREDENTIAL_MISSING"].includes(code);
      await options.entities.GoogleConnection.update(connection.id, {
        status: requiresReconnect ? "expired" : "active",
        last_checked_at: new Date().toISOString(),
        error_message: googleText((error as Error)?.message, 500),
      }).catch(() => undefined);
      throw error;
    }
  }
  return { accessToken, connection };
}
