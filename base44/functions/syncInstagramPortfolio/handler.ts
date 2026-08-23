import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canAccessModule, normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";

const MEDIA_FIELDS = "id,caption,media_type,media_url,permalink,thumbnail_url,timestamp,username,media_product_type,like_count,comments_count";
const STABLE_MEDIA_FIELDS = "id,caption,media_type,media_url,permalink,thumbnail_url,timestamp,username,media_product_type";
const INSIGHT_METRICS = ["views", "reach", "saved", "shares", "total_interactions"];
const NEXT_FLOWSS_FACEBOOK_PAGE_ID = "102754401928797";
const NEXT_META_APP_ID = "1384767436954840";

export type GraphContext = {
  mode: "next_meta_app" | "facebook_pages" | "instagram_login";
  host: "https://graph.facebook.com" | "https://graph.instagram.com";
  token: string;
  igUserId?: string;
  username?: string;
  pageId?: string;
  pageName?: string;
  oembedToken?: string;
};

export type SyncInstagramPortfolioDependencies = {
  createClient: (request: Request) => any;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  envGet?: (name: string) => string | undefined;
};

const defaultDependencies: SyncInstagramPortfolioDependencies = { createClient: createClientFromRequest };

class InstagramPortfolioError extends Error {
  details?: Record<string, unknown>;
  constructor(public status: number, message: string, public code: string, details?: Record<string, unknown>) {
    super(message);
    this.details = details;
  }
}

function jsonError(error: InstagramPortfolioError) {
  return Response.json({ error: error.message, code: error.code, details: error.details }, { status: error.status });
}

function asNumber(value: unknown) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function mediaType(value: unknown) {
  const normalized = String(value || "").toUpperCase();
  if (normalized === "IMAGE") return "imagem";
  if (normalized === "VIDEO") return "video";
  if (normalized === "CAROUSEL_ALBUM") return "carrossel";
  return "outro";
}

function inferFormat(media: any) {
  return String(media?.media_product_type || "").toUpperCase() === "REELS" ? "9:16" : "auto";
}

function portfolioScore(metrics: Record<string, number>) {
  return Math.round((metrics.views * 0.02) + (metrics.reach * 0.04) + metrics.likes + (metrics.comments * 3) + (metrics.saved * 4) + (metrics.shares * 5));
}

export async function graphJson(fetchImpl: typeof fetch, url: string, token: string) {
  const response = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12_000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload?.error?.message || "Instagram indisponível no momento.";
    const type = payload?.error?.type || "";
    const providerCode = payload?.error?.code;
    throw new InstagramPortfolioError(
      response.status || 502,
      message,
      "INSTAGRAM_API_ERROR",
      { providerType: type, providerCode, url: url.replace(/access_token=[^&]+/g, "access_token=***") },
    );
  }
  return payload;
}

async function collectPages(fetchImpl: typeof fetch, firstUrl: string, token: string, maxPages = 20) {
  const rows: any[] = [];
  let nextUrl: string | null = firstUrl;
  let pages = 0;
  while (nextUrl && pages < maxPages) {
    const payload = await graphJson(fetchImpl, nextUrl, token);
    if (Array.isArray(payload?.data)) rows.push(...payload.data);
    nextUrl = typeof payload?.paging?.next === "string" ? payload.paging.next : null;
    pages += 1;
  }
  return rows;
}

async function resolveNextMetaAppContext(
  fetchImpl: typeof fetch,
  envGet: (name: string) => string | undefined,
  desiredUsername = "nextflowss",
): Promise<GraphContext | null> {
  const token = String(envGet("NEXT_META_INSTAGRAM_TOKEN") || "").trim();
  if (!token) return null;

  let profile: any;
  try {
    profile = await graphJson(
      fetchImpl,
      "https://graph.instagram.com/me?fields=user_id,username",
      token,
    );
  } catch (caught) {
    throw new InstagramPortfolioError(
      424,
      "O token do Meta App da Next foi configurado, mas a Meta recusou sua validação.",
      "NEXT_META_APP_TOKEN_INVALID",
      { reason: caught instanceof Error ? caught.message : "Token inválido ou expirado." },
    );
  }

  const profileData = Array.isArray(profile?.data) ? profile.data[0] : profile;
  const username = String(profileData?.username || "").trim();
  if (username && username.toLowerCase() !== desiredUsername.toLowerCase()) {
    throw new InstagramPortfolioError(
      409,
      `O token configurado pertence a @${username}, não a @${desiredUsername}.`,
      "NEXT_META_APP_ACCOUNT_MISMATCH",
    );
  }

  return {
    mode: "next_meta_app",
    host: "https://graph.instagram.com",
    token,
    igUserId: String(profileData?.user_id || profileData?.id || "").trim() || undefined,
    username: username || desiredUsername,
  };
}

