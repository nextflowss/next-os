import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canPerform, normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";
import { GoogleWorkspaceError, getCompanyGoogleAccess, googleText } from "../../shared/google-workspace.ts";

const DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3/files";
const DRIVE_API = "https://www.googleapis.com/drive/v3/files";
const PDF_MIME = "application/pdf";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const PRODUCTION_FOLDER_NAME = "02_ROTEIROS_PRODUCAO";
const MAX_PDF_BYTES = 20 * 1024 * 1024;

export type SaveRoteiroPdfDependencies = {
  createClient: (request: Request) => any;
  fetch?: typeof fetch;
  now?: () => Date;
  log?: (event: Record<string, unknown>) => void;
};

const defaultDependencies: SaveRoteiroPdfDependencies = {
  createClient: createClientFromRequest,
};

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

function isAdmin(user: any) {
  return normalizeRole(user?.nextos_profile?.papel) === "admin";
}

function canOperateClient(user: any, cliente: any) {
  void cliente;
  return canPerform(user?.nextos_profile, "update", "PecaConteudo");
}

function canOperateRoteiroConversation(user: any, conversa: any, empresaId: string) {
  if (isAdmin(user)) return true;
  const email = String(user?.email || "").trim().toLowerCase();
  const owns = Boolean(email && String(conversa?.created_by || "").trim().toLowerCase() === email);
  if (owns) return true;
  const sharedClientRoteiro = String(conversa?.empresa_id || "") === empresaId
    && String(conversa?.tipo || "") === "roteiro"
    && Boolean(String(conversa?.cliente_id || "").trim());
  return sharedClientRoteiro && canPerform(user?.nextos_profile, "use_ai", "PecaConteudo");
}

function sanitizeFileName(value: unknown) {
  const cleaned = String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/\.{2,}/g, ".")
    .trim()
    .slice(0, 150);
  const base = cleaned || "Roteiro";
  return base.toLowerCase().endsWith(".pdf") ? base : `${base}.pdf`;
}

function defaultFileName(cliente: any, conversa: any, peca: any, now: Date) {
  const nomeCliente = cliente?.nome_fantasia || cliente?.razao_social || cliente?.nome || "Cliente";
  const assunto = peca?.nome_peca || peca?.tema_titulo || conversa?.titulo || "Roteiro";
  return sanitizeFileName(`Roteiro - ${nomeCliente} - ${assunto} - ${now.toISOString().slice(0, 10)}`);
}

