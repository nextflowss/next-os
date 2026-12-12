import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canPerform, normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";
import { GoogleWorkspaceError, getCompanyGoogleAccess, googleText } from "../../shared/google-workspace.ts";
import { appendDiagnosticEvent, diagnosticCode, diagnosticMessage } from "../../shared/diagnostic-events.ts";

const DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3/files";
const DRIVE_FILES_API = "https://www.googleapis.com/drive/v3/files";
const MAX_FILE_BYTES = 250 * 1024 * 1024;
const MAX_RESUMABLE_FILE_BYTES = 5 * 1024 * 1024 * 1024 * 1024;

const TARGETS = new Set(["scripts", "raw_video", "raw_photos", "projects", "deliverables", "deliverables_flyer", "deliverables_video", "project_materials", "project_deliverables", "assets"]);

type UploadDriveFileDependencies = {
  createClient: (request: Request) => any;
  fetch?: typeof fetch;
  now?: () => Date;
  log?: (event: Record<string, unknown>) => void;
};

const defaultDependencies: UploadDriveFileDependencies = { createClient: createClientFromRequest };

class SafeFunctionError extends Error {
  status: number;
  code: string;
  googleStatus = 0;
  googleReason = "";
  constructor(status: number, message: string, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function googleUploadFailure(response: Response, payload: any, fallback: string, code: string) {
  const status = Number(response?.status || 503);
  const reason = diagnosticCode(payload?.error?.errors?.[0]?.reason || payload?.error?.status || "GOOGLE_REQUEST_REJECTED");
  const failure = new SafeFunctionError(
    status >= 400 && status < 600 ? status : 503,
    diagnosticMessage(googleText(payload?.error?.message, 300) || fallback),
    code,
  );
  failure.googleStatus = status;
  failure.googleReason = reason;
  return failure;
}

function errorResponse(error: SafeFunctionError, correlationId = "", stage = "") {
  return Response.json({
    error: error.message, code: error.code,
    correlation_id: correlationId, etapa: stage,
    google_status: error.googleStatus, google_motivo: error.googleReason,
  }, { status: error.status });
}

function sanitizeFileName(value: unknown) {
  return String(value || "arquivo")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180) || "arquivo";
}

function sanitizeUploadId(value: unknown) {
  return String(value || "")
    .replace(/[^a-zA-Z0-9:_-]/g, "")
    .slice(0, 140);
}

function fileExtension(value: unknown) {
  const match = String(value || "").trim().match(/(\.[a-zA-Z0-9]{1,12})$/);
  return match?.[1] || "";
}

function managedPieceFileName(peca: any, originalName: unknown, index = 0, total = 1) {
  const base = sanitizeFileName(peca?.nome_peca || "Entregável").replace(/\.[a-zA-Z0-9]{1,12}$/i, "");
  const suffix = total > 1 ? ` - ${String(index + 1).padStart(2, "0")}` : "";
  return sanitizeFileName(`${base}${suffix}${fileExtension(originalName)}`);
}

function escapeDriveQueryValue(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function multipartRelated(metadata: Record<string, unknown>, file: File) {
  const boundary = `nextos_${crypto.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}`}`;
  const contentType = file.type || "application/octet-stream";
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    JSON.stringify(metadata),
    `\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`,
    file,
    `\r\n--${boundary}--`,
  ], { type: `multipart/related; boundary=${boundary}` });
  return { body, contentType: body.type };
}

async function readJson(response: Response): Promise<any> {
  const raw = await response.text().catch(() => "");
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

function driveItemIdFromUrl(value: unknown) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (!url.hostname.endsWith("drive.google.com")) return "";
    const fileMatch = url.pathname.match(/\/file\/d\/([^/]+)/);
    if (fileMatch?.[1]) return decodeURIComponent(fileMatch[1]);
    const folderMatch = url.pathname.match(/\/drive\/folders\/([^/]+)/);
    if (folderMatch?.[1]) return decodeURIComponent(folderMatch[1]);
    return String(url.searchParams.get("id") || "").trim();
  } catch {
    return "";
  }
}

async function findExistingUpload(options: {
  fetchImpl: typeof fetch;
  accessToken: string;
  parentId: string;
  uploadId: string;
  clienteId: string;
  cicloId: string;
  projetoId?: string;
  target: string;
  pecaId?: string;
  tarefaId?: string;
}) {
  if (!options.uploadId) return null;
  const q = [
    `'${escapeDriveQueryValue(options.parentId)}' in parents`,
    "trashed = false",
    `appProperties has { key='nextos_upload_id' and value='${escapeDriveQueryValue(options.uploadId)}' }`,
  ].join(" and ");
  const params = new URLSearchParams({
    q,
    fields: "files(id,name,mimeType,size,webViewLink,thumbnailLink,appProperties)",
    pageSize: "10",
    spaces: "drive",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  const response = await options.fetchImpl(`${DRIVE_FILES_API}?${params}`, {
    headers: { authorization: `Bearer ${options.accessToken}` },
  });
  const payload = await readJson(response);
  if (!response.ok) return null;
  const items = Array.isArray(payload?.files) ? payload.files : [];
  return items.find((item: any) => {
    const props = item?.appProperties || {};
    return String(props.nextos_upload_id || "") === options.uploadId
      && String(props.nextos_client_id || "") === options.clienteId
      && String(props.nextos_cycle_id || "") === options.cicloId
      && String(props.nextos_project_id || "") === String(options.projetoId || "")
      && String(props.nextos_target || "") === options.target
      && (!options.pecaId || String(props.nextos_piece_id || "") === options.pecaId)
      && (!options.tarefaId || String(props.nextos_task_id || "") === options.tarefaId);
  }) || null;
}

async function findLatestManagedPieceUpload(options: {
  fetchImpl: typeof fetch;
  accessToken: string;
  parentId: string;
  clienteId: string;
  cicloId: string;
  projetoId?: string;
  target: string;
  pecaId: string;
}) {
  if (!options.pecaId) return null;
  const q = [
    `'${escapeDriveQueryValue(options.parentId)}' in parents`,
    "trashed = false",
    `appProperties has { key='nextos_piece_id' and value='${escapeDriveQueryValue(options.pecaId)}' }`,
  ].join(" and ");
  const params = new URLSearchParams({
    q,
    fields: "files(id,name,mimeType,size,webViewLink,thumbnailLink,modifiedTime,appProperties)",
    orderBy: "modifiedTime desc",
    pageSize: "20",
    spaces: "drive",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  const response = await options.fetchImpl(`${DRIVE_FILES_API}?${params}`, {
    headers: { authorization: `Bearer ${options.accessToken}` },
  });
  const payload = await readJson(response);
  if (!response.ok) return null;
  const items = Array.isArray(payload?.files) ? payload.files : [];
  return items.find((item: any) => {
    const props = item?.appProperties || {};
    return props.nextos_bundle_state !== "pending"
      && String(props.nextos_piece_id || "") === options.pecaId
      && String(props.nextos_client_id || "") === options.clienteId
      && String(props.nextos_cycle_id || "") === options.cicloId
      && String(props.nextos_project_id || "") === String(options.projetoId || "")
      && String(props.nextos_target || "") === options.target;
  }) || null;
}

async function trashPreviousManagedPieceItem(options: {
  fetchImpl: typeof fetch;
  accessToken: string;
  previousUrl: string;
  newFileId: string;
  pecaId: string;
  clienteId: string;
  cicloId: string;
  projetoId?: string;
}) {
  const previousFileId = driveItemIdFromUrl(options.previousUrl);
  if (!previousFileId) return { trashed: false, skipped: true, reason: "invalid_or_external_link" };
  if (previousFileId === options.newFileId) return { trashed: false, skipped: true, reason: "same_file" };

  const metadataResponse = await options.fetchImpl(`${DRIVE_FILES_API}/${encodeURIComponent(previousFileId)}?fields=id,trashed,appProperties&supportsAllDrives=true`, {
    headers: { authorization: `Bearer ${options.accessToken}` },
  });
  const metadata = await readJson(metadataResponse);
  if (!metadataResponse.ok || !metadata?.id) return { trashed: false, skipped: true, reason: "unavailable" };
  if (metadata?.trashed === true) return { trashed: false, skipped: true, reason: "already_trashed" };

  const props = metadata.appProperties || {};
  const managedByNextOS = String(props.nextos_piece_id || "") === options.pecaId
    && String(props.nextos_client_id || "") === options.clienteId
    && String(props.nextos_cycle_id || "") === options.cicloId
    && String(props.nextos_project_id || "") === String(options.projetoId || "");
  if (!managedByNextOS) return { trashed: false, skipped: true, reason: "not_managed_by_nextos" };

  const trashResponse = await options.fetchImpl(`${DRIVE_FILES_API}/${encodeURIComponent(previousFileId)}?supportsAllDrives=true`, {
    method: "PATCH",
    headers: { authorization: `Bearer ${options.accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({ trashed: true }),
  });
  if (!trashResponse.ok) return { trashed: false, skipped: false, reason: "trash_failed" };
  return { trashed: true, skipped: false, reason: "trashed" };
}