async function resolveFacebookPagesContext(
  base44: any,
  fetchImpl: typeof fetch,
  desiredUsername = "nextflowss",
  explicitToken = "",
  connectionMode: "facebook_pages" | "next_meta_app" = "facebook_pages",
): Promise<GraphContext | null> {
  let connectorToken = String(explicitToken || "").trim();
  if (!connectorToken) {
    const connection = await base44.asServiceRole.connectors.getConnection("facebook_pages").catch(() => null);
    connectorToken = String(connection?.accessToken || "").trim();
  }
  if (!connectorToken) return null;

  const discoveryErrors: string[] = [];
  const pages: any[] = [];
  const fields = "id,name,access_token,tasks,instagram_business_account,connected_instagram_account";
  const pageFields = "id,name,instagram_business_account,connected_instagram_account";

  // Shared Facebook connectors can expose either a Facebook User token or a Page token.
  // First try the documented /me/accounts flow for User tokens.
  try {
    const accountsUrl = `https://graph.facebook.com/me/accounts?fields=${encodeURIComponent(fields)}&limit=100`;
    pages.push(...await collectPages(fetchImpl, accountsUrl, connectorToken));
  } catch (caught) {
    discoveryErrors.push(caught instanceof Error ? `/me/accounts: ${caught.message}` : "/me/accounts indisponível");
  }

  // Usuários com acesso via Portfólio Empresarial podem não receber nada em
  // /me/accounts. Com business_management, descubra as Páginas pelo negócio.
  if (!pages.length) {
    try {
      const businesses = await collectPages(
        fetchImpl,
        "https://graph.facebook.com/me/businesses?fields=id,name&limit=100",
        connectorToken,
        5,
      );
      const pageRequests = businesses.slice(0, 20).flatMap((business) => (
        ["owned_pages", "client_pages"].map(async (edge) => {
          const businessId = String(business?.id || "").trim();
          if (!businessId) return [];
          try {
            return await collectPages(
              fetchImpl,
              `https://graph.facebook.com/${encodeURIComponent(businessId)}/${edge}?fields=${encodeURIComponent(pageFields)}&limit=100`,
              connectorToken,
              5,
            );
          } catch (caught) {
            const businessName = String(business?.name || businessId);
            discoveryErrors.push(caught instanceof Error
              ? `Negócio ${businessName} /${edge}: ${caught.message}`
              : `Negócio ${businessName} /${edge}: indisponível`);
            return [];
          }
        })
      ));
      const businessPageGroups = await Promise.all(pageRequests);
      for (const group of businessPageGroups) pages.push(...group);
    } catch (caught) {
      discoveryErrors.push(caught instanceof Error ? `/me/businesses: ${caught.message}` : "/me/businesses indisponível");
    }
  }

  // Fallback restrito à Página pública conhecida da empresa. O resultado só é
  // aceito quando a Meta confirma o nome Next Flowss.
  if (!pages.length) {
    try {
      const directPage = await graphJson(
        fetchImpl,
        `https://graph.facebook.com/${NEXT_FLOWSS_FACEBOOK_PAGE_ID}?fields=${encodeURIComponent(pageFields)}`,
        connectorToken,
      );
      const normalizedName = String(directPage?.name || "").trim().toLowerCase();
      if (directPage?.id && normalizedName === "next flowss") {
        pages.push(directPage);
      } else {
        discoveryErrors.push(`Página direta ${NEXT_FLOWSS_FACEBOOK_PAGE_ID}: identidade não confirmada.`);
      }
    } catch (caught) {
      discoveryErrors.push(caught instanceof Error
        ? `Página direta ${NEXT_FLOWSS_FACEBOOK_PAGE_ID}: ${caught.message}`
        : `Página direta ${NEXT_FLOWSS_FACEBOOK_PAGE_ID}: indisponível`);
    }
  }

  // If the connector already returned a Page Access Token, /me is the Page itself.
  // Probe it directly so we do not incorrectly fall back to Instagram Login.
  if (!pages.length) {
    try {
      const me = await graphJson(fetchImpl, `https://graph.facebook.com/me?fields=${encodeURIComponent(pageFields)}`, connectorToken);
      if (me?.id) pages.push(me);
    } catch (caught) {
      discoveryErrors.push(caught instanceof Error ? `/me: ${caught.message}` : "/me indisponível");
    }
  }

  const candidates: GraphContext[] = [];
  for (const page of pages) {
    const linkedInstagram = page?.instagram_business_account || page?.connected_instagram_account;
    let igUserId = String(linkedInstagram?.id || "").trim();
    let pageToken = String(page?.access_token || connectorToken).trim();

    // Some /me/accounts responses omit nested Instagram data. Re-query the Page explicitly.
    if (!igUserId && page?.id) {
      try {
        const pageDetail = await graphJson(
          fetchImpl,
          `https://graph.facebook.com/${encodeURIComponent(String(page.id))}?fields=${encodeURIComponent(pageFields)}`,
          pageToken,
        );
        const directInstagram = pageDetail?.instagram_business_account || pageDetail?.connected_instagram_account;
        igUserId = String(directInstagram?.id || "").trim();
        pageToken = String(pageDetail?.access_token || pageToken).trim();
      } catch (caught) {
        discoveryErrors.push(caught instanceof Error ? `Página ${page.id}: ${caught.message}` : `Página ${page.id}: indisponível`);
      }
    }

    if (!igUserId) continue;
    let username = "";
    try {
      const igPayload = await graphJson(fetchImpl, `https://graph.facebook.com/${encodeURIComponent(igUserId)}?fields=id,username`, pageToken);
      username = String(igPayload?.username || "").trim();
    } catch (caught) {
      discoveryErrors.push(caught instanceof Error ? `Instagram ${igUserId}: ${caught.message}` : `Instagram ${igUserId}: metadados indisponíveis`);
    }

    candidates.push({
      mode: connectionMode,
      host: "https://graph.facebook.com",
      token: pageToken,
      igUserId,
      username,
      pageId: String(page?.id || ""),
      pageName: String(page?.name || ""),
    });
  }

  if (!candidates.length) {
    const tokenFailure = discoveryErrors.find((message) => /access token|token expirado|session has expired|oauth/i.test(message));
    if (tokenFailure) {
      const isOwnedApp = connectionMode === "next_meta_app";
      throw new InstagramPortfolioError(
        424,
        isOwnedApp
          ? "O token NEXT_META_FACEBOOK_TOKEN expirou ou foi revogado. Gere um novo token na Meta e atualize o segredo no Base44."
          : "A autorização do Facebook Pages expirou ou foi revogada. Reconecte o Facebook Pages.",
        isOwnedApp ? "NEXT_META_APP_TOKEN_EXPIRED" : "FACEBOOK_PAGES_TOKEN_EXPIRED",
        { discoveryErrors },
      );
    }

    throw new InstagramPortfolioError(
      409,
      connectionMode === "next_meta_app"
        ? "O Meta App da Next acessou o Facebook, mas a Página Next Flowss não expôs a conta profissional do Instagram."
        : "Facebook Pages está conectado, mas nenhuma Página acessível está vinculada a uma conta profissional do Instagram.",
      "INSTAGRAM_PAGE_LINK_MISSING",
      {
        discoveryErrors,
        visiblePages: pages.map((page) => ({
          id: String(page?.id || ""),
          name: String(page?.name || ""),
          tasks: Array.isArray(page?.tasks) ? page.tasks : [],
          hasInstagramBusinessAccount: Boolean(page?.instagram_business_account?.id),
          hasConnectedInstagramAccount: Boolean(page?.connected_instagram_account?.id),
        })),
      },
    );
  }

  return candidates.find((item) => item.username.toLowerCase() === desiredUsername.toLowerCase()) || candidates[0];
}

async function resolveInstagramLoginContext(base44: any): Promise<GraphContext | null> {
  const connection = await base44.asServiceRole.connectors.getConnection("instagram").catch(() => null);
  const token = String(connection?.accessToken || "").trim();
  if (!token) return null;
  return {
    mode: "instagram_login",
    host: "https://graph.instagram.com",
    token,
  };
}

