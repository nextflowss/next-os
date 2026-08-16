import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";

const INSTAGRAM_MEDIA_FIELDS = "id,media_type,media_url,permalink,thumbnail_url,timestamp,username,media_product_type";
const INSTAGRAM_MEDIA_REFRESH_MS = 30 * 60 * 1000;
const NEXT_FLOWSS_FACEBOOK_PAGE_ID = "102754401928797";

type PublicGraphContext = {
  host: "https://graph.facebook.com" | "https://graph.instagram.com";
  token: string;
};

const PUBLIC_METRICS = [
  "views",
  "reach",
  "saved",
  "shares",
  "total_interactions",
  "likes",
  "comments",
];

function safeText(value: unknown, maxLength = 5000) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function safeUrl(value: unknown) {
  const candidate = safeText(value, 5000);
  if (!candidate) return "";
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

function safeNumber(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function safeMetricDiagnostics(value: unknown) {
  try {
    const parsed = JSON.parse(safeText(value, 100_000));
    const available = Object.fromEntries(
      PUBLIC_METRICS
        .filter((metric) => typeof parsed?.available?.[metric] === "boolean")
        .map((metric) => [metric, parsed.available[metric]]),
    );
    return JSON.stringify({ available });
  } catch {
    return JSON.stringify({ available: {} });
  }
}

function publicWork(work: Record<string, unknown>) {
  return {
    id: safeText(work.id, 100),
    nome_do_trabalho: safeText(work.nome_do_trabalho, 240),
    slug: safeText(work.slug, 240),
    categoria: safeText(work.categoria, 240),
    resumo: safeText(work.resumo),
    desafio: safeText(work.desafio),
    solucao: safeText(work.solucao),
    servicos_prestados: safeText(work.servicos_prestados),
    materiais_produzidos: safeText(work.materiais_produzidos),
    resultados: safeText(work.resultados),
    capa: safeUrl(work.capa),
    galeria: safeText(work.galeria, 20_000),
    destaque_home: work.destaque_home === true,
    visivel_no_site: true,
    ordem_exibicao: safeNumber(work.ordem_exibicao),
  };
}

function publicMedia(media: Record<string, unknown>) {
  return {
    id: safeText(media.id, 100),
    trabalho_id: safeText(media.trabalho_id, 100),
    origem: safeText(media.origem, 40),
    tipo_vinculo: safeText(media.tipo_vinculo, 40),
    metricas_origem: safeText(media.metricas_origem, 40),
    autor_original: safeText(media.autor_original, 240),
    instagram_product_type: safeText(media.instagram_product_type, 80),
    tipo_midia: safeText(media.tipo_midia, 40),
    formato: safeText(media.formato, 20),
    media_url: safeUrl(media.media_storage_url) || safeUrl(media.media_url),
    thumbnail_url: safeUrl(media.thumbnail_storage_url) || safeUrl(media.thumbnail_url),
    permalink: safeUrl(media.permalink),
    legenda: safeText(media.legenda, 10_000),
    data_publicacao: safeText(media.data_publicacao, 80),
    username: safeText(media.username, 240),
    views: safeNumber(media.views),
    reach: safeNumber(media.reach),
    likes: safeNumber(media.likes),
    comments: safeNumber(media.comments),
    saved: safeNumber(media.saved),
    shares: safeNumber(media.shares),
    total_interactions: safeNumber(media.total_interactions),
    metricas_json: safeMetricDiagnostics(media.metricas_json),
    score_portfolio: safeNumber(media.score_portfolio),
    visivel_no_site: true,
    destaque: media.destaque === true,
    ordem_exibicao: safeNumber(media.ordem_exibicao),
  };
}

function publicProduct(item: Record<string, unknown>) {
  return {
    id: safeText(item.id, 100),
    nome_produto: safeText(item.nome_produto, 240),
    slug: safeText(item.slug, 240),
    linha: safeText(item.linha, 240),
    categoria_produto: safeText(item.categoria_produto, 80),
    tipo_contrato: safeText(item.tipo_contrato, 80),
    preco: Number.isFinite(Number(item.preco)) ? Number(item.preco) : 0,
    preco_tipo: safeText(item.preco_tipo, 40),
    ideal_para: safeText(item.ideal_para, 2000),
    servicos_incluidos: Array.isArray(item.servicos_incluidos)
      ? item.servicos_incluidos.map((value) => safeText(value, 240)).filter(Boolean).slice(0, 100)
      : [],
    entregaveis: Array.isArray(item.entregaveis)
      ? item.entregaveis.slice(0, 100).map((entry: Record<string, unknown>) => ({
        tipo: safeText(entry?.tipo, 80),
        nome: safeText(entry?.nome, 240),
        quantidade: Math.max(0, Number(entry?.quantidade) || 0),
        duracao_max_segundos: Math.max(0, Number(entry?.duracao_max_segundos) || 0),
        controle: safeText(entry?.controle, 40),
      }))
      : [],
    preco_publico_resumo: safeText(item.preco_publico_resumo, 500),
    faixa_preco_publica: safeText(item.faixa_preco_publica, 500),
    entrega_padrao: safeText(item.entrega_padrao, 2000),
    inclui: safeText(item.inclui, 5000),
    nao_inclui: safeText(item.nao_inclui, 5000),
    minimo_meses: Math.max(0, Number(item.minimo_meses) || 0),
    resumo_comercial: safeText(item.resumo_comercial, 3000),
    beneficios_comerciais: safeText(item.beneficios_comerciais, 5000),
    destaque_site: item.destaque_site === true,
    ordem_exibicao_site: Math.max(0, Number(item.ordem_exibicao_site) || 0),
    imagem_capa_site: safeText(item.imagem_capa_site, 5000),
    status: "ativo",
    visivel_no_site: true,
  };
}

export type PublicPortfolioDependencies = {
  createClient: (request: Request) => any;
  fetchImpl?: typeof fetch;
  envGet?: (name: string) => string | undefined;
  now?: () => Date;
};

const defaultDependencies: PublicPortfolioDependencies = {
  createClient: createClientFromRequest,
};

async function graphJson(fetchImpl: typeof fetch, url: string, token: string) {
  const response = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12_000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error?.message || "Meta indisponível.");
  return payload;
}

async function resolveFacebookContext(fetchImpl: typeof fetch, token: string): Promise<PublicGraphContext | null> {
  if (!token) return null;
  try {
    const accounts = await graphJson(
      fetchImpl,
      "https://graph.facebook.com/me/accounts?fields=id,access_token,instagram_business_account,connected_instagram_account&limit=100",
      token,
    );
    const pages = Array.isArray(accounts?.data) ? accounts.data : [];
    const page = pages.find((item: any) => String(item?.id || "") === NEXT_FLOWSS_FACEBOOK_PAGE_ID)
      || pages.find((item: any) => item?.instagram_business_account?.id || item?.connected_instagram_account?.id);
    if (page?.access_token) return { host: "https://graph.facebook.com", token: String(page.access_token) };
  } catch {
    // O token pode já ser um Page Access Token.
  }

  try {
    const page = await graphJson(
      fetchImpl,
      "https://graph.facebook.com/me?fields=id,instagram_business_account,connected_instagram_account",
      token,
    );
    if (
      String(page?.id || "") === NEXT_FLOWSS_FACEBOOK_PAGE_ID
      || page?.instagram_business_account?.id
      || page?.connected_instagram_account?.id
    ) return { host: "https://graph.facebook.com", token };
  } catch {
    return null;
  }
  return null;
}

async function resolvePublicGraphContext(
  base44: any,
  fetchImpl: typeof fetch,
  envGet: (name: string) => string | undefined,
): Promise<PublicGraphContext | null> {
  const ownedFacebookToken = String(envGet("NEXT_META_FACEBOOK_TOKEN") || "").trim();
  const ownedFacebook = await resolveFacebookContext(fetchImpl, ownedFacebookToken);
  if (ownedFacebook) return ownedFacebook;

  const instagramToken = String(envGet("NEXT_META_INSTAGRAM_TOKEN") || "").trim();
  if (instagramToken) return { host: "https://graph.instagram.com", token: instagramToken };

  const facebookConnection = await base44.asServiceRole.connectors.getConnection("facebook_pages").catch(() => null);
  const facebook = await resolveFacebookContext(fetchImpl, String(facebookConnection?.accessToken || "").trim());
  if (facebook) return facebook;

  const instagramConnection = await base44.asServiceRole.connectors.getConnection("instagram").catch(() => null);
  const connectorToken = String(instagramConnection?.accessToken || "").trim();
  return connectorToken ? { host: "https://graph.instagram.com", token: connectorToken } : null;
}

function shouldRefreshInstagramMedia(media: Record<string, unknown>, now: Date) {
  if (safeText(media.origem, 40) !== "instagram" || !safeText(media.instagram_media_id, 160)) return false;
  if (!safeUrl(media.media_url) || !safeUrl(media.thumbnail_url)) return true;
  const syncedAt = Date.parse(safeText(media.sincronizado_em, 80));
  return !Number.isFinite(syncedAt) || now.getTime() - syncedAt >= INSTAGRAM_MEDIA_REFRESH_MS;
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

async function uploadRemoteFileToBase44(
  base44: any,
  fetchImpl: typeof fetch,
  url: string,
  filenameBase: string,
  fallbackExtension: string,
) {
  if (!url) return "";
  const response = await fetchImpl(url, {
    headers: { accept: fallbackExtension === ".mp4" ? "video/*,*/*;q=0.8" : "image/*,*/*;q=0.8" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Falha ao baixar mídia (${response.status}).`);
  const blob = await response.blob();
  if (!blob.size) throw new Error("Mídia vazia.");
  const contentType = response.headers.get("content-type") || blob.type || "application/octet-stream";
  const extension = extensionFromContentType(contentType, fallbackExtension);
  const file = new File([blob], `${filenameBase}${extension}`, { type: contentType });
  const uploaded = await base44.asServiceRole.integrations.Core.UploadFile({ file });
  return safeUrl(uploaded?.file_url);
}

async function ensureStableInstagramStorage(
  base44: any,
  entities: any,
  mediaRows: Record<string, unknown>[],
  deps: PublicPortfolioDependencies,
) {
  const fetchImpl = deps.fetchImpl || fetch;
  const now = deps.now?.() || new Date();
  const output = new Map<string, Record<string, unknown>>();

  for (const media of mediaRows) {
    const recordId = safeText(media.id, 100);
    if (!recordId || safeText(media.origem, 40) !== "instagram" || safeText(media.tipo_midia, 40) !== "video") {
      if (recordId) output.set(recordId, media);
      continue;
    }

    const hasVideo = Boolean(safeUrl(media.media_storage_url));
    const hasThumb = Boolean(safeUrl(media.thumbnail_storage_url));
    if (hasVideo && hasThumb) {
      output.set(recordId, media);
      continue;
    }

    try {
      const fresh = await resolveFreshInstagramMedia(base44, entities, media, deps);
      const mediaId = safeText(fresh.instagram_media_id, 160) || recordId;
      const patch: Record<string, unknown> = {};

      if (!hasVideo) {
        const storedVideo = await uploadRemoteFileToBase44(
          base44,
          fetchImpl,
          safeUrl(fresh.media_url),
          `portfolio-${mediaId}`,
          ".mp4",
        );
        if (storedVideo) patch.media_storage_url = storedVideo;
      }

      if (!hasThumb) {
        const thumbnailSource = safeUrl(fresh.thumbnail_url);
        if (thumbnailSource) {
          const storedThumbnail = await uploadRemoteFileToBase44(
            base44,
            fetchImpl,
            thumbnailSource,
            `portfolio-${mediaId}-thumb`,
            ".jpg",
          );
          if (storedThumbnail) patch.thumbnail_storage_url = storedThumbnail;
        }
      }

      if (Object.keys(patch).length) {
        patch.storage_synced_em = now.toISOString();
        await entities.MidiaPortfolio.update(recordId, patch).catch(() => null);
      }
      output.set(recordId, { ...fresh, ...patch });
    } catch {
      output.set(recordId, media);
    }
  }

  return mediaRows.map((media) => output.get(safeText(media.id, 100)) || media);
}

async function refreshInstagramMedia(
  base44: any,
  entities: any,
  mediaRows: Record<string, unknown>[],
  deps: PublicPortfolioDependencies,
) {
  const fetchImpl = deps.fetchImpl || fetch;
  const envGet = deps.envGet || Deno.env.get;
  const now = deps.now?.() || new Date();
  const candidates = mediaRows.filter((media) => shouldRefreshInstagramMedia(media, now));
  if (!candidates.length) return mediaRows;

  const context = await resolvePublicGraphContext(base44, fetchImpl, envGet).catch(() => null);
  if (!context) return mediaRows;

  const refreshed = new Map<string, Record<string, unknown>>();
  for (let start = 0; start < candidates.length; start += 6) {
    const chunk = candidates.slice(start, start + 6);
    await Promise.all(chunk.map(async (media) => {
      const mediaId = safeText(media.instagram_media_id, 160);
      const recordId = safeText(media.id, 100);
      if (!mediaId || !recordId) return;
      try {
        const payload = await graphJson(
          fetchImpl,
          `${context.host}/${encodeURIComponent(mediaId)}?fields=${encodeURIComponent(INSTAGRAM_MEDIA_FIELDS)}`,
          context.token,
        );
        const patch = {
          media_url: safeUrl(payload?.media_url) || safeUrl(media.media_url),
          thumbnail_url: safeUrl(payload?.thumbnail_url) || safeUrl(payload?.media_url) || safeUrl(media.thumbnail_url),
          permalink: safeUrl(payload?.permalink) || safeUrl(media.permalink),
          instagram_product_type: safeText(payload?.media_product_type, 80) || safeText(media.instagram_product_type, 80),
          tipo_midia: String(payload?.media_type || "").toUpperCase() === "VIDEO" ? "video" : safeText(media.tipo_midia, 40),
          sincronizado_em: now.toISOString(),
        };
        const next = { ...media, ...patch };
        refreshed.set(recordId, next);
        await entities.MidiaPortfolio.update(recordId, patch).catch(() => null);
      } catch {
        // Mantém o último snapshot conhecido. O permalink continua disponível como fallback externo.
      }
    }));
  }

  return mediaRows.map((media) => refreshed.get(safeText(media.id, 100)) || media);
}

export async function handleRequest(
  request: Request,
  deps: PublicPortfolioDependencies = defaultDependencies,
) {
  const base44 = deps.createClient(request);

  try {
    const entities = base44.asServiceRole.entities;
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;

    if (safeText(body.operation, 40) === "storage_debug") {
      const rows = await entities.MidiaPortfolio.filter({ visivel_no_site: true, origem: "instagram", tipo_midia: "video" }, "ordem_exibicao", 1);
      const media = Array.isArray(rows) ? rows[0] : null;
      if (!media) return Response.json({ ok: false, stage: "lookup", error: "Nenhuma mídia encontrada." }, { status: 404 });
      try {
        const fresh = await resolveFreshInstagramMedia(base44, entities, media, deps);
        const freshUrl = safeUrl(fresh.media_url);
        if (!freshUrl) return Response.json({ ok: false, stage: "refresh", error: "Meta não retornou media_url." }, { status: 424 });
        const stored = await uploadRemoteFileToBase44(base44, deps.fetchImpl || fetch, freshUrl, `debug-${safeText(media.id, 100)}`, ".mp4");
        return Response.json({ ok: Boolean(stored), stage: "upload", stored: stored ? stored.slice(0, 120) : "" });
      } catch (caught) {
        return Response.json({ ok: false, stage: "upload", error: caught instanceof Error ? caught.message : String(caught) }, { status: 500 });
      }
    }

    if (safeText(body.operation, 40) === "catalog") {
      const rows = await entities.Catalogo.list("ordem_exibicao_site", 200);
      const products = rows
        .filter((item: Record<string, unknown>) => (
          item.visivel_no_site === true
          && item.status === "ativo"
          && item.arquivado !== true
        ))
        .sort((a: Record<string, unknown>, b: Record<string, unknown>) => (
          Number(a.ordem_exibicao_site || 0) - Number(b.ordem_exibicao_site || 0)
        ))
        .map(publicProduct);

      return Response.json(
        { products },
        {
          status: 200,
          headers: {
            "cache-control": "public, max-age=30, stale-while-revalidate=120",
            "x-content-type-options": "nosniff",
          },
        },
      );
    }

    const [works, media] = await Promise.all([
      entities.Trabalho.list("ordem_exibicao", 100),
      entities.MidiaPortfolio.list("ordem_exibicao", 300),
    ]);

    const visibleWorks = works
      .filter((work: Record<string, unknown>) => work.visivel_no_site === true && work.arquivado !== true)
      .sort((a: Record<string, unknown>, b: Record<string, unknown>) => safeNumber(a.ordem_exibicao) - safeNumber(b.ordem_exibicao));

    const visibleIds = new Set(visibleWorks.map((work: Record<string, unknown>) => String(work.id)));
    const visibleMedia = media
      .filter((item: Record<string, unknown>) => item.visivel_no_site === true && visibleIds.has(String(item.trabalho_id)))
      .sort((a: Record<string, unknown>, b: Record<string, unknown>) => (
        safeNumber(a.ordem_exibicao) - safeNumber(b.ordem_exibicao)
        || safeNumber(b.score_portfolio) - safeNumber(a.score_portfolio)
      ));
    const refreshedVisibleMedia = await refreshInstagramMedia(base44, entities, visibleMedia, deps);
    const stableVisibleMedia = await ensureStableInstagramStorage(base44, entities, refreshedVisibleMedia, deps);

    const featuredByWork = new Map<string, Record<string, unknown>>();
    for (const item of stableVisibleMedia) {
      const workId = safeText(item.trabalho_id, 100);
      if (!workId) continue;
      const current = featuredByWork.get(workId);
      if (!current || item.destaque === true || (current.destaque !== true && safeNumber(item.ordem_exibicao) < safeNumber(current.ordem_exibicao))) {
        featuredByWork.set(workId, item);
      }
    }

    return Response.json(
      {
        works: visibleWorks.map((work: Record<string, unknown>) => {
          const normalized = publicWork(work);
          const featured = featuredByWork.get(safeText(work.id, 100));
          const stableCover = safeUrl(featured?.thumbnail_storage_url);
          return stableCover ? { ...normalized, capa: stableCover } : normalized;
        }),
        media: stableVisibleMedia.map(publicMedia),
      },
      {
        status: 200,
        headers: {
          "cache-control": "public, max-age=30, stale-while-revalidate=120",
          "x-content-type-options": "nosniff",
        },
      },
    );
  } catch {
    return Response.json(
      { error: "Não foi possível carregar o portfólio agora.", code: "PUBLIC_PORTFOLIO_UNAVAILABLE" },
      { status: 503 },
    );
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
