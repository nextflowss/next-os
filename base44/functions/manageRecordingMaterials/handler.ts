import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canPerform, normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";
import { getCompanyGoogleAccess, GoogleWorkspaceError } from "../../shared/google-workspace.ts";
import { isRecordingHandoffTask } from "../../shared/recording-deliverables.ts";

const DRIVE_FILES_API = "https://www.googleapis.com/drive/v3/files";
const DRIVE_FOLDER_MIME = "application/vnd.google-apps.folder";
const VIDEO_TYPES = new Set(["reels", "video_curto", "video_institucional", "storytelling", "criativo_campanha"]);

export type RecordingMaterialsDependencies = {
  createClient?: (request: Request) => any;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  getGoogleAccess?: typeof getCompanyGoogleAccess;
};

class RecordingMaterialsError extends Error {
  constructor(public status: number, message: string, public code: string) {
    super(message);
  }
}

function text(value: unknown, max = 1000) {
  return String(value ?? "").trim().slice(0, max);
}

function ownerIds(task: any) {
  return [...new Set([
    ...(Array.isArray(task?.responsaveis_ids) ? task.responsaveis_ids : []),
    task?.responsavel_id,
  ].map((value) => text(value, 160)).filter(Boolean))];
}

function canOperateRecording(profile: any, user: any, task: any) {
  if (!canPerform(profile, "update", "Tarefa")) return false;
  if (normalizeRole(profile?.papel) === "admin") return true;
  const owners = ownerIds(task);
  return owners.includes(text(profile?.id, 160)) || owners.includes(text(user?.id, 160));
}