export async function resolveGraphContext(
  base44: any,
  fetchImpl: typeof fetch,
  envGet: (name: string) => string | undefined,
): Promise<{ context: GraphContext; fallbacks: string[] }> {
  const fallbacks: string[] = [];
  const ownedFacebookToken = String(envGet("NEXT_META_FACEBOOK_TOKEN") || "").trim();
  if (ownedFacebookToken) {
    const ownedFacebook = await resolveFacebookPagesContext(
      base44,
      fetchImpl,
      "nextflowss",
      ownedFacebookToken,
      "next_meta_app",
    );
    if (ownedFacebook) return { context: ownedFacebook, fallbacks };
    throw new InstagramPortfolioError(
      424,
      "O token do Meta App da Next não expôs a Página vinculada ao Instagram.",
      "NEXT_META_APP_PAGE_UNAVAILABLE",
    );
  }

  const ownedApp = await resolveNextMetaAppContext(fetchImpl, envGet);
  if (ownedApp) return { context: ownedApp, fallbacks };
  try {
    const facebook = await resolveFacebookPagesContext(base44, fetchImpl);
    if (facebook) return { context: facebook, fallbacks };
  } catch (caught) {
    const reason = caught instanceof Error
      ? caught.message
      : "Não foi possível resolver a Página do Facebook vinculada ao Instagram.";
    const diagnostic = caught instanceof InstagramPortfolioError && caught.details
      ? ` Diagnóstico: ${JSON.stringify(caught.details)}`
      : "";
    fallbacks.push(`Facebook Pages indisponível para Insights: ${reason}${diagnostic} Usando Instagram Login como fonte secundária.`);
  }

  if (fallbacks.length === 0) {
    fallbacks.push("Facebook Pages não conectado; usando Instagram Login como fonte secundária.");
  }
  const instagram = await resolveInstagramLoginContext(base44);
  if (instagram) return { context: instagram, fallbacks };
  throw new InstagramPortfolioError(409, "Conecte Instagram Business ou Facebook Pages antes de sincronizar.", "INSTAGRAM_NOT_CONNECTED", { fallbacks });
}

async function readInsights(fetchImpl: typeof fetch, mediaId: string, context: GraphContext, retryCritical = true) {
  const metrics: Record<string, number> = {
    views: 0, reach: 0, likes: 0, comments: 0, saved: 0, shares: 0, total_interactions: 0,
  };
  const raw: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  const available: Record<string, boolean> = {};

  const applyPayload = (payload: any, requestedMetrics: string[]) => {
    const items = Array.isArray(payload?.data) ? payload.data : [];
    for (const metric of requestedMetrics) {
      const item = items.find((entry: any) => String(entry?.name || "") === metric) || null;
      const value = item?.values?.[0]?.value ?? item?.total_value?.value;
      raw[metric] = item;
      if (item && value !== undefined && value !== null) {
        metrics[metric] = asNumber(value);
        available[metric] = true;
        delete errors[metric];
      } else {
        available[metric] = false;
        errors[metric] = "A Meta não retornou dado para esta métrica.";
      }
    }
  };

  try {
    const metricParam = INSIGHT_METRICS.join(",");
    const url = `${context.host}/${encodeURIComponent(mediaId)}/insights?metric=${encodeURIComponent(metricParam)}`;
    applyPayload(await graphJson(fetchImpl, url, context.token), INSIGHT_METRICS);
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : "Métricas indisponíveis";
    for (const metric of INSIGHT_METRICS) {
      available[metric] = false;
      errors[metric] = message;
    }
  }

  // A Meta pode rejeitar o lote inteiro por causa de uma única métrica.
  // Repetir somente as indisponíveis, uma a uma, preserva Views ou Reach
  // quando apenas uma delas não é autorizada para a mídia.
  for (const metric of (retryCritical ? ["views", "reach"] : []).filter((item) => available[item] !== true)) {
    try {
      const url = `${context.host}/${encodeURIComponent(mediaId)}/insights?metric=${encodeURIComponent(metric)}`;
      applyPayload(await graphJson(fetchImpl, url, context.token), [metric]);
    } catch (caught) {
      available[metric] = false;
      errors[metric] = caught instanceof Error ? caught.message : "Métrica indisponível";
    }
  }

  return { metrics, raw, errors, available };
}

function extensionFromContentType(contentType: string, fallback: string) {
  const normalized = String(contentType || "").toLowerCase();
  if (normalized.includes("video/mp4")) return ".mp4";
  if (normalized.includes("video/webm")) return ".webm";
  if (normalized.includes("image/jpeg")) return ".jpg";
  if (normalized.includes("image/png")) return ".png";
  if (normalized.includes("image/webp")) return ".webp";
  return fallback;
}