function escapeDriveQuery(value: unknown) {
  return String(value ?? "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function multipartRelated(metadata: Record<string, unknown>, pdf: File) {
  const boundary = `nextos_${crypto.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}`}`;
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    JSON.stringify(metadata),
    `\r\n--${boundary}\r\nContent-Type: ${PDF_MIME}\r\n\r\n`,
    pdf,
    `\r\n--${boundary}--`,
  ], { type: `multipart/related; boundary=${boundary}` });
  return { body, contentType: body.type };
}

async function readJson(response: Response): Promise<any> {
  const raw = await response.text().catch(() => "");
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

type DrivePermission = {
  id?: string;
  type?: string;
  role?: string;
  allowFileDiscovery?: boolean;
};

async function ensureAnyoneReader(fileId: string, accessToken: string, fetchImpl: typeof fetch) {
  const listParams = new URLSearchParams({
    fields: "permissions(id,type,role,allowFileDiscovery)",
    supportsAllDrives: "true",
  });
  const listResponse = await fetchImpl(`${DRIVE_API}/${encodeURIComponent(fileId)}/permissions?${listParams}`, {
    method: "GET",
    headers: { authorization: `Bearer ${accessToken}` },
  });
  const listData = await readJson(listResponse);
  if (!listResponse.ok) {
    throw new SafeFunctionError(503, "O PDF foi salvo, mas não foi possível liberar a leitura para o cliente.", "DRIVE_SHARE_FAILED");
  }

  const permissions = Array.isArray(listData?.permissions) ? listData.permissions as DrivePermission[] : [];
  const existing = permissions.find((permission) => permission.type === "anyone");
  if (existing?.role === "reader" && existing.allowFileDiscovery !== true) return;

  const params = new URLSearchParams({ supportsAllDrives: "true" });
  const permissionUrl = existing?.id
    ? `${DRIVE_API}/${encodeURIComponent(fileId)}/permissions/${encodeURIComponent(existing.id)}?${params}`
    : `${DRIVE_API}/${encodeURIComponent(fileId)}/permissions?${params}`;
  const permissionBody = existing?.id
    ? { role: "reader", allowFileDiscovery: false }
    : { type: "anyone", role: "reader", allowFileDiscovery: false };
  const permissionResponse = await fetchImpl(permissionUrl, {
    method: existing?.id ? "PATCH" : "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(permissionBody),
  });
  if (!permissionResponse.ok) {
    throw new SafeFunctionError(503, "O PDF foi salvo, mas não foi possível liberar a leitura para o cliente.", "DRIVE_SHARE_FAILED");
  }
}

async function removeAnyonePermission(fileId: string, accessToken: string, fetchImpl: typeof fetch) {
  const params = new URLSearchParams({
    fields: "permissions(id,type,role)",
    supportsAllDrives: "true",
  });
  const response = await fetchImpl(`${DRIVE_API}/${encodeURIComponent(fileId)}/permissions?${params}`, {
    method: "GET",
    headers: { authorization: `Bearer ${accessToken}` },
  });
  const data = await readJson(response);
  if (!response.ok) throw new SafeFunctionError(503, "Não foi possível proteger o arquivo de produção no Drive.", "DRIVE_PRIVACY_FAILED");
  const permissions = Array.isArray(data?.permissions) ? data.permissions as DrivePermission[] : [];
  for (const permission of permissions.filter((item) => item.type === "anyone" && item.id)) {
    const deleteParams = new URLSearchParams({ supportsAllDrives: "true" });
    const deleteResponse = await fetchImpl(`${DRIVE_API}/${encodeURIComponent(fileId)}/permissions/${encodeURIComponent(String(permission.id))}?${deleteParams}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${accessToken}` },
    });
    if (!deleteResponse.ok) throw new SafeFunctionError(503, "Não foi possível proteger o arquivo de produção no Drive.", "DRIVE_PRIVACY_FAILED");
  }
}

async function ensureProductionFolder(options: {
  cycleFolderId: string;
  clienteId: string;
  cicloId: string;
  accessToken: string;
  fetchImpl: typeof fetch;
}) {
  const appProperties = {
    nextos_client_id: options.clienteId,
    nextos_cycle_id: options.cicloId,
    nextos_folder_role: "cycle_internal_production",
  };
  const escapedParent = escapeDriveQuery(options.cycleFolderId);
  const query = [
    `mimeType = '${FOLDER_MIME}'`,
    "trashed = false",
    `'${escapedParent}' in parents`,
    `appProperties has { key='nextos_client_id' and value='${escapeDriveQuery(options.clienteId)}' }`,
    `appProperties has { key='nextos_cycle_id' and value='${escapeDriveQuery(options.cicloId)}' }`,
    `appProperties has { key='nextos_folder_role' and value='cycle_internal_production' }`,
  ].join(" and ");
  const listParams = new URLSearchParams({
    q: query,
    fields: "files(id,name,appProperties)",
    pageSize: "10",
    spaces: "drive",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  const listResponse = await options.fetchImpl(`${DRIVE_API}?${listParams}`, {
    method: "GET",
    headers: { authorization: `Bearer ${options.accessToken}` },
  });
  const listData = await readJson(listResponse);
  if (!listResponse.ok) throw new SafeFunctionError(503, "Não foi possível localizar a pasta privada de produção.", "DRIVE_LOOKUP_FAILED");
  let folder = Array.isArray(listData?.files) ? listData.files[0] || null : null;

  if (!folder) {
    const nameQuery = [
      `mimeType = '${FOLDER_MIME}'`,
      "trashed = false",
      `'${escapedParent}' in parents`,
      `name = '${escapeDriveQuery(PRODUCTION_FOLDER_NAME)}'`,
    ].join(" and ");
    const byNameParams = new URLSearchParams({
      q: nameQuery,
      fields: "files(id,name,appProperties)",
      pageSize: "10",
      spaces: "drive",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
    });
    const byNameResponse = await options.fetchImpl(`${DRIVE_API}?${byNameParams}`, {
      method: "GET",
      headers: { authorization: `Bearer ${options.accessToken}` },
    });
    const byNameData = await readJson(byNameResponse);
    if (!byNameResponse.ok) throw new SafeFunctionError(503, "Não foi possível localizar a pasta privada de produção.", "DRIVE_LOOKUP_FAILED");
    folder = Array.isArray(byNameData?.files) ? byNameData.files[0] || null : null;
  }

  if (!folder) {
    const createParams = new URLSearchParams({ fields: "id,name", supportsAllDrives: "true" });
    const createResponse = await options.fetchImpl(`${DRIVE_API}?${createParams}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${options.accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: PRODUCTION_FOLDER_NAME,
        mimeType: FOLDER_MIME,
        parents: [options.cycleFolderId],
        appProperties,
      }),
    });
    folder = await readJson(createResponse);
    if (!createResponse.ok || !folder?.id) {
      throw new SafeFunctionError(503, "Não foi possível criar a pasta privada de produção.", "DRIVE_FOLDER_CREATE_FAILED");
    }
  }

  await removeAnyonePermission(String(folder.id), options.accessToken, options.fetchImpl);
  return String(folder.id);
}

