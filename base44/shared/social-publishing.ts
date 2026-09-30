export class SocialPublishingError extends Error {
  constructor(public status: number, message: string, public code: string, public details?: Record<string, unknown>) {
    super(message);
  }
}

export function safeText(value: unknown, max = 2000) {
  return String(value ?? "").trim().slice(0, max);
}

export function safeUrl(value: unknown) {
  const raw = safeText(value, 5000);
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" ? parsed.toString() : "";
  } catch {
    return "";
  }
}

function bytesToBase64(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes));
}

function base64ToBytes(value: string) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

function base64Url(bytes: Uint8Array) {
  return bytesToBase64(bytes).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function fromBase64Url(value: string) {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  return base64ToBytes(padded);
}

async function sha256Key(secret: string, usage: KeyUsage[]) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, usage);
}

export async function encryptSecret(value: string, secret: string) {
  if (!value || !secret) throw new SocialPublishingError(503, "A criptografia das integracoes sociais nao esta configurada.", "SOCIAL_ENCRYPTION_NOT_CONFIGURED");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await sha256Key(secret, ["encrypt"]);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(value));
  return { ciphertext: bytesToBase64(new Uint8Array(encrypted)), iv: bytesToBase64(iv) };
}

export async function decryptSecret(ciphertext: string, iv: string, secret: string) {
  if (!ciphertext || !iv || !secret) throw new SocialPublishingError(503, "A credencial social nao esta disponivel.", "SOCIAL_CREDENTIAL_MISSING");
  const key = await sha256Key(secret, ["decrypt"]);
  try {
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64ToBytes(iv) }, key, base64ToBytes(ciphertext));
    return new TextDecoder().decode(decrypted);
  } catch {
    throw new SocialPublishingError(424, "A credencial social precisa ser reconectada.", "SOCIAL_CREDENTIAL_INVALID");
  }
}

export function socialSecret(envGet: (name: string) => string | undefined) {
  return safeText(envGet("NEXTOS_SOCIAL_TOKEN_KEY"), 5000);
}

export function legacySocialSecret(envGet: (name: string) => string | undefined) {
  const legacy = safeText(envGet("NEXT_META_APP_SECRET"), 5000);
  const primary = socialSecret(envGet);
  return legacy && legacy !== primary ? legacy : "";
}

export async function decryptSecretWithFallback(ciphertext: string, iv: string, secrets: string[]) {
  const candidates = [...new Set(secrets.map((value) => safeText(value, 5000)).filter(Boolean))];
  if (!candidates.length) throw new SocialPublishingError(503, "A criptografia das integracoes sociais nao esta configurada.", "SOCIAL_ENCRYPTION_NOT_CONFIGURED");
  let lastError: unknown = null;
  for (let index = 0; index < candidates.length; index += 1) {
    try {
      return { value: await decryptSecret(ciphertext, iv, candidates[index]), keyIndex: index };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new SocialPublishingError(424, "A credencial social precisa ser reconectada.", "SOCIAL_CREDENTIAL_INVALID");
}

const DEFAULT_NEXT_META_APP_ID = "2283001002462217";

export function metaAppId(envGet: (name: string) => string | undefined) {
  const configured = safeText(envGet("NEXT_META_APP_ID"), 200);
  if (/^\d+$/.test(configured)) return configured;
  return DEFAULT_NEXT_META_APP_ID;
}

export function metaAppSecret(envGet: (name: string) => string | undefined) {
  return safeText(envGet("NEXT_META_APP_SECRET"), 5000);
}

export function validateMetaRedirectUri(value: unknown, envGet: (name: string) => string | undefined) {
  const raw = safeText(value, 1500);
  try {
    const parsed = new URL(raw);
    const expectedOrigin = "https://nextflowss.com";
    const local = ["localhost", "127.0.0.1"].includes(parsed.hostname);
    if ((!local && parsed.protocol !== "https:") || (local && !["http:", "https:"].includes(parsed.protocol))) throw new Error("protocol");
    if (parsed.pathname !== "/oauth/meta/callback" || parsed.search || parsed.hash) throw new Error("path");
    if (expectedOrigin && parsed.origin !== new URL(expectedOrigin).origin) throw new Error("origin");
    return parsed.toString();
  } catch {
    throw new SocialPublishingError(400, "URL de retorno da Meta invalida.", "META_REDIRECT_INVALID");
  }
}

async function hmac(secret: string, payload: Uint8Array) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, payload));
}

export async function createOauthState(payload: Record<string, unknown>, secret: string) {
  const encoded = base64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = base64Url(await hmac(secret, new TextEncoder().encode(encoded)));
  return `${encoded}.${signature}`;
}