async function uploadRemotePortfolioFile(base44: any, fetchImpl: typeof fetch, url: string, filenameBase: string, fallbackExtension: string) {
  const source = String(url || "").trim();
  if (!source) return "";
  const response = await fetchImpl(source, {
    headers: { accept: fallbackExtension === ".mp4" ? "video/*,*/*;q=0.8" : "image/*,*/*;q=0.8" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Falha ao baixar mídia (${response.status}).`);
  const blob = await response.blob();
  if (!blob.size) throw new Error("Mídia vazia.");
  const contentType = response.headers.get("content-type") || blob.type || "application/octet-stream";
  const extension = extensionFromContentType(contentType, fallbackExtension);
  const file = new File([blob], `${filenameBase}${extension}`, { type: contentType });
  const uploaded = await base44.integrations.Core.UploadFile({ file });
  return String(uploaded?.file_url || "").trim();
}

async function persistStablePortfolioMedia(base44: any, fetchImpl: typeof fetch, record: Record<string, unknown>, synchronizedAt: string) {
  if (String(record.origem || "") !== "instagram" || String(record.tipo_midia || "") !== "video") return record;
  const mediaId = String(record.instagram_media_id || "portfolio").replace(/[^a-zA-Z0-9_-]/g, "-");
  const stable: Record<string, unknown> = {};
  try {
    const storedVideo = await uploadRemotePortfolioFile(base44, fetchImpl, String(record.media_url || ""), `portfolio-${mediaId}`, ".mp4");
    if (storedVideo) stable.media_storage_url = storedVideo;
  } catch {
    // Mantém a URL da Meta como fallback; a próxima sincronização tenta novamente.
  }
  try {
    const storedThumb = await uploadRemotePortfolioFile(base44, fetchImpl, String(record.thumbnail_url || ""), `portfolio-${mediaId}-thumb`, ".jpg");
    if (storedThumb) stable.thumbnail_storage_url = storedThumb;
  } catch {
    // A ausência de thumbnail estável não impede o vídeo.
  }
  if (Object.keys(stable).length) stable.storage_synced_em = synchronizedAt;
  return { ...record, ...stable };
}

async function upsertMedia(entities: any, record: Record<string, unknown>, empresaId: string) {
  const scopedRecord = { ...record, empresa_id: empresaId };
  const mediaId = String(scopedRecord.instagram_media_id || "");
  const existing = await entities.MidiaPortfolio.filter({ instagram_media_id: mediaId, empresa_id: empresaId }, "-updated_date", 2);
  const current = Array.isArray(existing) ? existing[0] : null;
  if (current?.id) {
    const preserved: Record<string, unknown> = {
      trabalho_id: current.trabalho_id,
      cliente_id: current.cliente_id,
      formato: current.formato || record.formato,
      visivel_no_site: current.visivel_no_site === true,
      destaque: current.destaque === true,
      ordem_exibicao: Number(current.ordem_exibicao || 0),
      tipo_vinculo: current.tipo_vinculo === "colaboracao" ? "colaboracao" : record.tipo_vinculo,
      metricas_origem: current.tipo_vinculo === "colaboracao" ? current.metricas_origem : record.metricas_origem,
      autor_original: current.autor_original || record.autor_original,
    };

    if (current.tipo_vinculo === "colaboracao") {
      let diagnostics: any = {};
      try { diagnostics = JSON.parse(String(current.metricas_json || "{}")); } catch { diagnostics = {}; }
      const preserveAllManual = current.metricas_origem === "publico_validado" || current.metricas_origem === "manual";
      const manual = diagnostics?.manual || {};
      for (const metric of ["views", "reach", "likes", "comments", "saved", "shares"]) {
        if (preserveAllManual || manual[metric] === true) preserved[metric] = Math.max(0, asNumber(current[metric]));
      }
      if (preserveAllManual || Object.values(manual).some((value) => value === true)) {
        const merged = { ...record, ...preserved } as any;
        preserved.total_interactions = asNumber(merged.likes) + asNumber(merged.comments) + asNumber(merged.saved) + asNumber(merged.shares);
        preserved.score_portfolio = portfolioScore({
          views: asNumber(merged.views),
          reach: asNumber(merged.reach),
          likes: asNumber(merged.likes),
          comments: asNumber(merged.comments),
          saved: asNumber(merged.saved),
          shares: asNumber(merged.shares),
        });
        preserved.metricas_json = current.metricas_json;
      }
    }

    return entities.MidiaPortfolio.update(current.id, { ...scopedRecord, ...preserved });
  }
  return entities.MidiaPortfolio.create(scopedRecord);
}

async function collectMedia(fetchImpl: typeof fetch, context: GraphContext) {
  const owner = context.host === "https://graph.facebook.com" ? context.igUserId : "me";
  if (!owner) throw new InstagramPortfolioError(409, "Conta profissional do Instagram não encontrada na Página conectada.", "INSTAGRAM_ACCOUNT_NOT_LINKED");

  async function run(edge: "media" | "tags", fields: string) {
    const rows: any[] = [];
    let nextUrl: string | null = `${context.host}/${encodeURIComponent(owner)}/${edge}?fields=${encodeURIComponent(fields)}&limit=100`;
    let pages = 0;
    while (nextUrl && pages < 20) {
      const payload = await graphJson(fetchImpl, nextUrl, context.token);
      if (Array.isArray(payload?.data)) rows.push(...payload.data);
      nextUrl = typeof payload?.paging?.next === "string" ? payload.paging.next : null;
      pages += 1;
    }
    return rows;
  }

  let owned: any[];
  try { owned = await run("media", MEDIA_FIELDS); } catch { owned = await run("media", STABLE_MEDIA_FIELDS); }

  // Facebook Login exposes media where the professional account was tagged.
  // This is the closest official automatic source for collaboration candidates.
  // It does not guarantee every Instagram Collab post, so manual permalink remains a fallback.
  let tagged: any[] = [];
  if (context.host === "https://graph.facebook.com") {
    try { tagged = await run("tags", MEDIA_FIELDS); }
    catch {
      try { tagged = await run("tags", STABLE_MEDIA_FIELDS); } catch { tagged = []; }
    }
  }

  return { owned, tagged };
}


function normalizeInstagramPermalink(value: unknown) {
  try {
    const parsed = new URL(String(value || "").trim());
    if (!/(^|\.)instagram\.com$/i.test(parsed.hostname)) return "";
    const match = parsed.pathname.match(/^\/(reel|p|tv)\/([^/]+)/i);
    if (!match) return "";
    return `https://www.instagram.com/${match[1].toLowerCase()}/${match[2]}/`;
  } catch {
    return "";
  }
}

function instagramPermalinkKey(value: unknown) {
  const normalized = normalizeInstagramPermalink(value);
  const match = normalized.match(/^https:\/\/www\.instagram\.com\/(?:reel|p|tv)\/([^/]+)/i);
  return String(match?.[1] || "").toLowerCase();
}

function cleanInstagramUsername(value: unknown) {
  const username = String(value || "").trim().replace(/^@/, "");
  return /^[a-z0-9._]+$/i.test(username) ? username : "";
}

async function readInstagramOEmbed(fetchImpl: typeof fetch, context: GraphContext, permalink: string) {
  const tokens = [...new Set([context.oembedToken, context.token].filter(Boolean))];
  for (const token of tokens) {
    try {
      const payload = await graphJson(
        fetchImpl,
        `https://graph.facebook.com/v26.0/instagram_oembed?url=${encodeURIComponent(permalink)}&omitscript=true`,
        String(token),
      );
      if (payload?.thumbnail_url || payload?.media_id || payload?.title || payload?.author_name) {
        return payload;
      }
    } catch {
      // Some Meta apps authorize oEmbed with the user token while others require the app token.
    }
  }
  return null;
}

async function discoverProfessionalMedia(
  fetchImpl: typeof fetch,
  context: GraphContext,
  username: string,
  permalink: string,
) {
  if (context.host !== "https://graph.facebook.com" || !context.igUserId || !username) return null;
  const key = instagramPermalinkKey(permalink);
  async function run(fields: string) {
    const expression = `business_discovery.username(${username}){username,media.limit(100){${fields}}}`;
    const payload = await graphJson(
      fetchImpl,
      `${context.host}/${encodeURIComponent(context.igUserId || "")}?fields=${encodeURIComponent(expression)}`,
      context.token,
    );
    const rows = payload?.business_discovery?.media?.data;
    return Array.isArray(rows) ? rows : [];
  }
  try {
    const rows = await run(MEDIA_FIELDS);
    return rows.find((item: any) => instagramPermalinkKey(item?.permalink) === key) || null;
  } catch {
    try {
      const rows = await run(STABLE_MEDIA_FIELDS);
      return rows.find((item: any) => instagramPermalinkKey(item?.permalink) === key) || null;
    } catch {
      return null;
    }
  }
}

async function importCollaboration(
  fetchImpl: typeof fetch,
  context: GraphContext,
  entities: any,
  empresaId: string,
  input: any,
  collected: { owned: any[]; tagged: any[] },
  synchronizedAt: string,
  persist = true,
) {
  const permalink = normalizeInstagramPermalink(input?.permalink);
  if (!permalink) {
    throw new InstagramPortfolioError(400, "Informe um link válido de publicação do Instagram.", "INVALID_INSTAGRAM_PERMALINK");
  }
  const key = instagramPermalinkKey(permalink);
  const existingRows = await entities.MidiaPortfolio
    .filter({ permalink, empresa_id: empresaId }, "-updated_date", 1)
    .catch(() => []);
  const existingMedia = Array.isArray(existingRows) ? existingRows[0] : null;
  const ownedMatch = collected.owned.find((item: any) => instagramPermalinkKey(item?.permalink) === key);
  if (ownedMatch || existingMedia?.tipo_vinculo === "proprio") {
    throw new InstagramPortfolioError(409, "Essa publicação já foi sincronizada como conteúdo próprio da Next.", "COLLABORATION_IS_OWN_MEDIA");
  }

  const attempts: string[] = [];
  let media = collected.tagged.find((item: any) => instagramPermalinkKey(item?.permalink) === key) || null;
  if (media) attempts.push("instagram_tags");

  const inputAuthor = cleanInstagramUsername(input?.autor_original || input?.username || "");
  if (!media && inputAuthor) {
    media = await discoverProfessionalMedia(fetchImpl, context, inputAuthor, permalink);
    if (media) attempts.push("business_discovery");
  }

  const oembed = media ? null : await readInstagramOEmbed(fetchImpl, context, permalink);
  if (oembed) attempts.push("instagram_oembed");

  if (!media && oembed?.media_id && context.host === "https://graph.facebook.com") {
    try {
      media = await graphJson(
        fetchImpl,
        `${context.host}/${encodeURIComponent(String(oembed.media_id))}?fields=${encodeURIComponent(MEDIA_FIELDS)}`,
        context.token,
      );
      attempts.push("instagram_media");
    } catch {
      media = null;
    }
  }

  const author = cleanInstagramUsername(
    media?.username || inputAuthor || oembed?.author_name || "",
  );
  if (!media && author && author !== inputAuthor) {
    media = await discoverProfessionalMedia(fetchImpl, context, author, permalink);
    if (media) attempts.push("business_discovery");
  }

  const insightResult = media?.id
    ? await readInsights(fetchImpl, String(media.id), context, false)
    : {
        metrics: { views: 0, reach: 0, likes: 0, comments: 0, saved: 0, shares: 0, total_interactions: 0 },
        raw: {},
        errors: {},
        available: { views: false, reach: false, saved: false, shares: false, total_interactions: false },
      };

  const manualMetrics = {
    views: Math.max(0, asNumber(input?.views)),
    reach: Math.max(0, asNumber(input?.reach)),
    likes: Math.max(0, asNumber(input?.likes)),
    comments: Math.max(0, asNumber(input?.comments)),
    saved: Math.max(0, asNumber(input?.saved)),
    shares: Math.max(0, asNumber(input?.shares)),
  };
  const metrics = { ...insightResult.metrics };
  metrics.views = Math.max(metrics.views, manualMetrics.views);
  metrics.reach = Math.max(metrics.reach, manualMetrics.reach);
  metrics.likes = Math.max(metrics.likes, asNumber(media?.like_count), manualMetrics.likes);
  metrics.comments = Math.max(metrics.comments, asNumber(media?.comments_count), manualMetrics.comments);
  metrics.saved = Math.max(metrics.saved, manualMetrics.saved);
  metrics.shares = Math.max(metrics.shares, manualMetrics.shares);
  if (!insightResult.available.total_interactions) {
    metrics.total_interactions = metrics.likes + metrics.comments + metrics.saved + metrics.shares;
  }

  const available = {
    ...insightResult.available,
    views: insightResult.available.views === true || manualMetrics.views > 0,
    reach: insightResult.available.reach === true || manualMetrics.reach > 0,
    likes: media?.like_count !== undefined || manualMetrics.likes > 0,
    comments: media?.comments_count !== undefined || manualMetrics.comments > 0,
    saved: insightResult.available.saved === true || manualMetrics.saved > 0,
    shares: insightResult.available.shares === true || manualMetrics.shares > 0,
    total_interactions: insightResult.available.total_interactions === true || metrics.total_interactions > 0,
  };
  const hasPrivateInsights = insightResult.available.views === true
    || insightResult.available.reach === true
    || insightResult.available.saved === true
    || insightResult.available.shares === true;
  const hasPublicData = Boolean(media || oembed || available.likes || available.comments || available.views);
  const metricSource = hasPrivateInsights
    ? "instagram_insights"
    : media || oembed
      ? "instagram_public"
      : hasPublicData
        ? "publico_validado"
        : "indisponivel";
  const mediaId = String(media?.id || oembed?.media_id || `collab:${key}`);
  const resolvedAuthor = cleanInstagramUsername(media?.username || author || oembed?.author_name || "");
  let suppliedDiagnostics: any = {};
  try { suppliedDiagnostics = JSON.parse(String(input?.metricas_json || "{}")); } catch { suppliedDiagnostics = {}; }
  const record = {
    origem: "instagram",
    tipo_vinculo: "colaboracao",
    metricas_origem: metricSource,
    autor_original: resolvedAuthor ? `@${resolvedAuthor}` : String(input?.autor_original || "").trim(),
    instagram_media_id: mediaId,
    instagram_product_type: String(media?.media_product_type || input?.instagram_product_type || "REELS"),
    tipo_midia: media ? mediaType(media.media_type) : String(input?.tipo_midia || "video"),
    formato: String(input?.formato || inferFormat(media) || "9:16"),
    media_url: String(media?.media_url || input?.media_url || ""),
    thumbnail_url: String(media?.thumbnail_url || media?.media_url || oembed?.thumbnail_url || input?.thumbnail_url || ""),
    permalink,
    legenda: String(media?.caption || oembed?.title || input?.legenda || ""),
    data_publicacao: media?.timestamp || input?.data_publicacao || undefined,
    username: resolvedAuthor,
    views: metrics.views,
    reach: metrics.reach,
    likes: metrics.likes,
    comments: metrics.comments,
    saved: metrics.saved,
    shares: metrics.shares,
    total_interactions: metrics.total_interactions,
    metricas_json: JSON.stringify({
      connection: {
        mode: context.mode,
        username: context.username || "",
        pageId: context.pageId || null,
        pageName: context.pageName || null,
      },
      source: metricSource,
      resolution: { attempts, permalink, resolved: Boolean(media || oembed), author: resolvedAuthor || null },
      available,
      manual: suppliedDiagnostics?.manual || {},
      insights: insightResult.raw,
      errors: insightResult.errors,
      note: hasPrivateInsights
        ? "Insights disponibilizados pela Meta para a mídia colaborativa."
        : "A Meta não liberou Insights privados desta mídia; foram preservadas apenas métricas públicas ou validadas.",
    }),
    score_portfolio: portfolioScore(metrics),
    trabalho_id: String(input?.trabalho_id || ""),
    cliente_id: String(input?.cliente_id || ""),
    visivel_no_site: false,
    destaque: false,
    ordem_exibicao: 0,
    sincronizado_em: synchronizedAt,
  };
  const saved = persist ? await upsertMedia(entities, record, empresaId) : { ...record, empresa_id: empresaId };
  return { saved, metricSource, available, attempts, resolved: Boolean(media || oembed) };
}

function googleDriveFileId(value: unknown) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    if (host !== "drive.google.com" && host !== "docs.google.com") return "";
    const fileMatch = url.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
    if (fileMatch?.[1]) return fileMatch[1];
    const id = url.searchParams.get("id");
    return id && /^[a-zA-Z0-9_-]{10,}$/.test(id) ? id : "";
  } catch {
    return "";
  }
}

