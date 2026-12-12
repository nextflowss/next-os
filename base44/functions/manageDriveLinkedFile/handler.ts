import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canPerform, normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";
import { GoogleWorkspaceError, getCompanyGoogleAccess, googleText } from "../../shared/google-workspace.ts";

const DRIVE_FILES_API = "https://www.googleapis.com/drive/v3/files";
const OPERATIONS = new Set(["reconcile", "remove", "discover_album"]);

type ManageDriveLinkedFileDependencies = {
  createClient: (request: Request) => any;
  fetch?: typeof fetch;
  now?: () => Date;
  log?: (event: Record<string, unknown>) => void;
};

const defaultDependencies: ManageDriveLinkedFileDependencies = { createClient: createClientFromRequest };

class SafeFunctionError extends Error {
  status: number;
  code: string;
  constructor(status: number, message: string, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function errorResponse(error: SafeFunctionError) {
  return Response.json({ error: error.message, code: error.code }, { status: error.status });
}

function driveItemIdFromUrl(value: unknown) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.hostname !== "drive.google.com") return "";
    const fileMatch = url.pathname.match(/\/file\/d\/([^/]+)/);
    if (fileMatch?.[1]) return decodeURIComponent(fileMatch[1]);
    const folderMatch = url.pathname.match(/\/drive\/(?:u\/\d+\/)?folders\/([^/]+)/);
    if (folderMatch?.[1]) return decodeURIComponent(folderMatch[1]);
    return String(url.searchParams.get("id") || "").trim();
  } catch {
    return "";
  }
}

