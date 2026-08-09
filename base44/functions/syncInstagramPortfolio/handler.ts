import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canAccessModule, normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";

const MEDIA_FIELDS = "id,caption,media_type,media_url,permalink,thumbnail_url,timestamp,username,media_product_type,like_count,comments_count";
const INSIGHT_METRICS = [
  "views", "plays", "ig_reels_aggregated_all_plays_count", "reach",
  "likes", "comments", "saved", "shares", "total_interactions",
];

export type SyncInstagramPortfolioDependencies = {
  createClient: (request: Request) => any;
  fetchImpl?: typeof fetch;
  now?: () => Date;
};

const defaultDependencies: SyncInstagramPortfolioDependencies = { createClient: createClientFromRequest };

class InstagramPortfolioError extends Error {
  constructor(public status: number, message: string, public code: string) { super(message); }
}

function jsonError(error: InstagramPortfolioError) {
  return Response.json({ error: error.message, code: error.code }, { status: error.status });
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

async function graphJson(fetchImpl: typeof fetch, url: string, token: string) {
  const response = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}` } });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload?.error?.message || "Instagram indisponível no momento.";
    throw new InstagramPortfolioError(response.status || 502, message, "INSTAGRAM_API_ERROR");
  }
  return payload;
}

async function readInsights(fetchImpl: typeof fetch, mediaId: string, token: string) {
  const metrics: Record<string, number> = {
    views: 0, plays: 0, ig_reels_aggregated_all_plays_count: 0,
    reach: 0, likes: 0, comments: 0, saved: 0, shares: 0, total_interactions: 0,
  };
  const raw: Record<string, unknown> = {};
  const errors: Record<string, string> = {};

  // Query one by one because Instagram exposes different metrics by media type.
  // We keep the provider error instead of silently converting every failure to zero.
  for (const metric of INSIGHT_METRICS) {
    try {
      const url = `https://graph.instagram.com/${encodeURIComponent(mediaId)}/insights?metric=${encodeURIComponent(metric)}`;
      const payload = await graphJson(fetchImpl, url, token);
      const item = Array.isArray(payload?.data) ? payload.data[0] : null;
      const value = item?.values?.[0]?.value ?? item?.total_value?.value;
      if (value !== undefined && value !== null) metrics[metric] = asNumber(value);
      raw[metric] = item || null;
    } catch (caught) {
      errors[metric] = caught instanceof Error ? caught.message : "Métrica indisponível";
    }
  }

  // Meta has changed the canonical Reel view metric over time. Prefer `views`,
  // but preserve compatibility with `plays` and aggregated all-plays.
  metrics.views = Math.max(
    metrics.views,
    metrics.plays,
    metrics.ig_reels_aggregated_all_plays_count,
  );
  return { metrics, raw, errors };
}

async function upsertMedia(entities: any, record: Record<string, unknown>) {
  const mediaId = String(record.instagram_media_id || "");
  const existing = await entities.MidiaPortfolio.filter({ instagram_media_id: mediaId }, "-updated_date", 2);
  const current = Array.isArray(existing) ? existing[0] : null;
  if (current?.id) {
    // Preserve human curation fields while refreshing Instagram metadata.
    const preserved = {
      trabalho_id: current.trabalho_id,
      cliente_id: current.cliente_id,
      formato: current.formato || record.formato,
      visivel_no_site: current.visivel_no_site === true,
      destaque: current.destaque === true,
      ordem_exibicao: Number(current.ordem_exibicao || 0),
    };
    return entities.MidiaPortfolio.update(current.id, { ...record, ...preserved });
  }
  return entities.MidiaPortfolio.create(record);
}

export async function handleRequest(req: Request, deps: SyncInstagramPortfolioDependencies = defaultDependencies) {
  const base44 = deps.createClient(req);
  const fetchImpl = deps.fetchImpl || fetch;
  const now = deps.now || (() => new Date());
  try {
    const user = await base44.auth.me().catch(() => null);
    const entities = base44.asServiceRole.entities;
    const access = await resolveAccessProfile(user, entities, { allowBootstrap: true, touchLastAccess: true });
    if (!access.allowed || !access.profile) {
      throw new InstagramPortfolioError(403, "Acesso negado.", "FORBIDDEN");
    }
    if (normalizeRole(access.profile.papel) !== "admin" && !canAccessModule(access.profile, "trabalhos")) {
      throw new InstagramPortfolioError(403, "Seu perfil não pode sincronizar o portfólio.", "FORBIDDEN");
    }

    const connection = await base44.asServiceRole.connectors.getConnection("instagram").catch(() => null);
    const token = String(connection?.accessToken || "").trim();
    if (!token) throw new InstagramPortfolioError(409, "Conecte o Instagram Business antes de sincronizar.", "INSTAGRAM_NOT_CONNECTED");

    const mediaUrl = `https://graph.instagram.com/me/media?fields=${encodeURIComponent(MEDIA_FIELDS)}&limit=100`;
    const mediaList: any[] = [];
    let nextUrl: string | null = mediaUrl;
    let retriedWithStableFields = false;
    let pages = 0;

    // Follow cursor pagination. This also avoids silently losing older portfolio posts.
    while (nextUrl && pages < 20) {
      let payload;
      try {
        payload = await graphJson(fetchImpl, nextUrl, token);
      } catch (error) {
        if (pages === 0 && !retriedWithStableFields) {
          const stableFields = "id,caption,media_type,media_url,permalink,thumbnail_url,timestamp,username,media_product_type";
          nextUrl = `https://graph.instagram.com/me/media?fields=${encodeURIComponent(stableFields)}&limit=100`;
          retriedWithStableFields = true;
          continue;
        }
        throw error;
      }
      if (Array.isArray(payload?.data)) mediaList.push(...payload.data);
      nextUrl = typeof payload?.paging?.next === "string" ? payload.paging.next : null;
      pages += 1;
    }
    const synchronizedAt = now().toISOString();
    const synced: any[] = [];

    for (const media of mediaList) {
      if (!media?.id) continue;
      const { metrics, raw, errors } = await readInsights(fetchImpl, String(media.id), token);
      metrics.likes = Math.max(metrics.likes, asNumber(media.like_count));
      metrics.comments = Math.max(metrics.comments, asNumber(media.comments_count));
      const record = {
        origem: "instagram",
        tipo_vinculo: "proprio",
        metricas_origem: "instagram_insights",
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
        views: metrics.views,
        reach: metrics.reach,
        likes: metrics.likes,
        comments: metrics.comments,
        saved: metrics.saved,
        shares: metrics.shares,
        total_interactions: metrics.total_interactions,
        metricas_json: JSON.stringify({ insights: raw, errors }),
        score_portfolio: portfolioScore(metrics),
        sincronizado_em: synchronizedAt,
      };
      synced.push(await upsertMedia(entities, record));
    }

    return Response.json({
      ok: true,
      username: synced[0]?.username || "",
      total: synced.length,
      items: synced
        .sort((a, b) => Number(b.score_portfolio || 0) - Number(a.score_portfolio || 0))
        .map((item) => ({
          id: item.id,
          instagram_media_id: item.instagram_media_id,
          permalink: item.permalink,
          score_portfolio: item.score_portfolio,
        })),
      synchronizedAt,
    });
  } catch (caught) {
    const error = caught instanceof InstagramPortfolioError
      ? caught
      : new InstagramPortfolioError(503, "Não foi possível sincronizar o Instagram agora.", "INSTAGRAM_SYNC_UNAVAILABLE");
    return jsonError(error);
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
