import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { getCompanyGoogleAccess } from "../../shared/google-workspace.ts";

function safeText(value: unknown, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}

function parseDriveFileId(value: unknown) {
  const url = safeText(value, 5000);
  return url.match(/\/file\/d\/([^/?#]+)/i)?.[1]
    || url.match(/[?&]id=([^&#]+)/i)?.[1]
    || "";
}

function jsonError(status: number, error: string, code: string) {
  return Response.json({ error, code }, {
    status,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

const CONTEXT_CACHE_TTL_MS = 15_000;
const MEDIA_CACHE_TTL_MS = 120_000;

const contextCache = new Map<string, {
  expiresAt: number;
  empresaId: string;
  cycleId: string;
  link: string;
}>();

const mediaCache = new Map<string, {
  expiresAt: number;
  link: string;
  fileId: string;
  accessToken: string;
  metadata: any;
}>();

function mediaHeaders(metadata: any) {
  const headers = new Headers({
    "content-type": safeText(metadata?.mimeType, 200) || "application/octet-stream",
    "accept-ranges": "bytes",
    "cache-control": "private, max-age=60, no-transform",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "vary": "Range",
  });
  const size = Number(metadata?.size || 0);
  if (Number.isFinite(size) && size >= 0) headers.set("content-length", String(size));
  const fileName = safeText(metadata?.name, 300);
  if (fileName) headers.set("content-disposition", `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`);
  return headers;
}

export default async function (request: Request): Promise<Response> {
  if (!["GET", "HEAD"].includes(request.method)) {
    return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  }

  const startedAt = Date.now();
  try {
    const requestUrl = new URL(request.url);
    const token = safeText(requestUrl.searchParams.get("token"), 200);
    const pieceId = safeText(requestUrl.searchParams.get("pieceId"), 120);
    const mode = safeText(requestUrl.searchParams.get("mode"), 20) || "media";
    if (!token || !pieceId) return jsonError(400, "Link de mídia inválido.", "MEDIA_CONTEXT_REQUIRED");

    const base44 = createClientFromRequest(request);
    const entities = base44.asServiceRole.entities;

    const contextKey = `${token}:${pieceId}`;
    const cachedContext = contextCache.get(contextKey);
    let empresaId = "";
    let cycleId = "";
    let link = "";

    if (cachedContext && cachedContext.expiresAt > Date.now()) {
      ({ empresaId, cycleId, link } = cachedContext);
    } else {
      const [shares, piece] = await Promise.all([
        entities.CycleShare.filter({ token, enabled: true }, "-created_date", 2).catch(() => []),
        entities.PecaConteudo.get(pieceId).catch(() => null),
      ]);
      const share = Array.isArray(shares) ? shares[0] : null;
      if (!share) return jsonError(404, "Este link não está mais disponível.", "MEDIA_SHARE_NOT_FOUND");

      empresaId = safeText(share.empresa_id, 120);
      cycleId = safeText(share.cycle_id, 120);
      if (
        !piece
        || piece.arquivado === true
        || String(piece.empresa_id || "") !== empresaId
        || String(piece.ciclo_mensal_id || "") !== cycleId
      ) {
        return jsonError(404, "Entregável não encontrado neste ciclo.", "MEDIA_PIECE_NOT_FOUND");
      }

      link = safeText(piece.link_do_arquivo, 5000);
      contextCache.set(contextKey, {
        expiresAt: Date.now() + CONTEXT_CACHE_TTL_MS,
        empresaId,
        cycleId,
        link,
      });
      if (contextCache.size > 300) {
        const now = Date.now();
        for (const [key, value] of contextCache) {
          if (value.expiresAt <= now) contextCache.delete(key);
        }
      }
    }
    const cacheKey = `${empresaId}:${cycleId}:${pieceId}`;
    const cached = mediaCache.get(cacheKey);
    let fileId = "";
    let accessToken = "";
    let metadata: any = null;

    if (cached && cached.expiresAt > Date.now() && cached.link === link) {
      ({ fileId, accessToken, metadata } = cached);
    } else {
      fileId = parseDriveFileId(link);
      if (!fileId) return jsonError(404, "Arquivo final indisponível.", "MEDIA_FILE_LINK_MISSING");

      ({ accessToken } = await getCompanyGoogleAccess({ entities, empresaId, requireService: "drive" }));
      const metadataFields = "id,name,mimeType,size,trashed,modifiedTime,thumbnailLink,capabilities(canDownload)";
      const metadataUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=${encodeURIComponent(metadataFields)}&supportsAllDrives=true`;
      const metadataResponse = await fetch(metadataUrl, {
        headers: { authorization: `Bearer ${accessToken}` },
        signal: request.signal,
      });
      if (!metadataResponse.ok) return jsonError(404, "Arquivo final não encontrado.", "MEDIA_FILE_NOT_FOUND");

      metadata = await metadataResponse.json().catch(() => ({}));
      if (metadata?.trashed === true || String(metadata?.id || "") !== fileId) {
        return jsonError(404, "Arquivo final não encontrado.", "MEDIA_FILE_NOT_FOUND");
      }
      if (metadata?.capabilities?.canDownload === false) {
        return jsonError(403, "Este arquivo não permite reprodução.", "MEDIA_DOWNLOAD_DISABLED");
      }

      mediaCache.set(cacheKey, {
        expiresAt: Date.now() + MEDIA_CACHE_TTL_MS,
        link,
        fileId,
        accessToken,
        metadata,
      });
      if (mediaCache.size > 200) {
        const now = Date.now();
        for (const [key, value] of mediaCache) {
          if (value.expiresAt <= now) mediaCache.delete(key);
        }
      }
    }

    if (mode === "thumbnail") {
      const thumbnailLink = safeText(metadata?.thumbnailLink, 5000);
      if (!thumbnailLink) return jsonError(404, "Miniatura indisponível.", "MEDIA_THUMBNAIL_MISSING");
      const thumbnailUrl = new URL(thumbnailLink);
      thumbnailUrl.searchParams.set("sz", "w640");
      const thumbStartedAt = Date.now();
      const thumbnail = await fetch(thumbnailUrl, {
        headers: { authorization: `Bearer ${accessToken}` },
        signal: request.signal,
      });
      if (!thumbnail.ok) return jsonError(thumbnail.status || 502, "Miniatura indisponível.", "MEDIA_THUMBNAIL_FAILED");
      const thumbnailHeaders = new Headers({
        "content-type": thumbnail.headers.get("content-type") || "image/jpeg",
        "cache-control": "private, max-age=300",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "server-timing": `auth;dur=${Math.max(0, thumbStartedAt - startedAt)}, drive;dur=${Math.max(0, Date.now() - thumbStartedAt)}`,
      });
      const thumbnailLength = thumbnail.headers.get("content-length");
      if (thumbnailLength) thumbnailHeaders.set("content-length", thumbnailLength);
      return new Response(request.method === "HEAD" ? null : thumbnail.body, { status: 200, headers: thumbnailHeaders });
    }

    const headers = mediaHeaders(metadata);
    headers.set("server-timing", `auth;dur=${Math.max(0, Date.now() - startedAt)}`);

    if (request.method === "HEAD") {
      return new Response(null, { status: 200, headers });
    }

    const range = safeText(request.headers.get("range"), 220);
    const upstreamHeaders: Record<string, string> = { authorization: `Bearer ${accessToken}` };
    if (range) upstreamHeaders.range = range;

    const mediaUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;
    const mediaStartedAt = Date.now();
    const upstream = await fetch(mediaUrl, {
      headers: upstreamHeaders,
      signal: request.signal,
    });

    if (upstream.status === 416) {
      const size = Number(metadata?.size || 0);
      headers.delete("content-length");
      headers.set("content-range", upstream.headers.get("content-range") || `bytes */${Math.max(0, size)}`);
      return new Response(null, { status: 416, headers });
    }

    if (!upstream.ok && upstream.status !== 206) {
      return jsonError(upstream.status || 502, "Não foi possível carregar o vídeo agora.", "MEDIA_UPSTREAM_FAILED");
    }

    for (const name of ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified"]) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    headers.set("server-timing", `auth;dur=${Math.max(0, mediaStartedAt - startedAt)}, drive;dur=${Math.max(0, Date.now() - mediaStartedAt)}`);

    return new Response(upstream.body, {
      status: upstream.status,
      headers,
    });
  } catch (error) {
    if ((error as any)?.name === "AbortError") return new Response(null, { status: 499 });
    return jsonError(502, "Não foi possível preparar a mídia.", safeText((error as any)?.code || (error as Error)?.name || "MEDIA_FAILED", 120));
  }
}