async function readJson(response: Response): Promise<any> {
  const raw = await response.text().catch(() => "");
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

function canManage(user: any) {
  const role = normalizeRole(user?.nextos_profile?.papel);
  return ["admin", "producao"].includes(String(role || ""))
    && canPerform(user?.nextos_profile, "update", "PecaConteudo");
}

function managedByNextOS(metadata: any, peca: any) {
  const props = metadata?.appProperties || {};
  return String(props.nextos_piece_id || "") === String(peca?.id || "")
    && String(props.nextos_client_id || "") === String(peca?.cliente_id || "")
    && String(props.nextos_cycle_id || "") === String(peca?.ciclo_mensal_id || "")
    && String(props.nextos_project_id || "") === String(peca?.projeto_id || "");
}


const FOLDER_MIME = "application/vnd.google-apps.folder";
const normalizeAlbumName = (value: unknown) => String(value || "").normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLowerCase();
const escapeQuery = (value: string) => value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
const folderUrl = (id: string) => `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`;
function contextMatches(row: any, peca: any, empresaId: string) {
  return String(row?.empresa_id || "") === empresaId
    && String(row?.cliente_id || "") === String(peca.cliente_id || "")
    && String(row?.projeto_id || "") === String(peca.projeto_id || "")
    && String(row?.ciclo_mensal_id || "") === String(peca.ciclo_mensal_id || "");
}

async function listAlbumItems(accessToken: string, fetchImpl: typeof fetch, q: string) {
  const items: any[] = [];
  let pageToken = "";
  for (let page = 0; page < 10; page++) {
    const params = new URLSearchParams({
      q, fields: "nextPageToken,incompleteSearch,files(id,name,mimeType,trashed,parents,appProperties)",
      pageSize: "100", spaces: "drive",
      supportsAllDrives: "true", includeItemsFromAllDrives: "true",
      ...(pageToken ? { pageToken } : {}),
    });
    const response = await fetchImpl(`${DRIVE_FILES_API}?${params}`, { headers: { authorization: `Bearer ${accessToken}` } });
    const data = await readJson(response);
    if (!response.ok || !Array.isArray(data?.files)) throw new SafeFunctionError(503, "Não foi possível verificar as pastas no Google Drive.", "DRIVE_ALBUM_CHECK_FAILED");
    items.push(...data.files);
    if (data.incompleteSearch === true) throw new SafeFunctionError(503, "A listagem do álbum está incompleta.", "DRIVE_ALBUM_CHECK_FAILED");
    if (!data.nextPageToken) return items;
    pageToken = String(data.nextPageToken);
  }
  throw new SafeFunctionError(409, "Há muitas pastas para identificar o álbum com segurança.", "DRIVE_ALBUM_AMBIGUOUS");
}

async function discoverPhotoAlbum(options: { entities: any; peca: any; empresaId: string; fetchImpl: typeof fetch }) {
  const { entities, peca, empresaId, fetchImpl } = options;
  if (peca.tipo_de_peca !== "foto" || peca.status_da_peca === "cancelado") {
    throw new SafeFunctionError(400, "Este entregável não é um álbum de fotos ativo.", "INVALID_ALBUM");
  }
  const clienteId = String(peca.cliente_id || "");
  const projetoId = String(peca.projeto_id || "");
  const cicloId = String(peca.ciclo_mensal_id || "");
  if (!clienteId || Boolean(projetoId) === Boolean(cicloId)) throw new SafeFunctionError(400, "Contexto do álbum inválido.", "INVALID_CONTEXT");
  const [cliente, context] = await Promise.all([
    entities.Cliente.get(clienteId).catch(() => null),
    projetoId ? entities.Projeto.get(projetoId).catch(() => null) : entities.CicloMensal.get(cicloId).catch(() => null),
  ]);
  if (!cliente || String(cliente.empresa_id || "") !== empresaId || !context ||
      String(context.empresa_id || "") !== empresaId || String(context.cliente_id || "") !== clienteId) {
    throw new SafeFunctionError(404, "Contexto do álbum não encontrado.", "CONTEXT_NOT_FOUND");
  }
  const root = String(context.driveEntregaveisFolderId || "");
  if (!root) return { ok: true, found: false, state: "structure_required" };
  const google = await getCompanyGoogleAccess({ entities, empresaId, requireService: "drive", fetchImpl });
  const accessToken = googleText(google.accessToken, 5000);
  const previousUrl = String(peca.link_do_arquivo || "").trim();
  const previousId = driveItemIdFromUrl(previousUrl);
  const folders = await listAlbumItems(accessToken, fetchImpl, [
    "'"+escapeQuery(root)+"' in parents", "trashed = false",
  ].join(" and "));
  const eligible = folders.filter((folder: any) => {
    const props = folder?.appProperties || {};
    return folder?.id && folder.mimeType === FOLDER_MIME && folder.trashed !== true
      && Array.isArray(folder.parents) && folder.parents.map(String).includes(root)
      && props.nextos_bundle_state !== "pending"
      && (!props.nextos_piece_id || managedByNextOS(folder, peca))
      && (!props.nextos_client_id || String(props.nextos_client_id) === clienteId)
      && (!props.nextos_project_id || String(props.nextos_project_id) === projetoId)
      && (!props.nextos_cycle_id || String(props.nextos_cycle_id) === cicloId);
  });
  const rows = await entities.PecaConteudo.filter({
    empresa_id: empresaId, cliente_id: clienteId,
    ...(projetoId ? { projeto_id: projetoId } : { ciclo_mensal_id: cicloId }),
  }, "ordem_da_peca", 500);
  const photos = Array.isArray(rows) && rows.length < 500 ? rows.filter((row: any) =>
    contextMatches(row, peca, empresaId) && row.tipo_de_peca === "foto"
      && row.arquivado !== true && row.status_da_peca !== "cancelado") : [];
  const names = (row: any) => [normalizeAlbumName(row.nome_peca), normalizeAlbumName([row.nome_peca, row.tema_titulo].filter(Boolean).join(" - "))].filter(Boolean);
  const ownNames = names(peca);
  const otherNames = new Set(photos.filter((row: any) => String(row.id) !== String(peca.id)).flatMap(names));
  const contextComplete = photos.some((row: any) => String(row.id) === String(peca.id));
  const singleProjectAlbum = Boolean(projetoId && contextComplete && photos.length === 1);
  const ranked = eligible.map((folder: any) => {
    const name = normalizeAlbumName(folder.name);
    const rank = String(folder.id) === previousId ? 4
      : managedByNextOS(folder, peca) ? 3
      : contextComplete && ownNames.includes(name) && !otherNames.has(name) ? 2
      : singleProjectAlbum && ["imagens", "fotos", "galeria fotografica"].includes(name) ? 1 : 0;
    return { folder, rank };
  }).filter((entry: any) => entry.rank > 0);
  if (!ranked.length) return { ok: true, found: false, state: "empty" };
  const maxRank = Math.max(...ranked.map((entry: any) => entry.rank));
  const best = ranked.filter((entry: any) => entry.rank === maxRank);
  // If the canonical name and a custom name are both plausible, the explicit
  // link or Next OS ownership wins; otherwise do not guess between albums.
  if (best.length !== 1 || (maxRank <= 2 && ranked.length !== 1)) return { ok: true, found: false, state: "ambiguous" };
  const folder = best[0].folder;
  // List all pages under the verified final album. Deduplicate by Drive ID
  // and count only direct, live image files; never count the parent or videos.
  const children = await listAlbumItems(accessToken, fetchImpl, [
    "'"+escapeQuery(String(folder.id))+"' in parents", "trashed = false",
  ].join(" and "));
  const imageCount = new Set(children.filter((item: any) => item?.id && item.trashed !== true
    && String(item.mimeType || "").startsWith("image/")
    && Array.isArray(item.parents) && item.parents.map(String).includes(String(folder.id)))
    .map((item: any) => String(item.id))).size;
  if (imageCount === 0 && previousId !== String(folder.id)) {
    return { ok: true, found: false, state: "empty" };
  }
  const webViewLink = folderUrl(String(folder.id));
  // Do not overwrite explicit external links or a delivery changed while scanning.
  // A legacy photo in the album, or directly in the verified final root of a
  // project with only one active photo delivery, may be upgraded safely.
  let canReplace = !previousUrl || previousId === String(folder.id);
  if (!canReplace && previousId) {
    const response = await fetchImpl(`${DRIVE_FILES_API}/${encodeURIComponent(previousId)}?fields=id,mimeType,trashed,parents&supportsAllDrives=true`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    const old = await readJson(response);
    canReplace = response.ok && old?.trashed !== true && String(old?.mimeType || "").startsWith("image/")
      && Array.isArray(old.parents) && (old.parents.map(String).includes(String(folder.id))
        || (singleProjectAlbum && old.parents.map(String).includes(root)));
  }
  let linked = false;
  let updated = false;
  let completedCount: number | undefined;
  if (canReplace) {
    const current = await entities.PecaConteudo.get(String(peca.id)).catch(() => null);
    if (current && contextMatches(current, peca, empresaId) && current.tipo_de_peca === "foto"
        && current.arquivado !== true && current.status_da_peca !== "cancelado"
        && String(current.link_do_arquivo || "").trim() === previousUrl) {
      // A URL do álbum permanece igual quando outro envio confirma mais fotos.
      // Descartar a leitura iniciada antes da mudança; nova leitura pode refletir remoções reais.
      if (Number(current.quantidade_concluida || 0) !== Number(peca.quantidade_concluida || 0)
          || Number(current.quantidade_total || 1) !== Number(peca.quantidade_total || 1)
          || String(current.updated_date || "") !== String(peca.updated_date || "")) {
        return { ok: true, found: true, state: "stale", linked: false, updated: false,
          itemKind: "folder", fileId: String(folder.id), webViewLink };
      }
      const total = Math.max(1, Math.trunc(Number(current.quantidade_total) || 1));
      completedCount = Math.min(total, imageCount);
      const patch: Record<string, unknown> = {};
      if (previousUrl !== webViewLink) patch.link_do_arquivo = webViewLink;
      if (Number(current.quantidade_concluida || 0) !== completedCount) patch.quantidade_concluida = completedCount;
      if (Object.keys(patch).length) {
        await entities.PecaConteudo.update(String(peca.id), patch);
        updated = true;
      }
      linked = true;
    }
  }
  return { ok: true, found: true, state: "found", linked, updated, imageCount, completedCount,
    itemKind: "folder", fileId: String(folder.id), webViewLink };
}

function clearFinalFilePatch(peca: any, timestamp: Date, reason: string) {
  const statusReverted = peca?.status_override_ativo !== true && String(peca?.status_da_peca || "") === "aguardando_aprovacao";
  return {
    statusReverted,
    patch: {
      link_do_arquivo: "",
      ...(peca?.tipo_de_peca === "foto" ? { quantidade_concluida: 0 } : {}),
      ...(statusReverted ? {
        status_da_peca: "producao",
        publicado: false,
        status_source: "automatico",
        status_override_ativo: false,
        status_override_por: "",
        status_override_em: "",
        status_automatico_calculado: "producao",
        status_recalculado_em: timestamp.toISOString(),
        status_recalculo_motivo: reason,
      } : {}),
    },
  };
}

async function appendAudit(base44: any, user: any, empresaId: string, pecaId: string, action: string, state: string, fileId: string, now: Date, statusReverted = false) {
  await base44.asServiceRole.entities.EventoSistema.create({
    empresa_id: empresaId,
    entidade: "PecaConteudo",
    registro_id: pecaId,
    acao: "update",
    dados_anteriores: JSON.stringify({ id: pecaId, file_linked: true, ...(statusReverted ? { status_da_peca: "aguardando_aprovacao" } : {}) }),
    dados_posteriores: JSON.stringify({ id: pecaId, file_linked: false, drive_action: action, drive_state: state, file_configured: Boolean(fileId), ...(statusReverted ? { status_da_peca: "producao", status_automatico: true } : {}) }),
    usuario_id: String(user?.id || "usuario-autenticado"),
    origem: "funcao_backend",
    comando: action === "remove" ? "RemoverArquivoFinalDrive" : "ReconciliarArquivoFinalDrive",
    correlation_id: crypto.randomUUID?.() || `drive-file-${Date.now()}`,
    causation_id: "",
    status_processamento: "nao_aplicavel",
    processado_pelo_agente: false,
    erro_processamento: "",
    data_evento: now.toISOString(),
  });
}

export async function handleRequest(request: Request, dependencies: ManageDriveLinkedFileDependencies = defaultDependencies): Promise<Response> {
  const base44 = dependencies.createClient(request);
  const fetchImpl = dependencies.fetch || fetch;
  const now = dependencies.now || (() => new Date());

  try {
    const user = await base44.auth.me();
    if (!user) throw new SafeFunctionError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHORIZED");
    const body = await request.json().catch(() => ({}));
    const operation = String(body?.operation || "").trim();
    const pecaId = String(body?.pecaId || "").trim();
    if (!OPERATIONS.has(operation) || !pecaId) throw new SafeFunctionError(400, "Operação e entregável são obrigatórios.", "INVALID_REQUEST");

    const entities = base44.asServiceRole.entities;
    const access = await resolveAccessProfile(user, entities, { allowBootstrap: true, touchLastAccess: false, empresaId: String(body?.empresaId || "") });
    user.nextos_profile = access.rawProfile;
    const empresaId = String(access.rawProfile?.empresa_id || "").trim();
    if (!access.allowed || !empresaId || !canManage(user)) throw new SafeFunctionError(403, "Você não tem permissão para gerenciar o arquivo deste entregável.", "FORBIDDEN");

    const peca = await entities.PecaConteudo.get(pecaId).catch(() => null);
    if (!peca || String(peca.empresa_id || "") !== empresaId || peca.arquivado === true) {
      throw new SafeFunctionError(404, "Entregável não encontrado.", "PIECE_NOT_FOUND");
    }

    if (operation === "discover_album") {
      try { return Response.json(await discoverPhotoAlbum({ entities, peca, empresaId, fetchImpl })); }
      catch (error) {
        if (error instanceof GoogleWorkspaceError) throw new SafeFunctionError(error.status, error.message, error.code);
        throw error;
      }
    }

    const currentUrl = String(peca.link_do_arquivo || "").trim();
    if (!currentUrl) return Response.json({ ok: true, operation, linked: false, state: "empty", cleared: false, trashed: false });

    const fileId = driveItemIdFromUrl(currentUrl);
    if (!fileId) {
      if (operation === "remove") {
        const timestamp = now();
        const cleared = clearFinalFilePatch(peca, timestamp, "final_file_removed");
        await entities.PecaConteudo.update(peca.id, cleared.patch);
        await appendAudit(base44, user, empresaId, peca.id, operation, "external_unlinked", "", timestamp, cleared.statusReverted).catch(() => undefined);
        return Response.json({ ok: true, operation, linked: false, state: "external_unlinked", cleared: true, trashed: false, statusReverted: cleared.statusReverted });
      }
      return Response.json({ ok: true, operation, linked: true, state: "external", cleared: false, trashed: false, webViewLink: currentUrl });
    }

    let googleAccess;
    try {
      googleAccess = await getCompanyGoogleAccess({ entities, empresaId, requireService: "drive", fetchImpl });
    } catch (error) {
      if (error instanceof GoogleWorkspaceError) throw new SafeFunctionError(error.status, error.message, error.code);
      throw error;
    }
    const accessToken = googleText(googleAccess.accessToken, 5000);
    const metadataResponse = await fetchImpl(`${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?fields=id,name,trashed,appProperties,webViewLink&supportsAllDrives=true`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });

    if (metadataResponse.status === 404) {
      const timestamp = now();
      const cleared = clearFinalFilePatch(peca, timestamp, "final_file_missing");
      await entities.PecaConteudo.update(peca.id, cleared.patch);
      await appendAudit(base44, user, empresaId, peca.id, operation, "missing", fileId, timestamp, cleared.statusReverted).catch(() => undefined);
      return Response.json({ ok: true, operation, linked: false, state: "missing", cleared: true, trashed: false, fileId, statusReverted: cleared.statusReverted });
    }

    const metadata = await readJson(metadataResponse);
    if (!metadataResponse.ok || !metadata?.id) {
      throw new SafeFunctionError(503, "Não foi possível verificar o arquivo no Google Drive agora.", "DRIVE_FILE_CHECK_FAILED");
    }

    if (metadata.trashed === true) {
      const timestamp = now();
      const cleared = clearFinalFilePatch(peca, timestamp, "final_file_trashed");
      await entities.PecaConteudo.update(peca.id, cleared.patch);
      await appendAudit(base44, user, empresaId, peca.id, operation, "trashed", fileId, timestamp, cleared.statusReverted).catch(() => undefined);
      return Response.json({ ok: true, operation, linked: false, state: "trashed", cleared: true, trashed: true, fileId, fileName: String(metadata.name || ""), statusReverted: cleared.statusReverted });
    }

    const isManaged = managedByNextOS(metadata, peca);
    if (operation === "reconcile") {
      return Response.json({
        ok: true,
        operation,
        linked: true,
        state: "active",
        cleared: false,
        trashed: false,
        managedByNextOS: isManaged,
        fileId,
        fileName: String(metadata.name || ""),
        webViewLink: String(metadata.webViewLink || currentUrl),
      });
    }

    let trashed = false;
    if (isManaged) {
      const trashResponse = await fetchImpl(`${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
        method: "PATCH",
        headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
        body: JSON.stringify({ trashed: true }),
      });
      if (!trashResponse.ok) throw new SafeFunctionError(503, "Não foi possível mover o arquivo para a lixeira do Google Drive.", "DRIVE_FILE_TRASH_FAILED");
      trashed = true;
    }

    const timestamp = now();
    const cleared = clearFinalFilePatch(peca, timestamp, "final_file_removed");
    await entities.PecaConteudo.update(peca.id, cleared.patch);
    const state = isManaged ? "removed" : "unlinked_only";
    await appendAudit(base44, user, empresaId, peca.id, operation, state, fileId, timestamp, cleared.statusReverted).catch(() => undefined);
    return Response.json({
      ok: true,
      operation,
      linked: false,
      state,
      cleared: true,
      trashed,
      managedByNextOS: isManaged,
      fileId,
      fileName: String(metadata.name || ""),
      statusReverted: cleared.statusReverted,
    });
  } catch (caught) {
    const failure = caught instanceof SafeFunctionError
      ? caught
      : new SafeFunctionError(500, "Não foi possível gerenciar o arquivo do Google Drive.", "DRIVE_FILE_MANAGEMENT_FAILED");
    dependencies.log?.({ function: "manageDriveLinkedFile", status: failure.status, code: failure.code });
    return errorResponse(failure);
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