async function createPieceBundleFolder(options: {
  fetchImpl: typeof fetch;
  accessToken: string;
  parentId: string;
  name: string;
  clienteId: string;
  cicloId: string;
  projetoId?: string;
  pecaId: string;
  uploadId?: string;
  target: string;
}) {
  const params = new URLSearchParams({ fields: "id,name,mimeType,webViewLink,appProperties", supportsAllDrives: "true" });
  const response = await options.fetchImpl(`${DRIVE_FILES_API}?${params}`, {
    method: "POST",
    headers: { authorization: `Bearer ${options.accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({
      name: sanitizeFileName(options.name),
      mimeType: "application/vnd.google-apps.folder",
      parents: [options.parentId],
      appProperties: {
        nextos_client_id: options.clienteId,
        nextos_cycle_id: options.cicloId,
        ...(options.projetoId ? { nextos_project_id: options.projetoId } : {}),
        nextos_piece_id: options.pecaId,
        nextos_target: options.target,
        nextos_bundle: "true",
      nextos_bundle_state: "pending",
        ...(options.uploadId ? { nextos_upload_id: options.uploadId } : {}),
      },
    }),
  });
  const created = await readJson(response);
  if (!response.ok || !created?.id) throw new SafeFunctionError(503, "Não foi possível criar a pasta do entregável no Google Drive.", "DRIVE_BUNDLE_FOLDER_FAILED");
  return created;
}

async function uploadOneFile(options: {
  fetchImpl: typeof fetch;
  accessToken: string;
  file: File;
  parentId: string;
  clienteId: string;
  cicloId: string;
  projetoId?: string;
  target: string;
  pecaId?: string;
  tarefaId?: string;
  uploadId?: string;
  storedName?: string;
  photoHash?: string;
}) {
  const fileName = sanitizeFileName(options.storedName || options.file.name);
  const metadata = {
    name: fileName,
    mimeType: options.file.type || "application/octet-stream",
    parents: [options.parentId],
    appProperties: {
      nextos_client_id: options.clienteId,
      nextos_cycle_id: options.cicloId,
      ...(options.projetoId ? { nextos_project_id: options.projetoId } : {}),
      nextos_target: options.target,
      ...(options.pecaId ? { nextos_piece_id: options.pecaId } : {}),
      ...(options.tarefaId ? { nextos_task_id: options.tarefaId } : {}),
      ...(options.uploadId ? { nextos_upload_id: options.uploadId } : {}),
      ...(options.photoHash ? { nextos_photo_hash: options.photoHash } : {}),
    },
  };
  const multipart = multipartRelated(metadata, options.file);
  const params = new URLSearchParams({ uploadType: "multipart", fields: "id,name,mimeType,size,webViewLink,thumbnailLink,appProperties", supportsAllDrives: "true" });
  const response = await options.fetchImpl(`${DRIVE_UPLOAD_API}?${params}`, {
    method: "POST",
    headers: { authorization: `Bearer ${options.accessToken}`, "content-type": multipart.contentType },
    body: multipart.body,
  });
  const uploaded = await readJson(response);
  if (!response.ok || !uploaded?.id) {
    throw googleUploadFailure(response, uploaded,
      "Não foi possível enviar o arquivo ao Google Drive.", "DRIVE_UPLOAD_FAILED");
  }
  return uploaded;
}

const PHOTO_FOLDER_MIME = "application/vnd.google-apps.folder";
const activePhotoUploads = new Set<string>();

function linkedPhotoFolderId(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "drive.google.com"
      ? url.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([a-zA-Z0-9_-]+)\/?$/)?.[1] || "" : "";
  } catch { return ""; }
}

type PhotoUploadOptions = {
  base44: any; user: any; empresaId: string; clienteId: string; cicloId: string; projetoId: string;
  target: string; folderId: string; accessToken: string; uploadId: string;
  peca: any; files: File[]; fetchImpl: typeof fetch; now: () => Date;
};

async function listPhotoChildren(options: PhotoUploadOptions, parentId: string, folders = false) {
  const items: any[] = [];
  let pageToken = "";
  let pageCount = 0;
  do {
    if (++pageCount > 50) throw new SafeFunctionError(409, "A listagem da pasta não terminou.", "DRIVE_PHOTO_LIST_INCOMPLETE");
    const query = [`'${escapeDriveQueryValue(parentId)}' in parents`, "trashed = false",
      folders ? `mimeType = '${PHOTO_FOLDER_MIME}'` : "mimeType contains 'image/'"].join(" and ");
    const params = new URLSearchParams({
      q: query, fields: "nextPageToken,incompleteSearch,files(id,name,mimeType,parents,trashed,appProperties)",
      pageSize: "100", supportsAllDrives: "true", includeItemsFromAllDrives: "true",
      ...(pageToken ? { pageToken } : {}),
    });
    const response = await options.fetchImpl(`${DRIVE_FILES_API}?${params}`, {
      headers: { authorization: `Bearer ${options.accessToken}` },
    });
    const body = await readJson(response);
    if (!response.ok || body?.incompleteSearch || !Array.isArray(body?.files)) {
      throw new SafeFunctionError(503, "Não foi possível conferir a pasta de fotos no Drive.", "DRIVE_PHOTO_LIST_FAILED");
    }
    items.push(...body.files.filter((item: any) => item?.id && item.trashed !== true
      && item.parents?.includes(parentId) && (folders ? item.mimeType === PHOTO_FOLDER_MIME : String(item.mimeType || "").startsWith("image/"))));
    const next = String(body.nextPageToken || "");
    if (next && (pageToken === next || items.length > 5000)) {
      throw new SafeFunctionError(409, "A pasta é grande demais para conferir o álbum com segurança.", "DRIVE_PHOTO_LIST_INCOMPLETE");
    }
    pageToken = next;
  } while (pageToken);
  return items;
}

async function appendPhotoDelivery(options: PhotoUploadOptions) {
  const { base44, user, empresaId, clienteId, cicloId, projetoId, target, folderId, accessToken, uploadId,
    peca, files, fetchImpl, now } = options;
  const pecaId = String(peca.id);
  const lockKey = JSON.stringify([empresaId, pecaId]);
  if (activePhotoUploads.has(lockKey)) {
    throw new SafeFunctionError(409, "Já há fotos sendo enviadas para este álbum. Aguarde antes de reenviar.", "DRIVE_PHOTO_BUSY");
  }
  activePhotoUploads.add(lockKey);
  try {
    if (files.some(file => !file.type.startsWith("image/"))) {
      throw new SafeFunctionError(400, "Selecione somente imagens para este álbum.", "INVALID_PHOTO_FILE");
    }
    const entities = base44.asServiceRole.entities;
    const activePiece = async () => {
      const current = await entities.PecaConteudo.get(pecaId).catch(() => null);
      if (!current || [current.empresa_id, current.cliente_id, current.ciclo_mensal_id, current.projeto_id].map(v => String(v || "")).join("\u001f")
        !== [empresaId, clienteId, cicloId, projetoId].join("\u001f") || current.tipo_de_peca !== "foto"
        || current.arquivado === true || current.status_da_peca === "cancelado") {
        throw new SafeFunctionError(409, "O entregável não está disponível para receber fotos.", "DRIVE_PHOTO_DELIVERY_UNAVAILABLE");
      }
      return current;
    };
    const startingPiece = await activePiece();
    const previousUrl = String(startingPiece.link_do_arquivo || "").trim();
    const albumName = projetoId && (startingPiece.controle_entregavel === "lote" || Number(startingPiece.quantidade_total || 0) > 1)
      ? "Imagens" : [String(startingPiece.nome_peca || "Entregável").trim(), String(startingPiece.tema_titulo || "").trim()].filter(Boolean).join(" - ");
    const storedAlbumName = sanitizeFileName(albumName);
    let album;
    if (previousUrl) {
      const previousId = linkedPhotoFolderId(previousUrl);
      if (!previousId) throw new SafeFunctionError(409, "O vínculo atual não aponta para um álbum. Confira o vínculo antes de acrescentar fotos.", "DRIVE_PHOTO_LINK_CHECK");
      const response = await fetchImpl(`${DRIVE_FILES_API}/${encodeURIComponent(previousId)}?fields=id,name,mimeType,parents,trashed,appProperties&supportsAllDrives=true`,
        { headers: { authorization: `Bearer ${accessToken}` } });
      album = await readJson(response);
      const props = album?.appProperties || {};
      if (!response.ok || album?.id !== previousId || album.trashed === true || album.mimeType !== PHOTO_FOLDER_MIME
        || !album.parents?.includes(folderId)
        || [[props.nextos_piece_id, pecaId], [props.nextos_client_id, clienteId], [props.nextos_cycle_id, cicloId],
          [props.nextos_project_id, projetoId], [props.nextos_target, target]].some(([tag, expected]) => tag && tag !== expected)) {
        throw new SafeFunctionError(409, "O álbum vinculado não pôde ser confirmado na pasta final deste entregável. Nenhum arquivo foi substituído.", "DRIVE_PHOTO_LINK_CHECK");
      }
    } else {
      const folders = await listPhotoChildren(options, folderId, true);
      const owned = folders.filter(item => {
        const props = item.appProperties || {};
        return props.nextos_piece_id === pecaId && props.nextos_client_id === clienteId
          && String(props.nextos_cycle_id || "") === cicloId && String(props.nextos_project_id || "") === projetoId
          && props.nextos_target === target;
      });
      if (owned.length > 1 || (!owned.length && folders.some(folder => folder.name === storedAlbumName))) {
        throw new SafeFunctionError(409, "Já existe uma pasta de fotos possível. Confirme o vínculo antes de acrescentar arquivos.", "DRIVE_PHOTO_ALBUM_AMBIGUOUS");
      }
      album = owned[0] || await createPieceBundleFolder({
        fetchImpl, accessToken, parentId: folderId, name: storedAlbumName, clienteId, cicloId, projetoId, pecaId, uploadId, target,
      });
    }
    const fileId = String(album.id);
    const webViewLink = `https://drive.google.com/drive/folders/${encodeURIComponent(fileId)}`;
    const currentLink = async () => String((await activePiece()).link_do_arquivo || "").trim();
    const verifyUnchanged = (link: string) => {
      if (link !== previousUrl && linkedPhotoFolderId(link) !== fileId) {
        throw new SafeFunctionError(409, "O vínculo mudou durante o envio. Confira o álbum atual antes de reenviar.", "DRIVE_PHOTO_LINK_CHANGED");
      }
    };
    verifyUnchanged(await currentLink());
    const existing = await listPhotoChildren(options, fileId);
    const knownHashes = new Set(existing.map(item => String(item.appProperties?.nextos_photo_hash || "")).filter(Boolean));
    const saved: any[] = [];
    for (const file of files) {
      const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
      const photoHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
      if (knownHashes.has(photoHash)) continue;
      saved.push(await uploadOneFile({ fetchImpl, accessToken, file, parentId: fileId, clienteId, cicloId,
        projetoId, target, pecaId, uploadId, photoHash }));
      knownHashes.add(photoHash);
    }

    const providerItems = await listPhotoChildren(options, fileId);
    const distinctIds = new Set([...providerItems, ...saved].map(item => String(item.id)));
    const latest = await activePiece();
    verifyUnchanged(String(latest.link_do_arquivo || "").trim());
    const planned = Math.max(1, Math.trunc(Number(latest.quantidade_total) || 1));
    const completed = Math.min(planned, distinctIds.size);
    const currentStatus = String(latest.status_da_peca || "producao");
    const statusAdvanced = completed === planned && latest.status_override_ativo !== true
      && !["aguardando_aprovacao", "aprovado", "publicado", "cancelado"].includes(currentStatus);
    if (album.appProperties?.nextos_bundle_state === "pending") {
      const confirmed = await fetchImpl(`${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
        method: "PATCH",
        headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
        body: JSON.stringify({ appProperties: { ...album.appProperties, nextos_bundle_state: "complete" } }),
      });
      if (!confirmed.ok) throw new SafeFunctionError(503, "As fotos foram preservadas, mas o álbum ainda não foi confirmado. Tente sincronizar novamente.", "DRIVE_BUNDLE_CONFIRM_FAILED");
    }
    await entities.PecaConteudo.update(pecaId, {
      link_do_arquivo: webViewLink,
      quantidade_concluida: completed,
      ...(statusAdvanced ? { status_da_peca: "aguardando_aprovacao", publicado: false, status_source: "automatico",
        status_override_ativo: false, status_override_por: "", status_override_em: "",
        status_automatico_calculado: "aguardando_aprovacao", status_recalculado_em: now().toISOString(),
        status_recalculo_motivo: "final_file_uploaded" } : {}),
    });
    if (saved.length || statusAdvanced) await appendAudit(base44, user, empresaId, "PecaConteudo", pecaId, target, fileId, now(), false,
      statusAdvanced ? { from: currentStatus, to: "aguardando_aprovacao" } : null).catch(() => undefined);
    return { ok: true, fileId, fileName: String(album.name || storedAlbumName), mimeType: PHOTO_FOLDER_MIME,
      size: files.reduce((total, file) => total + file.size, 0),
      fileCount: saved.length, itemKind: "folder", webViewLink, thumbnailLink: "", folderId, target, uploadId, statusAdvanced,
      albumImageCount: distinctIds.size, completedCount: completed, plannedCount: planned,
      deduplicated: saved.length !== files.length, previousFileTrashed: false, replacementWarning: "" };
  } finally {
    activePhotoUploads.delete(lockKey);
  }
}

function folderForTarget(target: string, cliente: any, ciclo: any, projeto: any) {
  const map: Record<string, string> = {
    scripts: String(ciclo?.driveRoteirosFolderId || ""),
    raw_video: String(projeto ? projeto.driveBrutosVideosFolderId || "" : ciclo?.driveVideoFolderId || ""),
    raw_photos: String(projeto ? projeto.driveBrutosImagensFolderId || "" : ciclo?.driveFotosFolderId || ""),
    projects: String(ciclo?.driveProjetosFolderId || ""),
    deliverables: String(ciclo?.driveEntregaveisFolderId || ciclo?.driveEntregaveisVideoFolderId || ciclo?.driveEntregaveisFlyerFolderId || ""),
    deliverables_flyer: String(ciclo?.driveEntregaveisFolderId || ciclo?.driveEntregaveisFlyerFolderId || ""),
    deliverables_video: String(ciclo?.driveEntregaveisFolderId || ciclo?.driveEntregaveisVideoFolderId || ""),
    project_materials: String(projeto?.driveMateriaisFolderId || ""),
    project_deliverables: String(projeto?.driveEntregaveisFolderId || ""),
    assets: String(cliente?.driveAtivosFixosFolderId || ""),
  };
  return map[target] || "";
}

function canUpload(user: any) {
  const role = normalizeRole(user?.nextos_profile?.papel);
  if (!role || !["admin", "producao"].includes(role)) return false;
  return canPerform(user?.nextos_profile, "update", "Tarefa") || canPerform(user?.nextos_profile, "update", "PecaConteudo");
}

function isFinalTarget(target: string) {
  return ["deliverables", "deliverables_flyer", "deliverables_video", "project_deliverables"].includes(target);
}

async function resolveUploadContext(options: {
  entities: any;
  empresaId: string;
  clienteId: string;
  cicloId: string;
  projetoId: string;
  pecaId: string;
  tarefaId: string;
}) {
  const { entities, empresaId, clienteId, cicloId, projetoId, pecaId, tarefaId } = options;
  const [cliente, ciclo, projeto, peca, tarefa] = await Promise.all([
    entities.Cliente.get(clienteId).catch(() => null),
    cicloId ? entities.CicloMensal.get(cicloId).catch(() => null) : Promise.resolve(null),
    projetoId ? entities.Projeto.get(projetoId).catch(() => null) : Promise.resolve(null),
    pecaId ? entities.PecaConteudo.get(pecaId).catch(() => null) : Promise.resolve(null),
    tarefaId ? entities.Tarefa.get(tarefaId).catch(() => null) : Promise.resolve(null),
  ]);
  if (!cliente || (cicloId && !ciclo) || (projetoId && !projeto) || (pecaId && !peca) || (tarefaId && !tarefa)) {
    throw new SafeFunctionError(404, "Não foi possível localizar o contexto do upload.", "CONTEXT_NOT_FOUND");
  }
  if ([cliente, ...(ciclo ? [ciclo] : []), ...(projeto ? [projeto] : []), ...(peca ? [peca] : []), ...(tarefa ? [tarefa] : [])].some((record: any) => String(record?.empresa_id || "") !== empresaId)) {
    throw new SafeFunctionError(404, "Não foi possível localizar o contexto do upload.", "CONTEXT_NOT_FOUND");
  }
  if (ciclo && String(ciclo.cliente_id || "") !== clienteId) throw new SafeFunctionError(400, "O ciclo não pertence ao cliente informado.", "INVALID_RELATIONSHIP");
  if (projeto && String(projeto.cliente_id || "") !== clienteId) throw new SafeFunctionError(400, "O projeto não pertence ao cliente informado.", "INVALID_RELATIONSHIP");
  if (peca && (String(peca.cliente_id || "") !== clienteId || String(peca.ciclo_mensal_id || "") !== cicloId || String(peca.projeto_id || "") !== projetoId)) {
    throw new SafeFunctionError(400, "O entregável não pertence ao contexto informado.", "INVALID_RELATIONSHIP");
  }
  if (tarefa && ((tarefa.cliente_id && String(tarefa.cliente_id) !== clienteId) || String(tarefa.ciclo_mensal_id || "") !== cicloId || String(tarefa.projeto_id || "") !== projetoId)) {
    throw new SafeFunctionError(400, "A tarefa não pertence ao contexto informado.", "INVALID_RELATIONSHIP");
  }
  return { cliente, ciclo, projeto, peca, tarefa };
}

async function driveAccessToken(entities: any, empresaId: string, fetchImpl: typeof fetch) {
  try {
    const googleAccess = await getCompanyGoogleAccess({ entities, empresaId, requireService: "drive", fetchImpl });
    return googleText(googleAccess.accessToken, 5000);
  } catch (error) {
    if (error instanceof GoogleWorkspaceError) throw new SafeFunctionError(error.status, error.message, error.code);
    throw error;
  }
}

async function initiateResumableUpload(options: {
  base44: any;
  empresaId: string;
  fetchImpl: typeof fetch;
  clienteId: string;
  cicloId: string;
  projetoId: string;
  pecaId: string;
  tarefaId: string;
  target: string;
  uploadId: string;
  originalFileName: string;
  mimeType: string;
  fileSize: number;
}) {
  const { base44, empresaId, fetchImpl, clienteId, cicloId, projetoId, pecaId, tarefaId, target, uploadId, originalFileName, mimeType, fileSize } = options;
  if (!clienteId || (!cicloId && !projetoId) || (cicloId && projetoId) || !TARGETS.has(target)) {
    throw new SafeFunctionError(400, "Cliente, contexto operacional e destino do Drive são obrigatórios.", "INVALID_CONTEXT");
  }
  if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_RESUMABLE_FILE_BYTES) {
    throw new SafeFunctionError(400, "Selecione um arquivo válido de até 5 TB.", "INVALID_FILE");
  }
  const entities = base44.asServiceRole.entities;
  const { cliente, ciclo, projeto, peca } = await resolveUploadContext({ entities, empresaId, clienteId, cicloId, projetoId, pecaId, tarefaId });
  if (peca?.tipo_de_peca === "foto" && isFinalTarget(target)) {
    throw new SafeFunctionError(400, "Envie o álbum pela tela do entregável de fotos.", "DRIVE_PHOTO_DELIVERY_REQUIRED");
  }
  const folderId = folderForTarget(target, cliente, ciclo, projeto);
  if (!folderId) throw new SafeFunctionError(409, "Sincronize a estrutura do Drive antes de enviar o arquivo.", "DRIVE_STRUCTURE_REQUIRED");
  const accessToken = await driveAccessToken(entities, empresaId, fetchImpl);
  const storedName = peca && isFinalTarget(target)
    ? managedPieceFileName(peca, originalFileName)
    : sanitizeFileName(originalFileName);
  const metadata = {
    name: storedName,
    mimeType: mimeType || "application/octet-stream",
    parents: [folderId],
    appProperties: {
      nextos_client_id: clienteId,
      nextos_cycle_id: cicloId,
      ...(projetoId ? { nextos_project_id: projetoId } : {}),
      nextos_target: target,
      ...(pecaId ? { nextos_piece_id: pecaId } : {}),
      ...(tarefaId ? { nextos_task_id: tarefaId } : {}),
      ...(uploadId ? { nextos_upload_id: uploadId } : {}),
    },
  };
  const params = new URLSearchParams({
    uploadType: "resumable",
    fields: "id,name,mimeType,size,webViewLink,thumbnailLink,parents,appProperties",
    supportsAllDrives: "true",
  });
  const initRequest: RequestInit = {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json; charset=UTF-8",
      "x-upload-content-type": mimeType || "application/octet-stream",
      "x-upload-content-length": String(fileSize),
    },
    body: JSON.stringify(metadata),
  };
  let response: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const candidate = await fetchImpl(`${DRIVE_UPLOAD_API}?${params}`, initRequest);
      const retryable = candidate.status === 429 || candidate.status >= 500;
      if (!retryable || attempt === 1) {
        response = candidate;
        break;
      }
    } catch {
      if (attempt === 1) break;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  if (!response) {
    throw new SafeFunctionError(
      503,
      "Não foi possível iniciar o envio ao Google Drive. Tente novamente.",
      "DRIVE_RESUMABLE_INIT_FAILED",
    );
  }
  const payload = await readJson(response);
  const sessionUrl = String(response.headers.get("location") || "");
  if (!response.ok || !sessionUrl) {
    throw googleUploadFailure(response, payload,
      "Não foi possível iniciar o envio ao Google Drive.", "DRIVE_RESUMABLE_INIT_FAILED");
  }
  return { ok: true, sessionUrl, fileName: storedName, folderId, target, uploadId, fileSize };
}

async function finalizeResumableUpload(options: {
  base44: any;
  user: any;
  empresaId: string;
  fetchImpl: typeof fetch;
  now: () => Date;
  clienteId: string;
  cicloId: string;
  projetoId: string;
  pecaId: string;
  tarefaId: string;
  target: string;
  uploadId: string;
  fileId: string;
}) {
  const { base44, user, empresaId, fetchImpl, now, clienteId, cicloId, projetoId, pecaId, tarefaId, target, uploadId, fileId } = options;
  if (!fileId || !clienteId || (!cicloId && !projetoId) || (cicloId && projetoId) || !TARGETS.has(target)) {
    throw new SafeFunctionError(400, "Não foi possível finalizar o upload por falta de contexto.", "INVALID_CONTEXT");
  }
  const entities = base44.asServiceRole.entities;
  const { cliente, ciclo, projeto, peca, tarefa } = await resolveUploadContext({ entities, empresaId, clienteId, cicloId, projetoId, pecaId, tarefaId });
  if (peca?.tipo_de_peca === "foto" && isFinalTarget(target)) {
    throw new SafeFunctionError(400, "Envie o álbum pela tela do entregável de fotos.", "DRIVE_PHOTO_DELIVERY_REQUIRED");
  }
  const folderId = folderForTarget(target, cliente, ciclo, projeto);
  if (!folderId) throw new SafeFunctionError(409, "Sincronize a estrutura do Drive antes de enviar o arquivo.", "DRIVE_STRUCTURE_REQUIRED");
  const accessToken = await driveAccessToken(entities, empresaId, fetchImpl);
  const metadataResponse = await fetchImpl(`${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,webViewLink,thumbnailLink,parents,appProperties,trashed&supportsAllDrives=true`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  const uploaded = await readJson(metadataResponse);
  if (!metadataResponse.ok || !uploaded?.id || uploaded?.trashed === true) {
    throw new SafeFunctionError(404, "O arquivo enviado não foi encontrado no Google Drive.", "DRIVE_FILE_NOT_FOUND");
  }
  const props = uploaded.appProperties || {};
  const validManagedFile = Array.isArray(uploaded.parents)
    && uploaded.parents.map(String).includes(folderId)
    && String(props.nextos_client_id || "") === clienteId
    && String(props.nextos_cycle_id || "") === cicloId
    && String(props.nextos_project_id || "") === projetoId
    && String(props.nextos_target || "") === target
    && (!pecaId || String(props.nextos_piece_id || "") === pecaId)
    && (!tarefaId || String(props.nextos_task_id || "") === tarefaId)
    && (!uploadId || String(props.nextos_upload_id || "") === uploadId);
  if (!validManagedFile) {
    throw new SafeFunctionError(409, "O arquivo enviado não pertence a este entregável.", "DRIVE_FILE_CONTEXT_MISMATCH");
  }

  const webViewLink = String(uploaded.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`);
  const finalTarget = isFinalTarget(target);
  let previousFileTrashed = false;
  let replacementWarning = "";
  let statusAdvanced = false;
  let alreadyLinked = false;

  if (peca) {
    const previousFinalUrl = String(peca.link_do_arquivo || "").trim();
    const previousRawUrl = String(peca.link_brutos || "").trim();
    const currentPieceStatus = String(peca.status_da_peca || "producao");
    const canAdvanceToApproval = finalTarget
      && peca.status_override_ativo !== true
      && !["aguardando_aprovacao", "aprovado", "publicado", "cancelado"].includes(currentPieceStatus);
    alreadyLinked = finalTarget ? previousFinalUrl === webViewLink : previousRawUrl === webViewLink;
    if (finalTarget) {
      const timestamp = now();
      await entities.PecaConteudo.update(peca.id, {
        link_do_arquivo: webViewLink,
        ...(canAdvanceToApproval ? {
          status_da_peca: "aguardando_aprovacao",
          publicado: false,
          status_source: "automatico",
          status_override_ativo: false,
          status_override_por: "",
          status_override_em: "",
          status_automatico_calculado: "aguardando_aprovacao",
          status_recalculado_em: timestamp.toISOString(),
          status_recalculo_motivo: "final_file_uploaded",
        } : {}),
      });
      statusAdvanced = canAdvanceToApproval;
    }
    if (["raw_video", "raw_photos", "projects", "project_materials"].includes(target)) {
      await entities.PecaConteudo.update(peca.id, { link_brutos: webViewLink });
    }
    if (finalTarget && previousFinalUrl && previousFinalUrl !== webViewLink) {
      try {
        const replacement = await trashPreviousManagedPieceItem({
          fetchImpl,
          accessToken,
          previousUrl: previousFinalUrl,
          newFileId: fileId,
          pecaId: String(peca.id),
          clienteId,
          cicloId,
          projetoId,
        });
        previousFileTrashed = replacement.trashed;
        if (!replacement.trashed && !replacement.skipped) {
          replacementWarning = "O novo arquivo foi vinculado, mas o arquivo anterior não pôde ser movido para a lixeira do Drive.";
        } else if (!replacement.trashed && ["unavailable", "not_managed_by_nextos"].includes(String(replacement.reason || ""))) {
          replacementWarning = "O novo arquivo foi vinculado. O anterior foi preservado porque não foi possível confirmar que ele foi criado e gerenciado pelo Next OS.";
        }
      } catch {
        replacementWarning = "O novo arquivo foi vinculado, mas não foi possível verificar a remoção do arquivo anterior no Drive.";
      }
    }
    if (!alreadyLinked) {
      await appendAudit(
        base44,
        user,
        empresaId,
        "PecaConteudo",
        peca.id,
        target,
        fileId,
        now(),
        previousFileTrashed,
        statusAdvanced ? { from: currentPieceStatus, to: "aguardando_aprovacao" } : null,
      ).catch(() => undefined);
    }
  }

  if (tarefa) {
    const taskAlreadyLinked = String(tarefa.link_arquivo || "").trim() === webViewLink;
    await entities.Tarefa.update(tarefa.id, { link_arquivo: webViewLink });
    if (!taskAlreadyLinked) await appendAudit(base44, user, empresaId, "Tarefa", tarefa.id, target, fileId, now()).catch(() => undefined);
  }

  return {
    ok: true,
    fileId,
    fileName: String(uploaded.name || "arquivo"),
    mimeType: String(uploaded.mimeType || "application/octet-stream"),
    size: Number(uploaded.size || 0),
    fileCount: 1,
    itemKind: "file",
    webViewLink,
    thumbnailLink: String(uploaded.thumbnailLink || ""),
    folderId,
    target,
    uploadId,
    deduplicated: alreadyLinked,
    previousFileTrashed,
    replacementWarning,
    statusAdvanced,
    recovered: false,
  };
}

async function recoverPieceFinalUpload(options: {
  base44: any;
  user: any;
  empresaId: string;
  fetchImpl: typeof fetch;
  now: () => Date;
  clienteId: string;
  cicloId: string;
  projetoId: string;
  pecaId: string;
  tarefaId: string;
  target: string;
}) {
  const { base44, user, empresaId, fetchImpl, now, clienteId, cicloId, projetoId, pecaId, tarefaId, target } = options;
  if (!pecaId || !clienteId || (!cicloId && !projetoId) || (cicloId && projetoId) || !isFinalTarget(target)) {
    throw new SafeFunctionError(400, "Não foi possível recuperar o entregável por falta de contexto.", "INVALID_CONTEXT");
  }

  const entities = base44.asServiceRole.entities;
  const { cliente, ciclo, projeto } = await resolveUploadContext({ entities, empresaId, clienteId, cicloId, projetoId, pecaId, tarefaId });
  const folderId = folderForTarget(target, cliente, ciclo, projeto);
  if (!folderId) throw new SafeFunctionError(409, "Sincronize a estrutura do Drive antes de recuperar o entregável.", "DRIVE_STRUCTURE_REQUIRED");

  const accessToken = await driveAccessToken(entities, empresaId, fetchImpl);
  const existing = await findLatestManagedPieceUpload({
    fetchImpl,
    accessToken,
    parentId: folderId,
    clienteId,
    cicloId,
    projetoId,
    target,
    pecaId,
  });
  if (!existing?.id) {
    throw new SafeFunctionError(404, "Nenhum arquivo final gerenciado foi encontrado para este entregável.", "DRIVE_MANAGED_FILE_NOT_FOUND");
  }

  const result = await finalizeResumableUpload({
    base44,
    user,
    empresaId,
    fetchImpl,
    now,
    clienteId,
    cicloId,
    projetoId,
    pecaId,
    tarefaId,
    target,
    uploadId: String(existing?.appProperties?.nextos_upload_id || ""),
    fileId: String(existing.id),
  });
  return { ...result, recovered: true, orphanRecovered: true, deduplicated: true };
}

async function recoverResumableUpload(options: {
  base44: any;
  user: any;
  empresaId: string;
  fetchImpl: typeof fetch;
  now: () => Date;
  clienteId: string;
  cicloId: string;
  projetoId: string;
  pecaId: string;
  tarefaId: string;
  target: string;
  uploadId: string;
}) {
  const { base44, user, empresaId, fetchImpl, now, clienteId, cicloId, projetoId, pecaId, tarefaId, target, uploadId } = options;
  if (!uploadId || !clienteId || (!cicloId && !projetoId) || (cicloId && projetoId) || !TARGETS.has(target)) {
    throw new SafeFunctionError(400, "Não foi possível recuperar o upload por falta de contexto.", "INVALID_CONTEXT");
  }

  const entities = base44.asServiceRole.entities;
  const { cliente, ciclo, projeto } = await resolveUploadContext({ entities, empresaId, clienteId, cicloId, projetoId, pecaId, tarefaId });
  const folderId = folderForTarget(target, cliente, ciclo, projeto);
  if (!folderId) throw new SafeFunctionError(409, "Sincronize a estrutura do Drive antes de recuperar o arquivo.", "DRIVE_STRUCTURE_REQUIRED");

  const accessToken = await driveAccessToken(entities, empresaId, fetchImpl);
  const existing = await findExistingUpload({
    fetchImpl,
    accessToken,
    parentId: folderId,
    uploadId,
    clienteId,
    cicloId,
    projetoId,
    target,
    pecaId,
    tarefaId,
  });

  if (!existing?.id) {
    throw new SafeFunctionError(
      409,
      "O Google Drive ainda não confirmou o arquivo concluído.",
      "DRIVE_UPLOAD_RECOVERY_PENDING",
    );
  }

  const result = await finalizeResumableUpload({
    base44,
    user,
    empresaId,
    fetchImpl,
    now,
    clienteId,
    cicloId,
    projetoId,
    pecaId,
    tarefaId,
    target,
    uploadId,
    fileId: String(existing.id),
  });
  return { ...result, recovered: true, deduplicated: true };
}

async function appendAudit(base44: any, user: any, empresaId: string, entity: string, recordId: string, target: string, fileId: string, now: Date, previousFileTrashed = false, statusChange: { from: string; to: string } | null = null) {
  const timestamp = now.toISOString();
  await base44.asServiceRole.entities.EventoSistema.create({
    empresa_id: empresaId,
    entidade: entity,
    registro_id: recordId,
    acao: "update",
    dados_anteriores: JSON.stringify({ id: recordId, drive_upload: false, ...(statusChange ? { status_da_peca: statusChange.from } : {}) }),
    dados_posteriores: JSON.stringify({ id: recordId, drive_upload: true, target, file_configured: Boolean(fileId), previous_file_trashed: previousFileTrashed, ...(statusChange ? { status_da_peca: statusChange.to, status_automatico: true } : {}) }),
    usuario_id: String(user?.id || "usuario-autenticado"),
    origem: "funcao_backend",
    comando: "UploadArquivoNoDrive",
    correlation_id: crypto.randomUUID?.() || `drive-upload-${Date.now()}`,
    causation_id: "",
    status_processamento: "nao_aplicavel",
    processado_pelo_agente: false,
    erro_processamento: "",
    data_evento: timestamp,
  });
}

export async function handleRequest(request: Request, dependencies: UploadDriveFileDependencies = defaultDependencies): Promise<Response> {
  const base44 = dependencies.createClient(request);
  const fetchImpl = dependencies.fetch || fetch;
  const now = dependencies.now || (() => new Date());
  let diagnosticCompanyId = "";
  let diagnosticUserId = "";
  let diagnosticStage = "autenticacao";
  let diagnosticUploadId = "";
  let diagnosticPieceId = "";
  let diagnosticTarget = "";

  try {
    const user = await base44.auth.me();
    if (!user) throw new SafeFunctionError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHORIZED");
    const access = await resolveAccessProfile(user, base44.asServiceRole.entities, { allowBootstrap: true, touchLastAccess: false });
    user.nextos_profile = access.rawProfile;
    const empresaId = String(access.rawProfile?.empresa_id || "").trim();
    if (!access.allowed || !empresaId || !canUpload(user)) throw new SafeFunctionError(403, "Você não tem permissão para enviar arquivos ao Drive.", "FORBIDDEN");
    diagnosticCompanyId = empresaId;
    diagnosticUserId = String(user.id || "");

    const contentType = String(request.headers.get("content-type") || "");
    if (contentType.includes("application/json")) {
      let payload: any;
      try { payload = await request.json(); } catch {
        throw new SafeFunctionError(400, "Solicitação de upload inválida.", "INVALID_JSON");
      }
      const action = String(payload?.action || "").trim();
      diagnosticStage = action || "json_action";
      diagnosticUploadId = sanitizeUploadId(payload?.uploadId);
      diagnosticPieceId = String(payload?.pecaId || "").trim();
      diagnosticTarget = String(payload?.target || "").trim();
      const common = {
        clienteId: String(payload?.clienteId || "").trim(),
        cicloId: String(payload?.cicloId || "").trim(),
        projetoId: String(payload?.projetoId || "").trim(),
        pecaId: String(payload?.pecaId || "").trim(),
        tarefaId: String(payload?.tarefaId || "").trim(),
        target: String(payload?.target || "").trim(),
        uploadId: sanitizeUploadId(payload?.uploadId),
      };
      if (action === "init_resumable") {
        return Response.json(await initiateResumableUpload({
          base44,
          empresaId,
          fetchImpl,
          ...common,
          originalFileName: String(payload?.fileName || "").trim(),
          mimeType: String(payload?.mimeType || "application/octet-stream").trim(),
          fileSize: Number(payload?.fileSize || 0),
        }));
      }
      if (action === "finalize_resumable") {
        return Response.json(await finalizeResumableUpload({
          base44,
          user,
          empresaId,
          fetchImpl,
          now,
          ...common,
          fileId: String(payload?.fileId || "").trim(),
        }));
      }
      if (action === "recover_resumable") {
        return Response.json(await recoverResumableUpload({
          base44,
          user,
          empresaId,
          fetchImpl,
          now,
          ...common,
        }));
      }
      if (action === "recover_piece_final") {
        return Response.json(await recoverPieceFinalUpload({
          base44,
          user,
          empresaId,
          fetchImpl,
          now,
          ...common,
        }));
      }
      throw new SafeFunctionError(400, "Ação de upload inválida.", "INVALID_UPLOAD_ACTION");
    }

    let form: FormData;
    try { form = await request.formData(); } catch {
      throw new SafeFunctionError(400, "Envie o arquivo usando multipart/form-data.", "INVALID_MULTIPART");
    }

    const files = form.getAll("file").filter((item): item is File => item instanceof File);
    const clienteId = String(form.get("clienteId") || "").trim();
    const cicloId = String(form.get("cicloId") || "").trim();
    const projetoId = String(form.get("projetoId") || "").trim();
    const pecaId = String(form.get("pecaId") || "").trim();
    const tarefaId = String(form.get("tarefaId") || "").trim();
    const target = String(form.get("target") || "").trim();
    const uploadId = sanitizeUploadId(form.get("uploadId"));
    const bundleRequested = String(form.get("bundle") || "") === "true";
    diagnosticStage = "multipart_upload";
    diagnosticUploadId = uploadId;
    diagnosticPieceId = pecaId;
    diagnosticTarget = target;

    if (!files.length || files.some((file) => file.size <= 0 || file.size > MAX_FILE_BYTES)) {
      throw new SafeFunctionError(400, "Selecione arquivos válidos de até 250 MB cada.", "INVALID_FILE");
    }
    if (!clienteId || (!cicloId && !projetoId) || (cicloId && projetoId) || !TARGETS.has(target)) {
      throw new SafeFunctionError(400, "Cliente, contexto operacional e destino do Drive são obrigatórios.", "INVALID_CONTEXT");
    }

    const entities = base44.asServiceRole.entities;
    const [cliente, ciclo, projeto, peca, tarefa] = await Promise.all([
      entities.Cliente.get(clienteId).catch(() => null),
      cicloId ? entities.CicloMensal.get(cicloId).catch(() => null) : Promise.resolve(null),
      projetoId ? entities.Projeto.get(projetoId).catch(() => null) : Promise.resolve(null),
      pecaId ? entities.PecaConteudo.get(pecaId).catch(() => null) : Promise.resolve(null),
      tarefaId ? entities.Tarefa.get(tarefaId).catch(() => null) : Promise.resolve(null),
    ]);
    if (!cliente || (cicloId && !ciclo) || (projetoId && !projeto) || (pecaId && !peca) || (tarefaId && !tarefa)) {
      throw new SafeFunctionError(404, "Não foi possível localizar o contexto do upload.", "CONTEXT_NOT_FOUND");
    }
    if ([cliente, ...(ciclo ? [ciclo] : []), ...(projeto ? [projeto] : []), ...(peca ? [peca] : []), ...(tarefa ? [tarefa] : [])].some((record: any) => String(record?.empresa_id || "") !== empresaId)) {
      throw new SafeFunctionError(404, "Não foi possível localizar o contexto do upload.", "CONTEXT_NOT_FOUND");
    }
    if (ciclo && String(ciclo.cliente_id || "") !== clienteId) throw new SafeFunctionError(400, "O ciclo não pertence ao cliente informado.", "INVALID_RELATIONSHIP");
    if (projeto && String(projeto.cliente_id || "") !== clienteId) throw new SafeFunctionError(400, "O projeto não pertence ao cliente informado.", "INVALID_RELATIONSHIP");
    if (peca && (String(peca.cliente_id || "") !== clienteId || String(peca.ciclo_mensal_id || "") !== cicloId || String(peca.projeto_id || "") !== projetoId)) {
      throw new SafeFunctionError(400, "O entregável não pertence ao contexto informado.", "INVALID_RELATIONSHIP");
    }
    if (tarefa && ((tarefa.cliente_id && String(tarefa.cliente_id) !== clienteId) || String(tarefa.ciclo_mensal_id || "") !== cicloId || String(tarefa.projeto_id || "") !== projetoId)) {
      throw new SafeFunctionError(400, "A tarefa não pertence ao contexto informado.", "INVALID_RELATIONSHIP");
    }

    const folderId = folderForTarget(target, cliente, ciclo, projeto);
    if (!folderId) throw new SafeFunctionError(409, "Sincronize a estrutura do Drive antes de enviar o arquivo.", "DRIVE_STRUCTURE_REQUIRED");

    let googleAccess;
    try {
      googleAccess = await getCompanyGoogleAccess({ entities, empresaId, requireService: "drive", fetchImpl });
    } catch (error) {
      if (error instanceof GoogleWorkspaceError) throw new SafeFunctionError(error.status, error.message, error.code);
      throw error;
    }
    const accessToken = googleText(googleAccess.accessToken, 5000);

    const finalTarget = ["deliverables", "deliverables_flyer", "deliverables_video", "project_deliverables"].includes(target);
    const isPhoto = String(peca?.tipo_de_peca || "") === "foto";
    if (isPhoto && finalTarget) {
      if (tarefa) throw new SafeFunctionError(400, "Envie o álbum pela tela do entregável de fotos.", "DRIVE_PHOTO_DELIVERY_REQUIRED");
      if (!canPerform(user.nextos_profile, "update", "PecaConteudo")) throw new SafeFunctionError(403, "Você não tem permissão para atualizar este entregável.", "FORBIDDEN");
      return Response.json(await appendPhotoDelivery({ base44, user, empresaId, clienteId, cicloId, projetoId,
        target, folderId, accessToken, uploadId, peca, files, fetchImpl, now }));
    }
    const useBundle = Boolean(peca && finalTarget && (bundleRequested || files.length > 1 || String(peca.tipo_de_peca || "") === "carrossel"));
    let uploaded: any = null;
    let fileId = "";
    let webViewLink = "";
    let itemKind = "file";
    let uploadedFiles: any[] = [];
    let deduplicated = false;

    const existing = uploadId ? await findExistingUpload({
      fetchImpl,
      accessToken,
      parentId: folderId,
      uploadId,
      clienteId,
      cicloId,
      projetoId,
      target,
      pecaId,
      tarefaId,
    }) : null;

    if (existing?.id) {
      if (existing.appProperties?.nextos_bundle_state === "pending") {
        throw new SafeFunctionError(409, "O envio anterior do álbum ainda não foi confirmado. Confira a entrega antes de tentar novamente.", "DRIVE_UPLOAD_RECOVERY_PENDING");
      }
      uploaded = existing;
      fileId = String(existing.id);
      itemKind = String(existing.mimeType || "") === "application/vnd.google-apps.folder" ? "folder" : "file";
      webViewLink = String(existing.webViewLink || (itemKind === "folder"
        ? `https://drive.google.com/drive/folders/${encodeURIComponent(fileId)}`
        : `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`));
      uploadedFiles = itemKind === "file" ? [existing] : [];
      deduplicated = true;
    } else if (useBundle) {
      const bundleName = [String(peca?.nome_peca || "Entregável").trim(), String(peca?.tema_titulo || "").trim()].filter(Boolean).join(" - ");
      const bundleFolder = await createPieceBundleFolder({
        fetchImpl,
        accessToken,
        parentId: folderId,
        name: bundleName,
        clienteId,
        cicloId,
        projetoId,
        pecaId: String(peca.id),
        uploadId,
        target,
      });
      try {
        for (const file of files) {
          const index = uploadedFiles.length;
          const saved = await uploadOneFile({
            fetchImpl,
            accessToken,
            file,
            parentId: String(bundleFolder.id),
            clienteId,
            cicloId,
            projetoId,
            target,
            pecaId,
            uploadId,
            storedName: peca ? managedPieceFileName(peca, file.name, index, files.length) : undefined,
          });
          uploadedFiles.push(saved);
        }
        const confirmed = await fetchImpl(`${DRIVE_FILES_API}/${encodeURIComponent(String(bundleFolder.id))}?supportsAllDrives=true`, {
          method: "PATCH",
          headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
          body: JSON.stringify({ appProperties: { ...(bundleFolder.appProperties || {}), nextos_bundle_state: "complete" } }),
        });
        if (!confirmed.ok) throw new SafeFunctionError(503, "Não foi possível confirmar o álbum completo no Google Drive.", "DRIVE_BUNDLE_CONFIRM_FAILED");
      } catch (error) {
        await fetchImpl(`${DRIVE_FILES_API}/${encodeURIComponent(String(bundleFolder.id))}?supportsAllDrives=true`, {
          method: "PATCH",
          headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
          body: JSON.stringify({ trashed: true }),
        }).catch(() => undefined);
        throw error;
      }
      uploaded = bundleFolder;
      fileId = String(bundleFolder.id || "");
      webViewLink = String(bundleFolder.webViewLink || `https://drive.google.com/drive/folders/${encodeURIComponent(fileId)}`);
      itemKind = "folder";
    } else {
      if (files.length > 1) throw new SafeFunctionError(400, "Este entregável aceita um arquivo por vez.", "MULTIPLE_FILES_NOT_ALLOWED");
      uploaded = await uploadOneFile({
        fetchImpl,
        accessToken,
        file: files[0],
        parentId: folderId,
        clienteId,
        cicloId,
        projetoId,
        target,
        pecaId,
        tarefaId,
        uploadId,
        storedName: peca && finalTarget ? managedPieceFileName(peca, files[0].name) : undefined,
      });
      fileId = String(uploaded?.id || "");
      webViewLink = String(uploaded?.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`);
      uploadedFiles = [uploaded];
    }
    if (!fileId) throw new SafeFunctionError(503, "O Google Drive não retornou o item salvo.", "INVALID_DRIVE_RESPONSE");
    let previousFileTrashed = false;
    let replacementWarning = "";
    let statusAdvanced = false;

    if (peca) {
      const previousFinalUrl = String(peca.link_do_arquivo || "").trim();
      const currentPieceStatus = String(peca.status_da_peca || "producao");
      const canAdvanceToApproval = finalTarget
        && peca.status_override_ativo !== true
        && !["aguardando_aprovacao", "aprovado", "publicado", "cancelado"].includes(currentPieceStatus);
      if (finalTarget) {
        const timestamp = now();
        await entities.PecaConteudo.update(peca.id, {
          link_do_arquivo: webViewLink,
          ...(canAdvanceToApproval ? {
            status_da_peca: "aguardando_aprovacao",
            publicado: false,
            status_source: "automatico",
            status_override_ativo: false,
            status_override_por: "",
            status_override_em: "",
            status_automatico_calculado: "aguardando_aprovacao",
            status_recalculado_em: timestamp.toISOString(),
            status_recalculo_motivo: "final_file_uploaded",
          } : {}),
        });
        statusAdvanced = canAdvanceToApproval;
      }
      if (["raw_video", "raw_photos", "projects", "project_materials"].includes(target)) await entities.PecaConteudo.update(peca.id, { link_brutos: webViewLink });

      if (finalTarget && previousFinalUrl && previousFinalUrl !== webViewLink) {
        try {
          const replacement = await trashPreviousManagedPieceItem({
            fetchImpl,
            accessToken,
            previousUrl: previousFinalUrl,
            newFileId: fileId,
            pecaId: String(peca.id),
            clienteId,
            cicloId,
            projetoId,
          });
          previousFileTrashed = replacement.trashed;
          if (!replacement.trashed && !replacement.skipped) {
            replacementWarning = "O novo arquivo foi vinculado, mas o arquivo anterior não pôde ser movido para a lixeira do Drive.";
          } else if (!replacement.trashed && ["unavailable", "not_managed_by_nextos"].includes(String(replacement.reason || ""))) {
            replacementWarning = "O novo arquivo foi vinculado. O anterior foi preservado porque não foi possível confirmar que ele foi criado e gerenciado pelo Next OS.";
          }
        } catch {
          replacementWarning = "O novo arquivo foi vinculado, mas não foi possível verificar a remoção do arquivo anterior no Drive.";
        }
      }
      if (!deduplicated) await appendAudit(
        base44,
        user,
        empresaId,
        "PecaConteudo",
        peca.id,
        target,
        fileId,
        now(),
        previousFileTrashed,
        statusAdvanced ? { from: String(peca.status_da_peca || "producao"), to: "aguardando_aprovacao" } : null,
      ).catch(() => undefined);
    }
    if (tarefa) {
      await entities.Tarefa.update(tarefa.id, { link_arquivo: webViewLink });
      if (!deduplicated) await appendAudit(base44, user, empresaId, "Tarefa", tarefa.id, target, fileId, now()).catch(() => undefined);
    }

    return Response.json({
      ok: true,
      fileId,
      fileName: String(uploaded?.name || (useBundle ? peca?.nome_peca || "Entregável" : files[0]?.name || "arquivo")),
      mimeType: itemKind === "folder" ? "application/vnd.google-apps.folder" : String(uploaded?.mimeType || files[0]?.type || "application/octet-stream"),
      size: deduplicated ? files.reduce((total, file) => total + file.size, 0) : uploadedFiles.reduce((total, item, index) => total + Number(item?.size || files[index]?.size || 0), 0),
      fileCount: deduplicated ? files.length : uploadedFiles.length,
      itemKind,
      webViewLink,
      thumbnailLink: String(uploaded?.thumbnailLink || ""),
      folderId,
      target,
      uploadId,
      deduplicated,
      previousFileTrashed,
      replacementWarning,
      statusAdvanced,
    });
  } catch (caught) {
    const failure = caught instanceof SafeFunctionError
      ? caught
      : new SafeFunctionError(
        503,
        caught instanceof TypeError ? "Falha na comunicação com o Google Drive." : "Não foi possível enviar o arquivo ao Google Drive.",
        caught instanceof TypeError ? "DRIVE_TRANSPORT_FAILED" : "DRIVE_UPLOAD_FAILED",
      );
    const correlationId = diagnosticUploadId || (crypto.randomUUID?.() || `drive-${Date.now()}`);
    if (diagnosticCompanyId
      && !(diagnosticStage === "recover_piece_final" && failure.code === "DRIVE_MANAGED_FILE_NOT_FOUND")
      && !(diagnosticStage === "recover_resumable" && failure.code === "DRIVE_UPLOAD_RECOVERY_PENDING")) {
      await appendDiagnosticEvent({
        entities: base44.asServiceRole.entities,
        empresaId: diagnosticCompanyId,
        usuarioId: diagnosticUserId,
        now: now(),
        data: {
          modulo: "drive",
          operacao: "upload_arquivo",
          etapa: diagnosticStage,
          codigo: failure.code,
          severidade: failure.status >= 500 ? "erro" : "aviso",
          origem: "backend",
          mensagem: failure.message,
          http_status: failure.status,
          google_status: failure.googleStatus,
          google_motivo: failure.googleReason,
          correlation_id: correlationId,
          referencia_tipo: diagnosticPieceId ? "PecaConteudo" : "Drive",
          referencia_id: diagnosticPieceId || "-",
          contexto: { source: diagnosticTarget, googleStatus: failure.googleStatus, googleReason: failure.googleReason },
        },
      }).catch(() => undefined);
    }
    dependencies.log?.({ function: "uploadDriveFile", status: failure.status, code: failure.code, stage: diagnosticStage, correlationId });
    return errorResponse(failure, correlationId, diagnosticStage);
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