function driveListUrl(parentId: string, pageSize = 200) {
  const params = new URLSearchParams({
    q: `'${parentId}' in parents and trashed = false`,
    fields: "nextPageToken,files(id,name,mimeType,webViewLink,appProperties,createdTime,modifiedTime,size)",
    orderBy: "name",
    pageSize: String(pageSize),
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  return `${DRIVE_FILES_API}?${params.toString()}`;
}

async function driveChildren(fetchImpl: typeof fetch, accessToken: string, parentId: string, pageSize = 200) {
  const response = await fetchImpl(driveListUrl(parentId, pageSize), {
    headers: { authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(20_000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new RecordingMaterialsError(
      response.status || 502,
      text(payload?.error?.message, 400) || "Não foi possível consultar os materiais da gravação.",
      "RECORDING_DRIVE_READ_FAILED",
    );
  }
  return Array.isArray(payload?.files) ? payload.files : [];
}

function folderIndex(folder: any) {
  const fromProp = Number(folder?.appProperties?.nextos_recording_index || 0);
  if (Number.isFinite(fromProp) && fromProp > 0) return Math.trunc(fromProp);
  const match = /grava[cç][aã]o\s+(\d+)/i.exec(text(folder?.name, 160));
  return match ? Number(match[1]) : 0;
}

function isRecordingFolder(folder: any, cycleId: string, clientId: string) {
  if (text(folder?.mimeType) !== DRIVE_FOLDER_MIME || !folderIndex(folder)) return false;
  const props = folder?.appProperties || {};
  const propCycle = text(props.nextos_cycle_id, 160);
  const propClient = text(props.nextos_client_id, 160);
  // Pastas legadas podem não ter appProperties. O parent já é a pasta exclusiva
  // 03_SELECIONADOS do ciclo; se houver propriedades, elas precisam coincidir.
  if (propCycle && propCycle !== cycleId) return false;
  if (propClient && propClient !== clientId) return false;
  return true;
}

function releaseKey(cycleId: string, folderId: string) {
  return `recording-material:${cycleId}:${folderId}`;
}

function publicFolder(folder: any, releasedByKey: Map<string, any>, cycleId: string) {
  const index = folderIndex(folder);
  const id = text(folder?.id, 240);
  const event = releasedByKey.get(releaseKey(cycleId, id));
  return {
    id,
    index,
    label: text(folder?.name, 180) || `Gravação ${index}`,
    url: text(folder?.webViewLink, 2000) || `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`,
    released: Boolean(event),
    releasedAt: text(event?.data_evento || event?.created_date, 100),
  };
}

async function loadContext(entities: any, empresaId: string, recordingTaskId: string) {
  const task = await entities.Tarefa.get(recordingTaskId).catch(() => null);
  if (!task || text(task.empresa_id, 160) !== empresaId || task?.arquivado === true || !isRecordingHandoffTask(task)) {
    throw new RecordingMaterialsError(404, "Tarefa de gravação não encontrada.", "RECORDING_TASK_NOT_FOUND");
  }
  const cycleId = text(task.ciclo_mensal_id, 160);
  const cycle = await entities.CicloMensal.get(cycleId).catch(() => null);
  if (!cycle || text(cycle.empresa_id, 160) !== empresaId || cycle?.arquivado === true) {
    throw new RecordingMaterialsError(404, "Ciclo da gravação não encontrado.", "RECORDING_CYCLE_NOT_FOUND");
  }
  const selectionFolderId = text(cycle.driveProjetosFolderId, 300);
  if (!selectionFolderId) {
    throw new RecordingMaterialsError(409, "Prepare a estrutura do Drive deste ciclo antes de liberar materiais.", "RECORDING_DRIVE_STRUCTURE_REQUIRED");
  }
  const [tasks, pieces] = await Promise.all([
    entities.Tarefa.filter({ empresa_id: empresaId, ciclo_mensal_id: cycleId }, "ordem", 200),
    entities.PecaConteudo?.filter
      ? entities.PecaConteudo.filter({ empresa_id: empresaId, ciclo_mensal_id: cycleId }, "ordem_da_peca", 200)
      : Promise.resolve([]),
  ]);
  const editingTask = (Array.isArray(tasks) ? tasks : [])
    .filter((row: any) => row?.arquivado !== true && !["cancelada", "concluida"].includes(text(row?.status, 80)))
    .filter((row: any) => text(row?.tipo, 80) === "edicao" && !text(row?.peca_conteudo_id, 160))
    .sort((a: any, b: any) => Number(a?.ordem || 9999) - Number(b?.ordem || 9999))[0] || null;
  const videoPieces = (Array.isArray(pieces) ? pieces : [])
    .filter((piece: any) => piece?.arquivado !== true && piece?.status_da_peca !== "cancelado" && VIDEO_TYPES.has(text(piece?.tipo_de_peca, 80)))
    .sort((a: any, b: any) => Number(a?.ordem_da_peca || 0) - Number(b?.ordem_da_peca || 0));
  return { task, cycle, cycleId, clientId: text(cycle?.cliente_id || task?.cliente_id, 160), selectionFolderId, editingTask, videoPieces };
}

async function loadFolders(options: {
  entities: any;
  empresaId: string;
  cycleId: string;
  clientId: string;
  selectionFolderId: string;
  accessToken: string;
  fetchImpl: typeof fetch;
}) {
  const children = await driveChildren(options.fetchImpl, options.accessToken, options.selectionFolderId, 200);
  const folders = children
    .filter((item: any) => isRecordingFolder(item, options.cycleId, options.clientId))
    .sort((a: any, b: any) => folderIndex(a) - folderIndex(b));
  const events = await options.entities.EventoSistema.filter({
    empresa_id: options.empresaId,
    comando: "recording_material_released",
  }, "-data_evento", 500).catch(() => []);
  const releasedByKey = new Map<string, any>();
  for (const event of Array.isArray(events) ? events : []) {
    const key = text(event?.correlation_id, 300);
    if (key.startsWith(`recording-material:${options.cycleId}:`)) releasedByKey.set(key, event);
  }
  return folders.map((folder: any) => publicFolder(folder, releasedByKey, options.cycleId));
}

async function folderHasMaterial(fetchImpl: typeof fetch, accessToken: string, folderId: string) {
  const children = await driveChildren(fetchImpl, accessToken, folderId, 5);
  return children.length > 0;
}

async function persistRecordingRelease(options: {
  entities: any; empresaId: string; context: any; folder: any; userId: string; now: Date;
}) {
  const { entities, empresaId, context, folder, userId, now } = options;
  const key = releaseKey(context.cycleId, folder.id);
  const linkedPiece = context.videoPieces?.[Math.max(0, Number(folder.index || 1) - 1)] || null;
  if (linkedPiece?.id && text(linkedPiece.link_brutos, 2000) !== folder.url) {
    await entities.PecaConteudo.update(linkedPiece.id, {
      link_brutos: folder.url,
      ...(["briefing", "roteiro"].includes(text(linkedPiece.status_da_peca, 80))
        ? { status_da_peca: "producao" }
        : {}),
    });
  }

  let editingTask = context.editingTask;
  const editingStarted = text(editingTask.status, 80) !== "em_andamento";
  if (editingStarted) {
    editingTask = await entities.Tarefa.update(editingTask.id, {
      status: "em_andamento",
      concluida: false,
      ...(text(editingTask.data_inicio, 100) ? {} : { data_inicio: now.toISOString() }),
    });
  }

  const after = {
    ciclo_mensal_id: context.cycleId,
    cliente_id: context.clientId,
    recording_task_id: context.task.id,
    editing_task_id: editingTask.id,
    material_folder_id: folder.id,
    material_index: folder.index,
    material_label: folder.label,
    material_url: folder.url,
    editing_started: editingStarted,
    peca_conteudo_id: linkedPiece?.id || "",
  };
  await entities.EventoSistema.create({
    empresa_id: empresaId,
    entidade: "Tarefa",
    registro_id: context.task.id,
    acao: "material_released",
    dados_anteriores: "{}",
    dados_posteriores: JSON.stringify(after),
    usuario_id: text(userId, 160),
    origem: "funcao_backend",
    comando: "recording_material_released",
    correlation_id: key,
    causation_id: editingTask.id,
    status_processamento: "nao_aplicavel",
    processado_pelo_agente: false,
    erro_processamento: "",
    data_evento: now.toISOString(),
  });

  return editingTask;
}

// Reconcilia uploads recentes: sem depender de um clique de "Liberar".
// Usa o registro de liberacao do proprio sistema como chave idempotente.
export async function scanRecordingMaterials(options: {
  entities: any; fetchImpl: typeof fetch; now: Date;
  getGoogleAccess: typeof getCompanyGoogleAccess; empresaId?: string;
}) {
  const { entities, fetchImpl, now, getGoogleAccess } = options;
  const recentCutoff = now.getTime() - 96 * 60 * 60 * 1000;
  const settledCutoff = now.getTime() - 2 * 60 * 1000;
  const connections = options.empresaId
    ? [{ empresa_id: options.empresaId }]
    : await entities.GoogleConnection.filter({ status: "active" }, "-updated_date", 500);
  const companyIds = [...new Set((Array.isArray(connections) ? connections : [])
    .filter((row: any) => row?.drive_enabled !== false)
    .map((row: any) => text(row.empresa_id, 160)).filter(Boolean))];
  let foldersChecked = 0;
  let released = 0;
  let skipped = 0;
  let failed = 0;
  for (const empresaId of companyIds) {
    try {
      const company = await entities.Empresa.get(empresaId).catch(() => null);
      if (!company || company.arquivado === true || company.status !== "ativa") continue;
      const google = await getGoogleAccess({ entities, empresaId, fetchImpl, requireService: "drive" });
      const token = text(google?.accessToken, 5000);
      if (!token) { failed += 1; continue; }
      const cycles = await entities.CicloMensal.filter({ empresa_id: empresaId }, "-mes_referencia", 100);
      for (const cycle of Array.isArray(cycles) ? cycles : []) {
        if (cycle?.arquivado === true || ["concluido", "cancelado"].includes(text(cycle?.status_do_ciclo, 80))) continue;
        if (!text(cycle?.driveProjetosFolderId, 300)) continue;
        const end = text(cycle?.periodo_fim || cycle?.prazo_do_mes, 20);
        if (end && Date.parse(end + "T23:59:00-03:00") < recentCutoff) continue;
        // Limite defensivo por rodada: o proximo agendamento continua a reconciliacao.
        if (foldersChecked >= 150) break;
        try {
          const tasks = await entities.Tarefa.filter({ empresa_id: empresaId, ciclo_mensal_id: cycle.id }, "ordem", 100);
          const recordingTask = (Array.isArray(tasks) ? tasks : []).find((task: any) =>
            task?.arquivado !== true && isRecordingHandoffTask(task) &&
            !["cancelada", "concluida"].includes(text(task.status, 80)));
          if (!recordingTask) continue;
          const context = await loadContext(entities, empresaId, recordingTask.id);
          if (!context.editingTask) continue;
          const folders = await loadFolders({
            entities, empresaId, cycleId: context.cycleId, clientId: context.clientId,
            selectionFolderId: context.selectionFolderId, accessToken: token, fetchImpl,
          });
          for (const folder of folders) {
            if (folder.released || foldersChecked >= 150) continue;
            const linkedPiece = context.videoPieces?.[Math.max(0, Number(folder.index || 1) - 1)];
            if (linkedPiece && ["publicado", "aprovado", "cancelado", "aguardando_aprovacao"].includes(text(linkedPiece.status_da_peca, 80))) continue;
            foldersChecked += 1;
            // Somente video real, upload finalizado e com data valida; arquivo de
            // imagem/roteiro ou pasta antiga nunca inicia automaticamente a edicao.
            const children = await driveChildren(fetchImpl, token, folder.id, 100);
            const recentVideo = children.some((file: any) => {
              const mime = text(file.mimeType, 100);
              const name = text(file.name, 200);
              const createdAt = Date.parse(text(file.createdTime, 100));
              return (mime.startsWith("video/") || /\.(mp4|mov|m4v|avi|mkv)$/i.test(name))
                && Number.isFinite(createdAt) && createdAt >= recentCutoff && createdAt <= settledCutoff
                && Number(file.size || 1) > 0;
            });
            if (!recentVideo) { skipped += 1; continue; }
            await persistRecordingRelease({
              entities, empresaId, context, folder, userId: "automacao:drive_material_scan", now,
            });
            released += 1;
          }
        } catch {
          // Uma pasta indisponivel nao pode impedir o processamento de outros clientes.
          failed += 1;
        }
      }
    } catch {
      failed += 1;
    }
  }
  return { companies: companyIds.length, foldersChecked, released, skipped, failed };
}

export async function handleRequest(request: Request, dependencies: RecordingMaterialsDependencies = {}) {
  const deps = {
    createClient: dependencies.createClient || createClientFromRequest,
    fetchImpl: dependencies.fetchImpl || fetch,
    now: dependencies.now || (() => new Date()),
    getGoogleAccess: dependencies.getGoogleAccess || getCompanyGoogleAccess,
  };
  const base44 = deps.createClient(request);
  try {
    const user = await base44.auth.me().catch(() => null);
    if (!user) throw new RecordingMaterialsError(401, "Entre novamente no Next OS.", "UNAUTHORIZED");
    const body = await request.json().catch(() => ({})) as Record<string, any>;
    const entities = base44.asServiceRole.entities;
    const operation = text(body?.operation || body?.mode, 80);
    if (operation === "scan") {
      if (String(user.role || "").toLowerCase() !== "admin") {
        throw new RecordingMaterialsError(403, "Verificacao automatica restrita a administradores.", "SCAN_FORBIDDEN");
      }
      const summary = await scanRecordingMaterials({
        entities, fetchImpl: deps.fetchImpl, now: deps.now(), getGoogleAccess: deps.getGoogleAccess,
        empresaId: text(body?.empresaId, 160),
      });
      return Response.json({ ok: true, mode: "scan", ...summary });
    }
    const access = await resolveAccessProfile(user, entities, {
      allowBootstrap: false,
      touchLastAccess: false,
      empresaId: text(body?.empresaId, 160),
    });
    const profile = access.rawProfile;
    const empresaId = text(profile?.empresa_id, 160);
    if (!access.allowed || !empresaId || profile?.status !== "ativo") {
      throw new RecordingMaterialsError(403, "Acesso não autorizado.", "FORBIDDEN");
    }
    const recordingTaskId = text(body?.recordingTaskId, 160);
    if (!recordingTaskId) throw new RecordingMaterialsError(400, "Informe a tarefa de gravação.", "RECORDING_TASK_REQUIRED");
    const context = await loadContext(entities, empresaId, recordingTaskId);
    if (!canOperateRecording(profile, user, context.task)) {
      throw new RecordingMaterialsError(403, "Somente o responsável pela gravação pode liberar estes materiais.", "RECORDING_RELEASE_FORBIDDEN");
    }
    const google = await deps.getGoogleAccess({
      entities,
      empresaId,
      fetchImpl: deps.fetchImpl,
      requireService: "drive",
    });
    const accessToken = text(google?.accessToken, 5000);
    if (!accessToken) throw new RecordingMaterialsError(409, "Conecte o Google Drive desta empresa.", "GOOGLE_NOT_CONNECTED");

    const folders = await loadFolders({
      entities,
      empresaId,
      cycleId: context.cycleId,
      clientId: context.clientId,
      selectionFolderId: context.selectionFolderId,
      accessToken,
      fetchImpl: deps.fetchImpl,
    });

    if (operation === "list") {
      return Response.json({
        ok: true,
        folders,
        editingTask: context.editingTask ? { id: context.editingTask.id, status: context.editingTask.status, titulo: context.editingTask.titulo } : null,
      });
    }

    if (operation !== "release") {
      throw new RecordingMaterialsError(400, "Operação de materiais não reconhecida.", "INVALID_RECORDING_MATERIAL_OPERATION");
    }
    if (!context.editingTask) {
      throw new RecordingMaterialsError(409, "Crie ou reative a tarefa de edição deste ciclo antes de liberar materiais.", "EDITING_TASK_NOT_AVAILABLE");
    }
    const folderId = text(body?.folderId, 300);
    const folder = folders.find((item: any) => item.id === folderId);
    if (!folder) throw new RecordingMaterialsError(404, "Pasta de gravação não encontrada neste ciclo.", "RECORDING_FOLDER_NOT_FOUND");
    const key = releaseKey(context.cycleId, folderId);
    if (folder.released) {
      return Response.json({ ok: true, released: true, idempotent: true, folder, folders, editingTask: context.editingTask });
    }
    if (!await folderHasMaterial(deps.fetchImpl, accessToken, folderId)) {
      throw new RecordingMaterialsError(409, `${folder.label} ainda está vazia. Envie o material antes de liberar para edição.`, "RECORDING_FOLDER_EMPTY");
    }

    const now = deps.now();
    const editingTask = await persistRecordingRelease({ entities, empresaId, context, folder, userId: text(user.id, 160), now });
    const refreshedFolders = folders.map((item: any) => item.id === folder.id
      ? { ...item, released: true, releasedAt: now.toISOString() }
      : item);
    return Response.json({
      ok: true,
      released: true,
      idempotent: false,
      folder: { ...folder, released: true, releasedAt: now.toISOString() },
      folders: refreshedFolders,
      editingTask: { id: editingTask.id, status: editingTask.status, titulo: editingTask.titulo },
    });
  } catch (caught) {
    const failure = caught instanceof RecordingMaterialsError
      ? caught
      : caught instanceof GoogleWorkspaceError
        ? new RecordingMaterialsError(caught.status, caught.message, caught.code)
        : new RecordingMaterialsError(503, "Não foi possível consultar ou liberar os materiais da gravação.", "RECORDING_MATERIALS_FAILED");
    return Response.json({ error: failure.message, code: failure.code }, { status: failure.status });
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