async function ensureFileInFolder(options: {
  fileId: string;
  targetFolderId: string;
  accessToken: string;
  fetchImpl: typeof fetch;
}) {
  const getParams = new URLSearchParams({ fields: "id,parents", supportsAllDrives: "true" });
  const getResponse = await options.fetchImpl(`${DRIVE_API}/${encodeURIComponent(options.fileId)}?${getParams}`, {
    method: "GET",
    headers: { authorization: `Bearer ${options.accessToken}` },
  });
  const current = await readJson(getResponse);
  if (!getResponse.ok) throw new SafeFunctionError(503, "Não foi possível verificar a pasta do PDF de produção.", "DRIVE_LOOKUP_FAILED");
  const parents = Array.isArray(current?.parents) ? current.parents.map(String) : [];
  if (parents.includes(options.targetFolderId)) return;

  const moveParams = new URLSearchParams({
    addParents: options.targetFolderId,
    ...(parents.length ? { removeParents: parents.join(",") } : {}),
    fields: "id,parents",
    supportsAllDrives: "true",
  });
  const moveResponse = await options.fetchImpl(`${DRIVE_API}/${encodeURIComponent(options.fileId)}?${moveParams}`, {
    method: "PATCH",
    headers: { authorization: `Bearer ${options.accessToken}` },
  });
  if (!moveResponse.ok) throw new SafeFunctionError(503, "Não foi possível mover o PDF para a pasta privada de produção.", "DRIVE_MOVE_FAILED");
}