export async function verifyOauthState(value: unknown, secret: string) {
  const state = safeText(value, 5000);
  const [encoded, signature, extra] = state.split(".");
  if (!encoded || !signature || extra) throw new SocialPublishingError(400, "Estado OAuth invalido.", "META_STATE_INVALID");
  const expected = base64Url(await hmac(secret, new TextEncoder().encode(encoded)));
  if (expected !== signature) throw new SocialPublishingError(400, "Estado OAuth invalido.", "META_STATE_INVALID");
  try {
    return JSON.parse(new TextDecoder().decode(fromBase64Url(encoded)));
  } catch {
    throw new SocialPublishingError(400, "Estado OAuth invalido.", "META_STATE_INVALID");
  }
}

export async function graphJson(fetchImpl: typeof fetch, path: string, token: string, init: RequestInit = {}) {
  const url = path.startsWith("http") ? path : `https://graph.facebook.com${path.startsWith("/") ? path : `/${path}`}`;
  const headers = new Headers(init.headers || {});
  headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/x-www-form-urlencoded");
  const response = await fetchImpl(url, { ...init, headers, signal: AbortSignal.timeout(20_000) });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.error) {
    const providerMessage = safeText(payload?.error?.message, 500);
    throw new SocialPublishingError(response.status || 502, providerMessage || "A Meta recusou a solicitacao.", "META_API_ERROR", {
      providerCode: payload?.error?.code,
      providerSubcode: payload?.error?.error_subcode,
    });
  }
  return payload;
}

async function collectGraph(fetchImpl: typeof fetch, firstPath: string, token: string, maxPages = 10) {
  const rows: any[] = [];
  let next: string | null = firstPath;
  for (let index = 0; next && index < maxPages; index += 1) {
    const payload = await graphJson(fetchImpl, next, token);
    if (Array.isArray(payload?.data)) rows.push(...payload.data);
    next = typeof payload?.paging?.next === "string" ? payload.paging.next : null;
  }
  return rows;
}

export type MetaAsset = {
  facebookPageId: string;
  facebookPageName: string;
  instagramUserId: string;
  instagramUsername: string;
  permissions: string[];
  pageToken: string;
};

export async function discoverMetaAssets(fetchImpl: typeof fetch, userToken: string) {
  const me = await graphJson(fetchImpl, "/me?fields=id,name", userToken);
  const fieldSet = "id,name,access_token,tasks,instagram_business_account{id,username},connected_instagram_account{id,username}";
  const pageMap = new Map<string, any>();
  try {
    for (const page of await collectGraph(fetchImpl, `/me/accounts?fields=${encodeURIComponent(fieldSet)}&limit=100`, userToken)) {
      if (page?.id) pageMap.set(String(page.id), page);
    }
  } catch {
    // Business discovery below is the fallback for portfolio/client assets.
  }

  try {
    const businesses = await collectGraph(fetchImpl, "/me/businesses?fields=id,name&limit=100", userToken, 5);
    for (const business of businesses.slice(0, 30)) {
      for (const edge of ["owned_pages", "client_pages"]) {
        try {
          const pages = await collectGraph(fetchImpl, `/${encodeURIComponent(String(business.id))}/${edge}?fields=${encodeURIComponent("id,name,instagram_business_account{id,username},connected_instagram_account{id,username}")}&limit=100`, userToken, 5);
          for (const page of pages) if (page?.id && !pageMap.has(String(page.id))) pageMap.set(String(page.id), page);
        } catch {
          // One inaccessible business must not block the other assets.
        }
      }
    }
  } catch {
    // /me/accounts can be enough when business_management is not available.
  }

  const assets: MetaAsset[] = [];
  for (const page of pageMap.values()) {
    let detail = page;
    let pageToken = safeText(page?.access_token, 5000);
    try {
      const fetched = await graphJson(fetchImpl, `/${encodeURIComponent(String(page.id))}?fields=${encodeURIComponent(fieldSet)}`, userToken);
      detail = { ...page, ...fetched };
      pageToken = safeText(fetched?.access_token || pageToken, 5000);
    } catch {
      // Preserve data already returned by discovery.
    }
    if (!pageToken) continue;
    const ig = detail?.instagram_business_account || detail?.connected_instagram_account || {};
    assets.push({
      facebookPageId: safeText(detail.id, 200),
      facebookPageName: safeText(detail.name, 300),
      instagramUserId: safeText(ig.id, 200),
      instagramUsername: safeText(ig.username, 300),
      permissions: Array.isArray(detail.tasks) ? detail.tasks.map((item: unknown) => safeText(item, 100)).filter(Boolean) : [],
      pageToken,
    });
  }
  return { user: { id: safeText(me?.id, 200), name: safeText(me?.name, 300) }, assets };
}