function googleDrivePreviewUrl(fileId: string) {
  return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`;
}

function googleDriveThumbnailUrl(fileId: string) {
  return `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w1600`;
}

async function importDriveCollaboration(
  entities: any,
  empresaId: string,
  input: any,
  synchronizedAt: string,
  persist = true,
) {
  const rawPermalink = String(input?.permalink || "").trim();
  const permalink = rawPermalink ? normalizeInstagramPermalink(rawPermalink) : "";
  if (rawPermalink && !permalink) {
    throw new InstagramPortfolioError(
      400,
      "O link do Instagram é opcional, mas precisa ser válido quando informado.",
      "INVALID_INSTAGRAM_PERMALINK",
    );
  }

  let suppliedDiagnostics: any = {};
  try { suppliedDiagnostics = JSON.parse(String(input?.metricas_json || "{}")); } catch { suppliedDiagnostics = {}; }

  const driveSourceUrl = String(
    input?.drive_url
      || suppliedDiagnostics?.drive?.source_url
      || (String(input?.media_url || "").includes("drive.google.com") ? input.media_url : ""),
  ).trim();
  const fileId = googleDriveFileId(driveSourceUrl);
  if (!fileId) {
    throw new InstagramPortfolioError(
      400,
      "Informe um link público válido de arquivo do Google Drive.",
      "INVALID_GOOGLE_DRIVE_LINK",
    );
  }

  const previewUrl = googleDrivePreviewUrl(fileId);
  const metricNames = ["views", "reach", "likes", "comments", "saved", "shares"];
  const suppliedManual = suppliedDiagnostics?.manual && typeof suppliedDiagnostics.manual === "object"
    ? suppliedDiagnostics.manual
    : null;
  const manual = Object.fromEntries(metricNames.map((metric) => [
    metric,
    suppliedManual ? suppliedManual[metric] === true : String(input?.[metric] ?? "").trim() !== "",
  ]));
  const metrics = {
    views: Math.max(0, asNumber(input?.views)),
    reach: Math.max(0, asNumber(input?.reach)),
    likes: Math.max(0, asNumber(input?.likes)),
    comments: Math.max(0, asNumber(input?.comments)),
    saved: Math.max(0, asNumber(input?.saved)),
    shares: Math.max(0, asNumber(input?.shares)),
    total_interactions: 0,
  };
  metrics.total_interactions = metrics.likes + metrics.comments + metrics.saved + metrics.shares;
  const anyManualMetric = Object.values(manual).some(Boolean);
  const available = {
    views: manual.views,
    reach: manual.reach,
    likes: manual.likes,
    comments: manual.comments,
    saved: manual.saved,
    shares: manual.shares,
    total_interactions: manual.likes || manual.comments || manual.saved || manual.shares,
  };
  const metricSource = anyManualMetric ? "manual" : "indisponivel";
  const author = String(input?.autor_original || input?.username || "").trim();
  const mediaId = String(input?.instagram_media_id || `collab:drive:${fileId}`);
  const record = {
    origem: "drive",
    tipo_vinculo: "colaboracao",
    metricas_origem: metricSource,
    autor_original: author,
    instagram_media_id: mediaId,
    instagram_product_type: String(input?.instagram_product_type || "REELS"),
    tipo_midia: "video",
    formato: String(input?.formato || "9:16"),
    media_url: previewUrl,
    thumbnail_url: String(input?.thumbnail_url || googleDriveThumbnailUrl(fileId)),
    permalink,
    legenda: String(input?.legenda || ""),
    data_publicacao: input?.data_publicacao || undefined,
    username: cleanInstagramUsername(author),
    views: metrics.views,
    reach: metrics.reach,
    likes: metrics.likes,
    comments: metrics.comments,
    saved: metrics.saved,
    shares: metrics.shares,
    total_interactions: metrics.total_interactions,
    metricas_json: JSON.stringify({
      ...suppliedDiagnostics,
      connection: { mode: "google_drive_public" },
      source: metricSource,
      drive: {
        file_id: fileId,
        source_url: driveSourceUrl,
        preview_url: previewUrl,
        sharing_required: "anyone_with_link",
      },
      resolution: {
        attempts: ["google_drive_public_link"],
        permalink: permalink || null,
        resolved: true,
        author: author || null,
      },
      available,
      manual,
      errors: {},
      note: anyManualMetric
        ? "Vídeo fornecido pelo Google Drive e métricas informadas manualmente."
        : "Vídeo fornecido por link público do Google Drive; métricas disponíveis para preenchimento manual.",
    }),
    score_portfolio: portfolioScore(metrics),
    trabalho_id: String(input?.trabalho_id || ""),
    cliente_id: String(input?.cliente_id || ""),
    visivel_no_site: input?.visivel_no_site === true,
    destaque: input?.destaque === true,
    ordem_exibicao: Math.max(0, asNumber(input?.ordem_exibicao)),
    sincronizado_em: synchronizedAt,
  };
  const saved = persist ? await upsertMedia(entities, record, empresaId) : { ...record, empresa_id: empresaId };
  return {
    saved,
    metricSource,
    available,
    attempts: ["google_drive_public_link"],
    resolved: true,
  };
}

function createTimedFetch(fetchImpl: typeof fetch, timeoutMs = 8_000): typeof fetch {
  return ((input: RequestInfo | URL, init: RequestInit = {}) => {
    const controller = new AbortController();
    const forwardAbort = () => controller.abort();
    if (init.signal?.aborted) controller.abort();
    else init.signal?.addEventListener("abort", forwardAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    return fetchImpl(input, { ...init, signal: controller.signal }).finally(() => {
      clearTimeout(timer);
      init.signal?.removeEventListener("abort", forwardAbort);
    });
  }) as typeof fetch;
}

export async function handleRequest(req: Request, deps: SyncInstagramPortfolioDependencies = defaultDependencies) {
  const base44 = deps.createClient(req);
  const fetchImpl = createTimedFetch(deps.fetchImpl || fetch);
  const now = deps.now || (() => new Date());
  const envGet = deps.envGet || Deno.env.get;
  try {
    const body = await req.json().catch(() => ({}));
    const operation = String(body?.operation || "sync");
    if (!["sync", "import_collaboration", "resolve_collaboration", "delete_collaboration"].includes(operation)) {
      throw new InstagramPortfolioError(400, "Operação de Instagram não permitida.", "OPERATION_NOT_ALLOWED");
    }
    const user = await base44.auth.me().catch(() => null);
    const entities = base44.asServiceRole.entities;
    const access = await resolveAccessProfile(user, entities, { allowBootstrap: true, touchLastAccess: true });
    if (!access.allowed || !access.profile) throw new InstagramPortfolioError(403, "Acesso negado.", "FORBIDDEN");
    const empresaId = String(access.rawProfile?.empresa_id || "").trim();
    if (!empresaId || access.company?.is_plataforma !== true) {
      throw new InstagramPortfolioError(403, "A sincronização do Instagram está disponível apenas no workspace principal nesta versão.", "INSTAGRAM_PLATFORM_ONLY");
    }
    if (normalizeRole(access.profile.papel) !== "admin" && !canAccessModule(access.profile, "trabalhos")) {
      throw new InstagramPortfolioError(403, "Seu perfil não pode sincronizar o portfólio.", "FORBIDDEN");
    }

    if (operation === "delete_collaboration") {
      if (normalizeRole(access.profile.papel) !== "admin") {
        throw new InstagramPortfolioError(403, "Somente o Admin pode excluir uma colaboração.", "FORBIDDEN");
      }
      const id = String(body?.collaboration?.id || body?.id || "").trim();
      if (!id) throw new InstagramPortfolioError(400, "Colaboração não informada.", "COLLABORATION_ID_REQUIRED");
      const current = await entities.MidiaPortfolio.get(id).catch(() => null);
      if (!current || String(current.empresa_id || "") !== empresaId) throw new InstagramPortfolioError(404, "Colaboração não encontrada.", "COLLABORATION_NOT_FOUND");
      if (current.tipo_vinculo !== "colaboracao") {
        throw new InstagramPortfolioError(409, "Somente registros de colaboração podem ser excluídos por esta operação.", "COLLABORATION_DELETE_RESTRICTED");
      }
      const deletion = await entities.MidiaPortfolio.delete(id);
      if (deletion?.success === false) {
        throw new InstagramPortfolioError(500, "A Base44 não confirmou a exclusão da colaboração.", "COLLABORATION_DELETE_FAILED");
      }
      return Response.json({ ok: true, operation, total: 1, deletedId: id });
    }

    const synchronizedAt = now().toISOString();

    if (operation === "import_collaboration" || operation === "resolve_collaboration") {
      const imported = await importDriveCollaboration(
        entities,
        empresaId,
        body?.collaboration || {},
        synchronizedAt,
        operation === "import_collaboration",
      );
      return Response.json({
        ok: true,
        operation,
        connectionMode: "google_drive_public",
        total: operation === "import_collaboration" ? 1 : 0,
        metricSource: imported.metricSource,
        available: imported.available,
        attempts: imported.attempts,
        resolved: imported.resolved,
        item: imported.saved,
        synchronizedAt,
      });
    }

    const { context, fallbacks } = await resolveGraphContext(base44, fetchImpl, envGet);
    const appSecret = String(envGet("NEXT_META_APP_SECRET") || "").trim();
    if (appSecret) context.oembedToken = `${NEXT_META_APP_ID}|${appSecret}`;

    const { owned: mediaList, tagged: taggedList } = await collectMedia(fetchImpl, context);
    const synced: any[] = [];
    let ownMediaWithCriticalInsights = 0;
    const criticalInsightErrors: string[] = [];

    const ownMedia = mediaList.filter((media) => Boolean(media?.id));
    const firstMedia = ownMedia[0];
    const firstInsights = firstMedia
      ? await readInsights(fetchImpl, String(firstMedia.id), context, true)
      : null;

    // Falhar cedo evita consultar dezenas de mídias quando o token inteiro
    // não possui acesso a Views/Alcance e mantém a função dentro do timeout.
    if (firstInsights && !firstInsights.available.views && !firstInsights.available.reach) {
      const diagnosticDetails = {
        connectionMode: context.mode,
        username: context.username || String(firstMedia?.username || ""),
        pageId: context.pageId || null,
        pageName: context.pageName || null,
        errors: [...new Set([firstInsights.errors.views, firstInsights.errors.reach].filter(Boolean))].slice(0, 3),
        fallbacks,
        synchronizedAt,
      };

      // Persiste apenas o diagnóstico da tentativa; as métricas atuais não são
      // sobrescritas enquanto a Meta não devolver valores confiáveis.
      const matchingRows = await entities.MidiaPortfolio
        .filter({ instagram_media_id: String(firstMedia?.id || ""), empresa_id: empresaId }, "-updated_date", 1)
        .catch(() => []);
      const diagnosticTarget = Array.isArray(matchingRows) ? matchingRows[0] : null;
      if (diagnosticTarget?.id) {
        await entities.MidiaPortfolio.update(diagnosticTarget.id, {
          metricas_json: JSON.stringify({
            connection: {
              mode: context.mode,
              username: diagnosticDetails.username,
              pageId: diagnosticDetails.pageId,
              pageName: diagnosticDetails.pageName,
            },
            available: firstInsights.available,
            insights: firstInsights.raw,
            errors: firstInsights.errors,
            fallbacks,
            diagnostic_only: true,
          }),
          sincronizado_em: synchronizedAt,
        }).catch(() => null);
      }

      throw new InstagramPortfolioError(
        424,
        "Instagram conectado, mas Views e Alcance não foram autorizados. Veja o diagnóstico da publicação e renove somente o conector indicado.",
        "INSTAGRAM_CRITICAL_INSIGHTS_UNAVAILABLE",
        diagnosticDetails,
      );
    }

    // Depois da sondagem, processa em lotes pequenos. As demais mídias fazem
    // uma única consulta em lote, evitando tempestade de retries e HTTP 504.
    for (let offset = 0; offset < ownMedia.length; offset += 5) {
      const batch = ownMedia.slice(offset, offset + 5);
      const batchResults = await Promise.all(batch.map(async (media, batchIndex) => {
        const isFirst = offset === 0 && batchIndex === 0;
        const { metrics, raw, errors, available } = isFirst && firstInsights
          ? firstInsights
          : await readInsights(fetchImpl, String(media.id), context, false);
        if (available.views || available.reach) ownMediaWithCriticalInsights += 1;
        else if (errors.views || errors.reach) criticalInsightErrors.push(errors.views || errors.reach);
        metrics.likes = Math.max(metrics.likes, asNumber(media.like_count));
        metrics.comments = Math.max(metrics.comments, asNumber(media.comments_count));
        if (media.like_count !== undefined) available.likes = true;
        if (media.comments_count !== undefined) available.comments = true;
        if (!available.total_interactions) {
          metrics.total_interactions = metrics.likes + metrics.comments + metrics.saved + metrics.shares;
        }

        let record = {
          origem: "instagram",
          tipo_vinculo: "proprio",
          metricas_origem: "instagram_insights",
          autor_original: String(media.username || context.username || ""),
          instagram_media_id: String(media.id),
          instagram_product_type: String(media.media_product_type || ""),
          tipo_midia: mediaType(media.media_type),
          formato: inferFormat(media),
          media_url: String(media.media_url || ""),
          thumbnail_url: String(media.thumbnail_url || media.media_url || ""),
          permalink: String(media.permalink || ""),
          legenda: String(media.caption || ""),
          data_publicacao: media.timestamp || undefined,
          username: String(media.username || context.username || ""),
          views: metrics.views,
          reach: metrics.reach,
          likes: metrics.likes,
          comments: metrics.comments,
          saved: metrics.saved,
          shares: metrics.shares,
          total_interactions: metrics.total_interactions,
          metricas_json: JSON.stringify({
            connection: {
              mode: context.mode,
              username: context.username || String(media.username || ""),
              pageId: context.pageId || null,
              pageName: context.pageName || null,
            },
            available,
            insights: raw,
            errors,
            fallbacks,
          }),
          score_portfolio: portfolioScore(metrics),
          sincronizado_em: synchronizedAt,
        };
        record = await persistStablePortfolioMedia(base44, fetchImpl, record, synchronizedAt);
        return upsertMedia(entities, record, empresaId);
      }));
      synced.push(...batchResults);
    }

    if (mediaList.length > 0 && ownMediaWithCriticalInsights === 0) {
      throw new InstagramPortfolioError(
        424,
        "Instagram conectado, mas Views e Alcance não foram autorizados para nenhuma publicação própria. Revalide a Página vinculada e as permissões de Insights.",
        "INSTAGRAM_CRITICAL_INSIGHTS_UNAVAILABLE",
        {
          connectionMode: context.mode,
          pageId: context.pageId || null,
          pageName: context.pageName || null,
          errors: [...new Set(criticalInsightErrors)].slice(0, 3),
          synchronizedAt,
        },
      );
    }

    const ownedIds = new Set(mediaList.map((item) => String(item?.id || "")));
    const collaborations: any[] = [];
    for (const media of taggedList) {
      if (!media?.id || ownedIds.has(String(media.id))) continue;
      const likes = asNumber(media.like_count);
      const comments = asNumber(media.comments_count);
      const collaborationMetrics = {
        views: 0, reach: 0, likes, comments, saved: 0, shares: 0,
        total_interactions: likes + comments,
      };
      const collaborationRecord = {
        origem: "instagram",
        tipo_vinculo: "colaboracao",
        metricas_origem: "instagram_public",
        autor_original: String(media.username || ""),
        instagram_media_id: String(media.id),
        instagram_product_type: String(media.media_product_type || ""),
        tipo_midia: mediaType(media.media_type),
        formato: inferFormat(media),
        media_url: String(media.media_url || ""),
        thumbnail_url: String(media.thumbnail_url || media.media_url || ""),
        permalink: String(media.permalink || ""),
        legenda: String(media.caption || ""),
        data_publicacao: media.timestamp || undefined,
        username: String(media.username || ""),
        views: 0,
        reach: 0,
        likes,
        comments,
        saved: 0,
        shares: 0,
        total_interactions: likes + comments,
        metricas_json: JSON.stringify({
          connection: { mode: context.mode, username: context.username || "", pageId: context.pageId || null, pageName: context.pageName || null },
          source: "instagram_tags",
          available: { views: false, reach: false, likes: media.like_count !== undefined, comments: media.comments_count !== undefined },
          note: "Candidato de colaboração detectado automaticamente em mídia marcada. Insights privados não pertencem à conta Next.",
        }),
        score_portfolio: portfolioScore(collaborationMetrics),
        sincronizado_em: synchronizedAt,
      };
      collaborations.push(await upsertMedia(entities, collaborationRecord, empresaId));
    }

    return Response.json({
      ok: true,
      connectionMode: context.mode,
      username: context.username || synced[0]?.username || "",
      total: synced.length + collaborations.length,
      ownedTotal: synced.length,
      collaborationCandidates: collaborations.length,
      fallbacks,
      items: synced
        .sort((a, b) => Number(b.score_portfolio || 0) - Number(a.score_portfolio || 0))
        .map((item) => ({
          id: item.id,
          instagram_media_id: item.instagram_media_id,
          permalink: item.permalink,
          views: item.views,
          reach: item.reach,
          score_portfolio: item.score_portfolio,
        })),
      synchronizedAt,
    });
  } catch (caught) {
    const error = caught instanceof InstagramPortfolioError
      ? caught
      : new InstagramPortfolioError(503, "Não foi possível sincronizar o Instagram agora.", "INSTAGRAM_SYNC_UNAVAILABLE", {
          reason: caught instanceof Error ? caught.message : "Erro desconhecido",
        });
    console.error("[syncInstagramPortfolio]", {
      status: error.status,
      code: error.code,
      details: error.details,
    });
    return jsonError(error);
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}