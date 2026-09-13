import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canPerform, normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";
import { GoogleWorkspaceError, getCompanyGoogleAccess, googleText } from "../../shared/google-workspace.ts";

const DRIVE_FILES_API = "https://www.googleapis.com/drive/v3/files";
const OPERATIONS = new Set(["reconcile", "remove"]);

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

async function appendAudit(base44: any, user: any, empresaId: string, pecaId: string, action: string, state: string, fileId: string, now: Date) {
  await base44.asServiceRole.entities.EventoSistema.create({
    empresa_id: empresaId,
    entidade: "PecaConteudo",
    registro_id: pecaId,
    acao: "update",
    dados_anteriores: JSON.stringify({ id: pecaId, file_linked: true }),
    dados_posteriores: JSON.stringify({ id: pecaId, file_linked: false, drive_action: action, drive_state: state, file_configured: Boolean(fileId) }),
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
    const access = await resolveAccessProfile(user, entities, { allowBootstrap: true, touchLastAccess: false });
    user.nextos_profile = access.rawProfile;
    const empresaId = String(access.rawProfile?.empresa_id || "").trim();
    if (!access.allowed || !empresaId || !canManage(user)) throw new SafeFunctionError(403, "Você não tem permissão para gerenciar o arquivo deste entregável.", "FORBIDDEN");

    const peca = await entities.PecaConteudo.get(pecaId).catch(() => null);
    if (!peca || String(peca.empresa_id || "") !== empresaId || peca.arquivado === true) {
      throw new SafeFunctionError(404, "Entregável não encontrado.", "PIECE_NOT_FOUND");
    }

    const currentUrl = String(peca.link_do_arquivo || "").trim();
    if (!currentUrl) return Response.json({ ok: true, operation, linked: false, state: "empty", cleared: false, trashed: false });

    const fileId = driveItemIdFromUrl(currentUrl);
    if (!fileId) {
      if (operation === "remove") {
        await entities.PecaConteudo.update(peca.id, { link_do_arquivo: "" });
        await appendAudit(base44, user, empresaId, peca.id, operation, "external_unlinked", "", now()).catch(() => undefined);
        return Response.json({ ok: true, operation, linked: false, state: "external_unlinked", cleared: true, trashed: false });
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
      await entities.PecaConteudo.update(peca.id, { link_do_arquivo: "" });
      await appendAudit(base44, user, empresaId, peca.id, operation, "missing", fileId, now()).catch(() => undefined);
      return Response.json({ ok: true, operation, linked: false, state: "missing", cleared: true, trashed: false, fileId });
    }

    const metadata = await readJson(metadataResponse);
    if (!metadataResponse.ok || !metadata?.id) {
      throw new SafeFunctionError(503, "Não foi possível verificar o arquivo no Google Drive agora.", "DRIVE_FILE_CHECK_FAILED");
    }

    if (metadata.trashed === true) {
      await entities.PecaConteudo.update(peca.id, { link_do_arquivo: "" });
      await appendAudit(base44, user, empresaId, peca.id, operation, "trashed", fileId, now()).catch(() => undefined);
      return Response.json({ ok: true, operation, linked: false, state: "trashed", cleared: true, trashed: true, fileId, fileName: String(metadata.name || "") });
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

    await entities.PecaConteudo.update(peca.id, { link_do_arquivo: "" });
    const state = isManaged ? "removed" : "unlinked_only";
    await appendAudit(base44, user, empresaId, peca.id, operation, state, fileId, now()).catch(() => undefined);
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