async function uploadPdf(options: {
  pdf: File;
  fileName: string;
  fileRole: "cliente" | "producao";
  folderId: string;
  existingFileId?: string;
  conversaId: string;
  clienteId: string;
  generationId?: string;
  accessToken: string;
  fetchImpl: typeof fetch;
}) {
  const updating = Boolean(options.existingFileId);
  const metadata = {
    name: options.fileName,
    mimeType: PDF_MIME,
    ...(!updating ? { parents: [options.folderId] } : {}),
    appProperties: {
      nextos_client_id: options.clienteId,
      nextos_conversation_id: options.conversaId,
      ...(options.generationId ? { nextos_generation_id: options.generationId } : {}),
      nextos_file_role: `roteiro_${options.fileRole}_pdf`,
    },
  };
  const multipart = multipartRelated(metadata, options.pdf);
  const params = new URLSearchParams({
    uploadType: "multipart",
    fields: "id,name,webViewLink",
    supportsAllDrives: "true",
  });
  const url = updating
    ? `${DRIVE_UPLOAD_API}/${encodeURIComponent(options.existingFileId || "")}?${params}`
    : `${DRIVE_UPLOAD_API}?${params}`;
  const response = await options.fetchImpl(url, {
    method: updating ? "PATCH" : "POST",
    headers: {
      authorization: `Bearer ${options.accessToken}`,
      "content-type": multipart.contentType,
    },
    body: multipart.body,
  });
  const data = await readJson(response);
  if (!response.ok) {
    const code = response.status === 404 ? "DRIVE_FILE_NOT_FOUND" : "DRIVE_UPLOAD_FAILED";
    throw new SafeFunctionError(503, "Não foi possível salvar o PDF no Google Drive.", code);
  }
  return data;
}

