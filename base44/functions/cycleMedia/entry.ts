import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { getCompanyGoogleAccess } from "../../shared/google-workspace.ts";
import { portalPinSecret, verifyPortalSession } from "../../shared/client-portal-security.ts";

function safeText(value: unknown, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}

function parseDriveFileId(value: unknown) {
  const url = safeText(value, 5000);
  return url.match(/\/file\/d\/([^/?#]+)/i)?.[1]
    || url.match(/[?&]id=([^&#]+)/i)?.[1]
    || "";
}

const mediaRateBuckets = new Map<string, { windowStartedAt: number; count: number }>();

function securityHeaders(extra: Record<string, string> = {}) {
  return {
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cross-origin-resource-policy": "same-origin",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
    ...extra,
  };
}

function jsonError(status: number, error: string, code: string) {
  return Response.json({ error, code }, {
    status,
    headers: securityHeaders(),
  });
}

function validPortalToken(value: string) {
  return /^[A-Za-z0-9_-]{40,160}$/.test(value);
}

function validRecordId(value: string) {
  return /^[A-Za-z0-9_-]{8,160}$/.test(value);
}

function requestIp(request: Request) {
  return safeText(
    request.headers.get("cf-connecting-ip")
      || request.headers.get("x-real-ip")
      || request.headers.get("x-forwarded-for")?.split(",")[0],
    80,
  ) || "unknown";
}

function allowMediaRequest(request: Request, token: string, pieceId: string, mode: string) {
  const now = Date.now();
  const windowMs = 60_000;
  const limit = mode === "thumbnail" ? 180 : 900;
  const key = `${requestIp(request)}:${token.slice(0, 16)}:${pieceId}:${mode}`;
  const current = mediaRateBuckets.get(key);
  if (!current || now - current.windowStartedAt >= windowMs) {
    mediaRateBuckets.set(key, { windowStartedAt: now, count: 1 });
    return true;
  }
  current.count += 1;
  if (mediaRateBuckets.size > 5000) {
    for (const [bucketKey, bucket] of mediaRateBuckets) {
      if (now - bucket.windowStartedAt >= windowMs) mediaRateBuckets.delete(bucketKey);
    }
  }
  return current.count <= limit;
}

const CONTEXT_CACHE_TTL_MS = 15_000;
const MEDIA_CACHE_TTL_MS = 120_000;

const contextCache = new Map<string, {
  expiresAt: number;
  empresaId: string;
  cycleId: string;
  anchorCycleId: string;
  clientId: string;
  link: string;
}>();

const mediaCache = new Map<string, {
  expiresAt: number;
  link: string;
  fileId: string;
  accessToken: string;
  metadata: any;
}>();

function mediaHeaders(metadata: any, disposition: "inline" | "attachment" = "inline") {
  const headers = new Headers(securityHeaders({
    "content-type": safeText(metadata?.mimeType, 200) || "application/octet-stream",
    "accept-ranges": "bytes",
    "cache-control": "private, max-age=60, no-transform",
    "vary": "Range",
  }));
  const size = Number(metadata?.size || 0);
  if (Number.isFinite(size) && size >= 0) headers.set("content-length", String(size));
  const fileName = safeText(metadata?.name, 300);
  if (fileName) headers.set("content-disposition", `${disposition}; filename*=UTF-8''${encodeURIComponent(fileName)}`);
  return headers;
}

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const DRIVE_FOLDER_MIME = "application/vnd.google-apps.folder";

function preferredPortalCredential(rows: any[]) {
  return [...(Array.isArray(rows) ? rows : [])].sort((a: any, b: any) => {
    const aLastLogin = safeText(a?.last_login_at, 80);
    const bLastLogin = safeText(b?.last_login_at, 80);
    if (Boolean(aLastLogin) !== Boolean(bLastLogin)) return bLastLogin ? 1 : -1;
    return bLastLogin.localeCompare(aLastLogin)
      || safeText(b?.pin_updated_at, 80).localeCompare(safeText(a?.pin_updated_at, 80))
      || safeText(b?.created_at, 80).localeCompare(safeText(a?.created_at, 80));
  })[0] || null;
}

async function driveMetadata(fileId: string, accessToken: string, signal?: AbortSignal) {
  const fields = "id,name,mimeType,size,trashed,modifiedTime,parents,thumbnailLink,capabilities(canDownload)";
  const response = await fetch(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=${encodeURIComponent(fields)}&supportsAllDrives=true`,
    { headers: { authorization: `Bearer ${accessToken}` }, signal },
  );
  if (!response.ok) return null;
  return await response.json().catch(() => null);
}

async function listDriveChildren(folderId: string, accessToken: string, signal?: AbortSignal) {
  const files: any[] = [];
  let pageToken = "";
  do {
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and trashed = false`,
      fields: "nextPageToken,files(id,name,mimeType,size,modifiedTime,parents,capabilities(canDownload))",
      pageSize: "200",
      orderBy: "folder,name_natural",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const response = await fetch(`${DRIVE_API}/files?${params}`, {
      headers: { authorization: `Bearer ${accessToken}` },
      signal,
    });
    if (!response.ok) throw new Error("SELECTED_LIST_DRIVE_FAILED");
    const data = await response.json().catch(() => ({}));
    files.push(...(Array.isArray(data?.files) ? data.files : []));
    pageToken = safeText(data?.nextPageToken, 500);
  } while (pageToken && files.length < 500);
  return files.slice(0, 500);
}

async function listSelectedTree(rootFolderId: string, accessToken: string, signal?: AbortSignal) {
  const result: any[] = [];
  const queue = [{ id: rootFolderId, path: "", depth: 0 }];
  while (queue.length && result.length < 500) {
    const current = queue.shift()!;
    const children = await listDriveChildren(current.id, accessToken, signal);
    for (const item of children) {
      if (result.length >= 500) break;
      const isFolder = safeText(item?.mimeType, 200) === DRIVE_FOLDER_MIME;
      const name = safeText(item?.name, 300) || (isFolder ? "Pasta" : "Arquivo");
      const path = current.path ? `${current.path}/${name}` : name;
      result.push({
        id: safeText(item?.id, 200),
        name,
        mimeType: safeText(item?.mimeType, 200),
        size: Number(item?.size || 0),
        modifiedTime: safeText(item?.modifiedTime, 80),
        isFolder,
        folderPath: current.path,
        path,
        canDownload: item?.capabilities?.canDownload !== false,
      });
      if (isFolder && current.depth < 3) queue.push({ id: safeText(item?.id, 200), path, depth: current.depth + 1 });
    }
  }
  return result;
}

async function fileInsideFolder(fileId: string, rootFolderId: string, accessToken: string, signal?: AbortSignal) {
  const queue = [fileId];
  const visited = new Set<string>();
  for (let depth = 0; queue.length && depth < 8; depth += 1) {
    const next: string[] = [];
    for (const id of queue) {
      if (!id || visited.has(id)) continue;
      visited.add(id);
      const metadata = await driveMetadata(id, accessToken, signal);
      if (!metadata || metadata?.trashed === true) continue;
      const parents = Array.isArray(metadata?.parents) ? metadata.parents.map((item: any) => safeText(item, 200)).filter(Boolean) : [];
      if (parents.includes(rootFolderId)) return { allowed: true, metadata: id === fileId ? metadata : await driveMetadata(fileId, accessToken, signal) };
      next.push(...parents);
    }
    queue.splice(0, queue.length, ...next);
  }
  return { allowed: false, metadata: null };
}

async function selectedPortalContext(entities: any, token: string, session: string, cycleId: string) {
  const shares = await entities.CycleShare.filter({ token, enabled: true }, "created_at", 20).catch(() => []);
  const share = Array.isArray(shares) ? shares[0] : null;
  if (!share) return { error: jsonError(404, "Este link não está mais disponível.", "SELECTED_SHARE_NOT_FOUND") };

  const empresaId = safeText(share.empresa_id, 120);
  const anchorCycleId = safeText(share.cycle_id, 120);
  const [anchorCycle, cycle] = await Promise.all([
    entities.CicloMensal.get(anchorCycleId).catch(() => null),
    entities.CicloMensal.get(cycleId).catch(() => null),
  ]);
  const clientId = safeText(share.client_id || anchorCycle?.cliente_id, 120);
  if (
    !cycle
    || safeText(cycle?.empresa_id, 120) !== empresaId
    || safeText(cycle?.cliente_id, 120) !== clientId
  ) {
    return { error: jsonError(404, "Takes brutos indisponíveis neste portal.", "SELECTED_CYCLE_NOT_FOUND") };
  }

  const credentials = await entities.ClientPortalCredential
    .filter({ empresa_id: empresaId, cliente_id: clientId }, "-pin_updated_at", 100)
    .catch(() => []);
  const credential = preferredPortalCredential(credentials);
  const securitySecret = portalPinSecret();
  const sessionValid = credential?.pin_updated_at && securitySecret
    ? await verifyPortalSession(session, { token, clientId, cycleId: anchorCycleId, pinUpdatedAt: credential.pin_updated_at }, securitySecret)
    : false;
  if (!sessionValid) return { error: jsonError(401, "Informe o PIN para acessar os takes brutos.", "SELECTED_PIN_REQUIRED") };

  const rootFolderId = safeText(cycle?.driveProjetosFolderId, 300);
  if (!rootFolderId) return { error: jsonError(404, "Nenhum take bruto disponível neste ciclo.", "SELECTED_FOLDER_NOT_FOUND") };

  return { empresaId, clientId, anchorCycleId, cycle, rootFolderId };
}

async function streamSelectedFile(request: Request, metadata: any, fileId: string, accessToken: string, download: boolean) {
  if (metadata?.capabilities?.canDownload === false) {
    return jsonError(403, "Este arquivo não permite download.", "SELECTED_DOWNLOAD_DISABLED");
  }
  const headers = mediaHeaders(metadata, download ? "attachment" : "inline");
  const range = safeText(request.headers.get("range"), 220);
  const upstreamHeaders: Record<string, string> = { authorization: `Bearer ${accessToken}` };
  if (range) upstreamHeaders.range = range;
  const upstream = await fetch(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    { headers: upstreamHeaders, signal: request.signal },
  );
  if (upstream.status === 416) {
    const size = Number(metadata?.size || 0);
    headers.delete("content-length");
    headers.set("content-range", upstream.headers.get("content-range") || `bytes */${Math.max(0, size)}`);
    return new Response(null, { status: 416, headers });
  }
  if (!upstream.ok && upstream.status !== 206) {
    return jsonError(upstream.status || 502, "Não foi possível carregar este take agora.", "SELECTED_UPSTREAM_FAILED");
  }
  for (const name of ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified"]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(request.method === "HEAD" ? null : upstream.body, { status: upstream.status, headers });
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
    const session = safeText(requestUrl.searchParams.get("session"), 2000);
    const mode = safeText(requestUrl.searchParams.get("mode"), 30) || "media";
    const scope = safeText(requestUrl.searchParams.get("scope"), 30);

    const base44 = createClientFromRequest(request);
    const entities = base44.asServiceRole.entities;

    if (scope === "selected") {
      const cycleId = safeText(requestUrl.searchParams.get("cycleId"), 120);
      if (!token || !session || !cycleId || !validPortalToken(token) || !validRecordId(cycleId)) {
        return jsonError(400, "Acesso aos takes brutos inválido.", "SELECTED_CONTEXT_REQUIRED");
      }
      if (!allowMediaRequest(request, token, cycleId, "selected:" + mode)) {
        return jsonError(429, "Muitas solicitações. Tente novamente em instantes.", "SELECTED_RATE_LIMITED");
      }

      const context = await selectedPortalContext(entities, token, session, cycleId);
      if ((context as any)?.error) return (context as any).error;
      const empresaId = safeText((context as any).empresaId, 120);
      const rootFolderId = safeText((context as any).rootFolderId, 300);
      const { accessToken } = await getCompanyGoogleAccess({ entities, empresaId, requireService: "drive" });

      if (mode === "list") {
        const items = await listSelectedTree(rootFolderId, accessToken, request.signal);
        return Response.json({
          ok: true,
          items,
          total: items.filter((item: any) => !item.isFolder).length,
          truncated: items.length >= 500,
        }, { headers: securityHeaders({ "cache-control": "private, max-age=15" }) });
      }

      const fileId = safeText(requestUrl.searchParams.get("fileId"), 200);
      if (!fileId || !validRecordId(fileId)) {
        return jsonError(400, "Arquivo inválido.", "SELECTED_FILE_REQUIRED");
      }
      const membership = await fileInsideFolder(fileId, rootFolderId, accessToken, request.signal);
      if (!membership.allowed || !membership.metadata || membership.metadata?.trashed === true) {
        return jsonError(404, "Este arquivo não pertence aos takes brutos deste ciclo.", "SELECTED_FILE_NOT_ALLOWED");
      }
      if (safeText(membership.metadata?.mimeType, 200) === DRIVE_FOLDER_MIME) {
        return jsonError(400, "Selecione um arquivo para visualizar.", "SELECTED_FILE_IS_FOLDER");
      }
      return await streamSelectedFile(request, membership.metadata, fileId, accessToken, mode === "download");
    }

    if (!token || !pieceId || !session || !validPortalToken(token) || !validRecordId(pieceId)) {
      return jsonError(400, "Link de mídia inválido.", "MEDIA_CONTEXT_REQUIRED");
    }
    if (!allowMediaRequest(request, token, pieceId, mode)) {
      return jsonError(429, "Muitas solicitações. Tente novamente em instantes.", "MEDIA_RATE_LIMITED");
    }

    const contextKey = `${token}:${pieceId}`;
    const cachedContext = contextCache.get(contextKey);
    let empresaId = "";
    let cycleId = "";
    let anchorCycleId = "";
    let clientId = "";
    let link = "";

    if (cachedContext && cachedContext.expiresAt > Date.now()) {
      ({ empresaId, cycleId, anchorCycleId, clientId, link } = cachedContext);
    } else {
      const [shares, piece] = await Promise.all([
        entities.CycleShare.filter({ token, enabled: true }, "created_at", 20).catch(() => []),
        entities.PecaConteudo.get(pieceId).catch(() => null),
      ]);
      const share = Array.isArray(shares) ? shares[0] : null;
      if (!share) return jsonError(404, "Este link não está mais disponível.", "MEDIA_SHARE_NOT_FOUND");

      empresaId = safeText(share.empresa_id, 120);
      anchorCycleId = safeText(share.cycle_id, 120);
      const anchorCycle = await entities.CicloMensal.get(anchorCycleId).catch(() => null);
      clientId = safeText(share.client_id || anchorCycle?.cliente_id, 120);
      cycleId = safeText(piece?.ciclo_mensal_id, 120);
      if (
        !piece
        || String(piece.empresa_id || "") !== empresaId
        || safeText(piece.cliente_id, 120) !== clientId
      ) {
        return jsonError(404, "Entregável não encontrado neste portal.", "MEDIA_PIECE_NOT_FOUND");
      }

      const pieceStatus = safeText(piece.status_da_peca, 80);
      if (!["aguardando_aprovacao", "aprovacao", "aprovado", "publicado"].includes(pieceStatus)) {
        return jsonError(404, "Mídia indisponível para este entregável.", "MEDIA_NOT_RELEASED");
      }

      const credentials = await entities.ClientPortalCredential.filter({ empresa_id: empresaId, cliente_id: clientId }, "-pin_updated_at", 100).catch(() => []);
      const credential = preferredPortalCredential(credentials);
      const securitySecret = portalPinSecret();
      const sessionValid = credential?.pin_updated_at && securitySecret
        ? await verifyPortalSession(session, { token, clientId, cycleId: anchorCycleId, pinUpdatedAt: credential.pin_updated_at }, securitySecret)
        : false;
      if (!sessionValid) return jsonError(401, "Informe o PIN para acessar esta mídia.", "MEDIA_PIN_REQUIRED");

      link = safeText(piece.link_do_arquivo, 5000);
      contextCache.set(contextKey, {
        expiresAt: Date.now() + CONTEXT_CACHE_TTL_MS,
        empresaId,
        cycleId,
        anchorCycleId,
        clientId,
        link,
      });
      if (contextCache.size > 300) {
        const now = Date.now();
        for (const [key, value] of contextCache) {
          if (value.expiresAt <= now) contextCache.delete(key);
        }
      }
    }
    if (cachedContext && cachedContext.expiresAt > Date.now()) {
      const piece = await entities.PecaConteudo.get(pieceId).catch(() => null);
      const credentials = piece ? await entities.ClientPortalCredential.filter({ empresa_id: empresaId, cliente_id: clientId }, "-pin_updated_at", 100).catch(() => []) : [];
      const credential = preferredPortalCredential(credentials);
      const securitySecret = portalPinSecret();
      const sessionValid = piece && safeText(piece.cliente_id, 120) === clientId && credential?.pin_updated_at && securitySecret
        ? await verifyPortalSession(session, { token, clientId, cycleId: anchorCycleId, pinUpdatedAt: credential.pin_updated_at }, securitySecret)
        : false;
      if (!sessionValid) return jsonError(401, "Informe o PIN para acessar esta mídia.", "MEDIA_PIN_REQUIRED");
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
      const thumbnailHeaders = new Headers(securityHeaders({
        "content-type": thumbnail.headers.get("content-type") || "image/jpeg",
        "cache-control": "private, max-age=300",
        "server-timing": `auth;dur=${Math.max(0, thumbStartedAt - startedAt)}, drive;dur=${Math.max(0, Date.now() - thumbStartedAt)}`,
      }));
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