export async function exchangeMetaCode(fetchImpl: typeof fetch, code: string, redirectUri: string, appId: string, appSecret: string) {
  const params = new URLSearchParams({ client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code });
  const short = await fetchImpl(`https://graph.facebook.com/oauth/access_token?${params}`, { signal: AbortSignal.timeout(20_000) });
  const shortPayload = await short.json().catch(() => null);
  if (!short.ok || !shortPayload?.access_token) {
    const metaMessage = safeText(shortPayload?.error?.message, 500);
    const message = /validating client secret|client secret/i.test(metaMessage)
      ? `O NEXT_META_APP_SECRET nao corresponde ao App ID ${appId}. Atualize o segredo no Base44 com a Chave Secreta do app Next OS na Meta.`
      : metaMessage || "Nao foi possivel concluir a autorizacao da Meta.";
    throw new SocialPublishingError(424, message, "META_CODE_EXCHANGE_FAILED");
  }

  const longParams = new URLSearchParams({ grant_type: "fb_exchange_token", client_id: appId, client_secret: appSecret, fb_exchange_token: shortPayload.access_token });
  const long = await fetchImpl(`https://graph.facebook.com/oauth/access_token?${longParams}`, { signal: AbortSignal.timeout(20_000) });
  const longPayload = await long.json().catch(() => null);
  const accessToken = safeText(long.ok && longPayload?.access_token ? longPayload.access_token : shortPayload.access_token, 5000);
  const expiresIn = Number(long.ok ? longPayload?.expires_in : shortPayload?.expires_in) || 0;
  return { accessToken, expiresIn };
}

function formBody(values: Record<string, unknown>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== null && String(value) !== "") params.set(key, String(value));
  }
  return params.toString();
}

export async function publishFacebook(fetchImpl: typeof fetch, channel: any, publication: any, pageToken: string) {
  const pageId = safeText(channel.facebook_page_id, 200);
  if (!pageId) throw new SocialPublishingError(409, "Pagina do Facebook nao configurada.", "FACEBOOK_PAGE_MISSING");
  if (publication.facebook_post_id) return safeText(publication.facebook_post_id, 300);
  const isVideo = publication.media_type === "video";
  const path = `/${encodeURIComponent(pageId)}/${isVideo ? "videos" : "photos"}`;
  const body = isVideo
    ? formBody({ file_url: publication.media_url, description: publication.caption })
    : formBody({ url: publication.media_url, caption: publication.caption, published: true });
  const result = await graphJson(fetchImpl, path, pageToken, { method: "POST", body });
  return safeText(result?.post_id || result?.id, 300);
}

export async function publishInstagram(fetchImpl: typeof fetch, channel: any, publication: any, pageToken: string) {
  const igUserId = safeText(channel.instagram_user_id, 200);
  if (!igUserId) throw new SocialPublishingError(409, "Instagram profissional nao vinculado a esta Pagina.", "INSTAGRAM_ACCOUNT_MISSING");
  if (publication.instagram_media_id) return { status: "published", mediaId: safeText(publication.instagram_media_id, 300), creationId: safeText(publication.instagram_creation_id, 300) };

  let creationId = safeText(publication.instagram_creation_id, 300);
  if (!creationId) {
    const isVideo = publication.media_type === "video";
    const createBody = isVideo
      ? formBody({ media_type: "REELS", video_url: publication.media_url, caption: publication.caption })
      : formBody({ image_url: publication.media_url, caption: publication.caption });
    const created = await graphJson(fetchImpl, `/${encodeURIComponent(igUserId)}/media`, pageToken, { method: "POST", body: createBody });
    creationId = safeText(created?.id, 300);
    if (!creationId) throw new SocialPublishingError(502, "A Meta nao confirmou o container do Instagram.", "INSTAGRAM_CONTAINER_MISSING");
  }

  if (publication.media_type === "video") {
    const statusPayload = await graphJson(fetchImpl, `/${encodeURIComponent(creationId)}?fields=status_code,status`, pageToken);
    const statusCode = safeText(statusPayload?.status_code || statusPayload?.status, 80).toUpperCase();
    if (["ERROR", "EXPIRED"].includes(statusCode)) throw new SocialPublishingError(502, "O Instagram nao conseguiu processar o video.", "INSTAGRAM_MEDIA_PROCESSING_FAILED");
    if (!["FINISHED", "PUBLISHED"].includes(statusCode)) return { status: "processing", creationId, mediaId: "" };
  }

  const published = await graphJson(fetchImpl, `/${encodeURIComponent(igUserId)}/media_publish`, pageToken, { method: "POST", body: formBody({ creation_id: creationId }) });
  const mediaId = safeText(published?.id, 300);
  if (!mediaId) throw new SocialPublishingError(502, "A Meta nao confirmou a publicacao do Instagram.", "INSTAGRAM_PUBLISH_CONFIRMATION_MISSING");
  return { status: "published", creationId, mediaId };
}

export function fortalezaParts(value: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Fortaleza", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(value);
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { date: `${map.year}-${map.month}-${map.day}`, time: `${map.hour}:${map.minute}` };
}