async function findExistingPdf(options: {
  folderId: string;
  conversaId: string;
  clienteId: string;
  fileRole: "cliente" | "producao";
  generationId?: string;
  accessToken: string;
  fetchImpl: typeof fetch;
}) {
  const query = [
    `mimeType = '${PDF_MIME}'`,
    "trashed = false",
    `'${escapeDriveQuery(options.folderId)}' in parents`,
    `appProperties has { key='nextos_client_id' and value='${escapeDriveQuery(options.clienteId)}' }`,
    `appProperties has { key='nextos_conversation_id' and value='${escapeDriveQuery(options.conversaId)}' }`,
    ...(options.generationId ? [`appProperties has { key='nextos_generation_id' and value='${escapeDriveQuery(options.generationId)}' }`] : []),
    `appProperties has { key='nextos_file_role' and value='roteiro_${options.fileRole}_pdf' }`,
  ].join(" and ");
  const params = new URLSearchParams({
    q: query,
    fields: "files(id,name,webViewLink,appProperties)",
    pageSize: "10",
    spaces: "drive",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  const response = await options.fetchImpl(`${DRIVE_API}?${params}`, {
    method: "GET",
    headers: { authorization: `Bearer ${options.accessToken}` },
  });
  const data = await readJson(response);
  if (!response.ok) {
    throw new SafeFunctionError(503, "Não foi possível verificar o PDF no Google Drive.", "DRIVE_LOOKUP_FAILED");
  }
  return Array.isArray(data?.files) ? data.files[0] || null : null;
}

function safeLog(dependencies: SaveRoteiroPdfDependencies, event: Record<string, unknown>) {
  if (dependencies.log) dependencies.log(event);
  else console.error("[saveRoteiroPdfToDrive]", event);
}

async function appendSanitizedAudit(base44: any, user: any, empresaId: string, conversaId: string, fileId: string, savedAt: string) {
  const correlationId = crypto.randomUUID?.() || `drive-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const snapshot = JSON.stringify({
    id: conversaId,
    drive_pdf_saved_at: savedAt,
    drive_pdf_configurado: Boolean(fileId),
    politica_redacao: "conversa-drive-pdf-v1",
  });
  await base44.asServiceRole.entities.EventoSistema.create({
    empresa_id: empresaId,
    entidade: "ConversaIA",
    registro_id: conversaId,
    acao: "update",
    dados_anteriores: JSON.stringify({ id: conversaId, politica_redacao: "conversa-drive-pdf-v1" }),
    dados_posteriores: snapshot,
    usuario_id: String(user?.id || "usuario-autenticado"),
    origem: "funcao_backend",
    comando: "SalvarRoteiroPdfNoDrive",
    correlation_id: correlationId,
    causation_id: "",
    status_processamento: "nao_aplicavel",
    processado_pelo_agente: false,
    erro_processamento: "",
    data_evento: savedAt,
  });
}

export async function handleRequest(
  request: Request,
  dependencies: SaveRoteiroPdfDependencies = defaultDependencies,
): Promise<Response> {
  const base44 = dependencies.createClient(request);
  const fetchImpl = dependencies.fetch || fetch;
  const now = dependencies.now || (() => new Date());

  try {
    const user = await base44.auth.me();
    if (!user) throw new SafeFunctionError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHORIZED");
    const access = await resolveAccessProfile(user, base44.asServiceRole.entities, { allowBootstrap: true, touchLastAccess: false });
    user.nextos_profile = access.rawProfile;
    const empresaId = String(access.rawProfile?.empresa_id || "").trim();
    if (!access.allowed || !user.nextos_profile) throw new SafeFunctionError(403, "Acesso negado.", "FORBIDDEN");

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new SafeFunctionError(400, "Envie o PDF usando multipart/form-data.", "INVALID_MULTIPART");
    }

    const pdf = form.get("pdf");
    const clienteId = String(form.get("clienteId") || "").trim();
    const cicloId = String(form.get("cicloId") || "").trim();
    const conversaId = String(form.get("conversaId") || "").trim();
    const pecaId = String(form.get("pecaId") || "").trim();
    const requestedGenerationId = String(form.get("generationId") || "").trim();
    const fileRoleRaw = String(form.get("fileRole") || "cliente").trim().toLowerCase();
    if (!['cliente', 'producao'].includes(fileRoleRaw)) {
      throw new SafeFunctionError(400, "A versão do PDF deve ser cliente ou produção.", "INVALID_FILE_ROLE");
    }
    const fileRole = fileRoleRaw as "cliente" | "producao";
    if (!(pdf instanceof File) || pdf.type !== PDF_MIME || pdf.size === 0 || pdf.size > MAX_PDF_BYTES) {
      throw new SafeFunctionError(400, "O arquivo deve ser um PDF válido de até 20 MB.", "INVALID_PDF");
    }
    const signature = new TextDecoder().decode(await pdf.slice(0, 5).arrayBuffer());
    if (signature !== "%PDF-") {
      throw new SafeFunctionError(400, "O arquivo enviado não possui uma assinatura PDF válida.", "INVALID_PDF");
    }
    if (!clienteId || !cicloId || !conversaId) {
      throw new SafeFunctionError(400, "clienteId, cicloId e conversaId são obrigatórios.", "INVALID_CONTEXT");
    }

    const entities = base44.asServiceRole.entities;
    const [cliente, ciclo, conversa, peca] = await Promise.all([
      entities.Cliente.get(clienteId).catch(() => null),
      entities.CicloMensal.get(cicloId).catch(() => null),
      entities.ConversaIA.get(conversaId).catch(() => null),
      pecaId ? entities.PecaConteudo.get(pecaId).catch(() => null) : Promise.resolve(null),
    ]);
    if (!cliente || !ciclo || !conversa || (pecaId && !peca)) {
      throw new SafeFunctionError(404, "Não foi possível localizar todo o contexto do roteiro.", "CONTEXT_NOT_FOUND");
    }
    const tenantRecords = [cliente, ciclo, conversa, ...(peca ? [peca] : [])];
    if (!empresaId || tenantRecords.some((record: any) => String(record?.empresa_id || "") !== empresaId)) {
      throw new SafeFunctionError(404, "Não foi possível localizar todo o contexto do roteiro.", "CONTEXT_NOT_FOUND");
    }
    if (!canOperateClient(user, cliente) || !canOperateRoteiroConversation(user, conversa, empresaId)) {
      throw new SafeFunctionError(403, "Você não tem permissão para salvar este roteiro.", "FORBIDDEN");
    }
    if (
      ciclo.cliente_id !== clienteId
      || conversa.cliente_id !== clienteId
      || conversa.ciclo_mensal_id !== cicloId
      || (peca && ((peca.cliente_id && peca.cliente_id !== clienteId) || peca.ciclo_mensal_id !== cicloId))
      || (peca && conversa.peca_conteudo_id !== peca.id)
      || (!peca && conversa.peca_conteudo_id)
    ) {
      throw new SafeFunctionError(400, "Cliente, ciclo, peça e conversa não possuem um vínculo válido.", "INVALID_RELATIONSHIP");
    }
    if (!ciclo.driveRoteirosFolderId || !ciclo.driveFolderId) {
      throw new SafeFunctionError(409, "Crie a estrutura do Drive para este ciclo antes de salvar.", "DRIVE_STRUCTURE_REQUIRED");
    }

    const generationRows = typeof entities.RoteiroGeracao?.filter === "function"
      ? await entities.RoteiroGeracao.filter({ conversa_id: conversaId, empresa_id: empresaId }, "numero_geracao", 500).catch(() => [])
      : [];
    const generations = Array.isArray(generationRows) ? generationRows : [];
    let generation = requestedGenerationId
      ? generations.find((item: any) => String(item?.id || "") === requestedGenerationId) || null
      : generations.at(-1) || null;
    if (requestedGenerationId && !generation) {
      throw new SafeFunctionError(400, "A geração informada não pertence a esta conversa.", "INVALID_GENERATION");
    }
    for (const item of generations) {
      const patch: Record<string, string> = {};
      if (!item.cliente_id) patch.cliente_id = clienteId;
      if (!item.ciclo_mensal_id) patch.ciclo_mensal_id = cicloId;
      if (!item.peca_conteudo_id && pecaId) patch.peca_conteudo_id = pecaId;
      if (Object.keys(patch).length > 0) {
        await entities.RoteiroGeracao.update(item.id, patch).catch(() => undefined);
        if (generation?.id === item.id) generation = { ...generation, ...patch };
      }
    }

    let googleAccess;
    try {
      googleAccess = await getCompanyGoogleAccess({ entities, empresaId, requireService: "drive", fetchImpl });
    } catch (error) {
      if (error instanceof GoogleWorkspaceError) throw new SafeFunctionError(error.status, error.message, error.code);
      throw error;
    }
    const accessToken = googleText(googleAccess.accessToken, 5000);

    const savedAt = now().toISOString();
    const fileName = sanitizeFileName(form.get("fileName") || defaultFileName(cliente, conversa, peca, now()));
    const targetFolderId = fileRole === "producao"
      ? await ensureProductionFolder({
        cycleFolderId: String(ciclo.driveFolderId),
        clienteId,
        cicloId,
        accessToken,
        fetchImpl,
      })
      : String(ciclo.driveRoteirosFolderId);
    let recoveredFile = await findExistingPdf({
      folderId: targetFolderId,
      conversaId,
      clienteId,
      fileRole,
      generationId: generation?.id || "",
      accessToken,
      fetchImpl,
    });
    if (!recoveredFile && fileRole === "producao") {
      recoveredFile = await findExistingPdf({
        folderId: String(ciclo.driveRoteirosFolderId),
        conversaId,
        clienteId,
        fileRole,
        generationId: generation?.id || "",
        accessToken,
        fetchImpl,
      });
    }
    const storedRoleFileId = fileRole === "producao"
      ? String(generation?.drive_producao_pdf_file_id || "")
      : String(generation?.drive_cliente_pdf_file_id || "");
    const existingFileId = storedRoleFileId || String(recoveredFile?.id || "");
    let updatedExisting = Boolean(existingFileId);
    let uploaded;
    try {
      uploaded = await uploadPdf({
        pdf,
        fileName,
        fileRole,
        folderId: targetFolderId,
        existingFileId,
        conversaId,
        clienteId,
        generationId: generation?.id || "",
        accessToken,
        fetchImpl,
      });
    } catch (error) {
      if (!(error instanceof SafeFunctionError) || error.code !== "DRIVE_FILE_NOT_FOUND") throw error;
      updatedExisting = false;
      uploaded = await uploadPdf({
        pdf,
        fileName,
        fileRole,
        folderId: targetFolderId,
        conversaId,
        clienteId,
        generationId: generation?.id || "",
        accessToken,
        fetchImpl,
      });
    }

    const fileId = String(uploaded?.id || "");
    if (!fileId) throw new SafeFunctionError(503, "O Google Drive não retornou o arquivo salvo.", "INVALID_DRIVE_RESPONSE");
    if (fileRole === "cliente") {
      await ensureAnyoneReader(fileId, accessToken, fetchImpl);
    } else {
      await ensureFileInFolder({ fileId, targetFolderId, accessToken, fetchImpl });
      await removeAnyonePermission(fileId, accessToken, fetchImpl);
    }
    const webViewLink = String(uploaded?.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`);
    await entities.ConversaIA.update(conversaId, {
      drive_pdf_file_id: fileId,
      drive_pdf_url: webViewLink,
      drive_pdf_saved_at: savedAt,
    });
    if (peca) {
      await entities.PecaConteudo.update(peca.id, {
        roteiro_conversa_id: conversaId,
        roteiro_drive_file_id: fileId,
        roteiro_drive_url: webViewLink,
        roteiro_drive_saved_at: savedAt,
      });
    }
    if (generation) {
      const rolePrefix = fileRole === "producao" ? "drive_producao_pdf" : "drive_cliente_pdf";
      await entities.RoteiroGeracao.update(generation.id, {
        cliente_id: generation.cliente_id || clienteId,
        ciclo_mensal_id: generation.ciclo_mensal_id || cicloId,
        peca_conteudo_id: generation.peca_conteudo_id || pecaId || "",
        drive_pdf_file_id: fileId,
        drive_pdf_url: webViewLink,
        drive_pdf_saved_at: savedAt,
        [`${rolePrefix}_file_id`]: fileId,
        [`${rolePrefix}_url`]: webViewLink,
        [`${rolePrefix}_saved_at`]: savedAt,
        ...(fileRole === "cliente" ? {
          aprovacao_cliente_status: "aguardando_cliente",
          aprovacao_cliente_em: "",
          ajuste_cliente_solicitado_em: "",
          aprovacao_cliente_atualizado_em: savedAt,
        } : {}),
      });

      if (fileRole === "cliente" && !pecaId) {
        const taskRows = await entities.Tarefa.filter({ ciclo_mensal_id: cicloId, empresa_id: empresaId }, "-created_date", 100).catch(() => []);
        const scriptTask = (Array.isArray(taskRows) ? taskRows : []).find((task: any) =>
          task?.arquivado !== true
          && String(task?.tipo || "") === "roteiro"
          && !String(task?.peca_conteudo_id || "").trim(),
        );
        if (scriptTask?.id && (scriptTask.concluida === true || String(scriptTask.status || "") === "concluida")) {
          await entities.Tarefa.update(scriptTask.id, {
            concluida: false,
            status: "em_andamento",
            data_conclusao: "",
          }).catch(() => undefined);
        }
      }
    }

    await appendSanitizedAudit(base44, user, empresaId, conversaId, fileId, savedAt).catch(() => {
      safeLog(dependencies, { function: "saveRoteiroPdfToDrive", code: "AUDIT_APPEND_FAILED", status: 500 });
    });

    return Response.json({ ok: true, fileId, webViewLink, savedAt, updatedExisting, generationId: generation?.id || "", fileRole });
  } catch (caught) {
    const failure = caught instanceof SafeFunctionError
      ? caught
      : new SafeFunctionError(500, "Não foi possível salvar o PDF no Google Drive.", "SAVE_PDF_FAILED");
    safeLog(dependencies, { function: "saveRoteiroPdfToDrive", code: failure.code, status: failure.status });
    return errorResponse(failure);
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
