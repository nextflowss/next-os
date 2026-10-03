import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canPerform, resolveAccessProfile } from "./lib/nextos-access.ts";
import { GoogleWorkspaceError, getCompanyGoogleAccess, googleText } from "../../shared/google-workspace.ts";

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const STRUCTURE_VERSION = 8;

type DriveFile = {
  id: string;
  name?: string;
  trashed?: boolean;
  mimeType?: string;
  parents?: string[];
  webViewLink?: string;
  appProperties?: Record<string, string>;
};

export type DriveStructureDependencies = {
  createClient: (request: Request) => any;
  fetch?: typeof fetch;
  envGet?: (name: string) => string | undefined;
  now?: () => Date;
  log?: (event: Record<string, unknown>) => void;
};

const defaultDependencies: DriveStructureDependencies = {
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

function escapeDriveQuery(value: unknown) {
  return String(value ?? "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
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

async function driveJson(
  url: string,
  init: RequestInit,
  accessToken: string,
  fetchImpl: typeof fetch,
): Promise<any> {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${accessToken}`);
  const response = await fetchImpl(url, { ...init, headers });
  const data = await readJson(response);
  if (!response.ok) {
    const code = response.status === 404 ? "DRIVE_FOLDER_NOT_FOUND" : "DRIVE_UNAVAILABLE";
    throw new SafeFunctionError(503, "Não foi possível sincronizar a estrutura do Google Drive.", code);
  }
  return data;
}

async function getFolder(
  folderId: string,
  accessToken: string,
  fetchImpl: typeof fetch,
): Promise<DriveFile | null> {
  const params = new URLSearchParams({ fields: "id,name,trashed,mimeType,parents,appProperties", supportsAllDrives: "true" });
  try {
    const folder = await driveJson(
      `${DRIVE_API}/files/${encodeURIComponent(folderId)}?${params}`,
      { method: "GET" },
      accessToken,
      fetchImpl,
    );
    return folder?.trashed ? null : folder;
  } catch (error) {
    if (error instanceof SafeFunctionError && error.code === "DRIVE_FOLDER_NOT_FOUND") return null;
    throw error;
  }
}

export function buildDriveFolderUrl(folderId: string) {
  return `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}`;
}

export async function findFolder(options: {
  name: string;
  parentId: string;
  appProperties?: Record<string, string>;
  accessToken: string;
  fetchImpl?: typeof fetch;
}): Promise<DriveFile | null> {
  const fetchImpl = options.fetchImpl || fetch;
  const baseTerms = [
    `mimeType = '${FOLDER_MIME}'`,
    `trashed = false`,
    `'${escapeDriveQuery(options.parentId)}' in parents`,
  ];
  const propertyTerms = Object.entries(options.appProperties || {}).map(
    ([key, value]) => `appProperties has { key='${escapeDriveQuery(key)}' and value='${escapeDriveQuery(value)}' }`,
  );

  const runQuery = async (terms: string[]) => {
    const params = new URLSearchParams({
      q: terms.join(" and "),
      fields: "files(id,name,appProperties)",
      pageSize: "10",
      spaces: "drive",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
    });
    const data = await driveJson(`${DRIVE_API}/files?${params}`, { method: "GET" }, options.accessToken, fetchImpl);
    return Array.isArray(data?.files) ? data.files[0] || null : null;
  };

  if (propertyTerms.length > 0) {
    const byProperties = await runQuery([...baseTerms, ...propertyTerms]);
    if (byProperties) return byProperties;
  }

  return runQuery([...baseTerms, `name = '${escapeDriveQuery(options.name)}'`]);
}

export async function createFolder(options: {
  name: string;
  parentId: string;
  appProperties?: Record<string, string>;
  accessToken: string;
  fetchImpl?: typeof fetch;
}): Promise<DriveFile> {
  const params = new URLSearchParams({ fields: "id,name,appProperties", supportsAllDrives: "true" });
  return driveJson(
    `${DRIVE_API}/files?${params}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: options.name,
        mimeType: FOLDER_MIME,
        parents: [options.parentId],
        appProperties: options.appProperties || {},
      }),
    },
    options.accessToken,
    options.fetchImpl || fetch,
  );
}

export async function renameFolder(options: {
  folderId: string;
  name: string;
  appProperties?: Record<string, string>;
  accessToken: string;
  fetchImpl?: typeof fetch;
}): Promise<DriveFile> {
  const params = new URLSearchParams({ fields: "id,name,appProperties", supportsAllDrives: "true" });
  return driveJson(
    `${DRIVE_API}/files/${encodeURIComponent(options.folderId)}?${params}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: options.name, appProperties: options.appProperties || {} }),
    },
    options.accessToken,
    options.fetchImpl || fetch,
  );
}

async function tagFolder(options: {
  folderId: string;
  appProperties?: Record<string, string>;
  accessToken: string;
  fetchImpl: typeof fetch;
}) {
  if (!options.appProperties || Object.keys(options.appProperties).length === 0) return;
  const params = new URLSearchParams({ fields: "id,appProperties", supportsAllDrives: "true" });
  await driveJson(
    `${DRIVE_API}/files/${encodeURIComponent(options.folderId)}?${params}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ appProperties: options.appProperties }),
    },
    options.accessToken,
    options.fetchImpl,
  );
}

export async function ensureFolder(options: {
  name: string;
  parentId: string;
  knownFolderId?: string;
  appProperties?: Record<string, string>;
  accessToken: string;
  fetchImpl?: typeof fetch;
}): Promise<{ folder: DriveFile; alreadyExisted: boolean }> {
  const fetchImpl = options.fetchImpl || fetch;
  if (options.knownFolderId) {
    const known = await getFolder(options.knownFolderId, options.accessToken, fetchImpl);
    if (known) {
      const expectedRole = options.appProperties?.nextos_folder_role || "";
      const knownRole = known.appProperties?.nextos_folder_role || "";
      const parentMatches = !Array.isArray(known.parents) || known.parents.includes(options.parentId);
      const typeMatches = !known.mimeType || known.mimeType === FOLDER_MIME;
      const roleMatches = !knownRole || !expectedRole || knownRole === expectedRole;
      const legacyNameMatches = Boolean(knownRole) || !known.name || known.name === options.name;

      // IDs antigos podem apontar para a pasta errada (inclusive para a mesma
      // pasta usada por outro papel). Só reutilizamos quando a identidade e a
      // hierarquia são compatíveis; caso contrário procuramos/criamos a pasta
      // canônica sem sobrescrever a referência incorreta.
      if (parentMatches && typeMatches && roleMatches && legacyNameMatches) {
        const canonical = await renameFolder({
          folderId: known.id,
          name: options.name,
          appProperties: options.appProperties,
          accessToken: options.accessToken,
          fetchImpl,
        });
        return { folder: canonical, alreadyExisted: true };
      }
    }
  }

  const found = await findFolder({ ...options, fetchImpl });
  if (found) {
    await tagFolder({
      folderId: found.id,
      appProperties: options.appProperties,
      accessToken: options.accessToken,
      fetchImpl,
    });
    return { folder: found, alreadyExisted: true };
  }
  const folder = await createFolder({ ...options, fetchImpl });
  return { folder, alreadyExisted: false };
}

type DrivePermission = {
  id?: string;
  type?: string;
  role?: string;
  emailAddress?: string;
  allowFileDiscovery?: boolean;
};

async function listPermissions(folderId: string, accessToken: string, fetchImpl: typeof fetch): Promise<DrivePermission[]> {
  const params = new URLSearchParams({
    fields: "permissions(id,type,role,emailAddress,allowFileDiscovery)",
    supportsAllDrives: "true",
  });
  const data = await driveJson(
    `${DRIVE_API}/files/${encodeURIComponent(folderId)}/permissions?${params}`,
    { method: "GET" },
    accessToken,
    fetchImpl,
  );
  return Array.isArray(data?.permissions) ? data.permissions : [];
}

async function ensureUserPermission(
  folderId: string,
  email: string,
  accessToken: string,
  fetchImpl: typeof fetch,
  role = "writer",
) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  if (!normalizedEmail) return;
  const permissions = await listPermissions(folderId, accessToken, fetchImpl);
  const existing = permissions.find((permission) => (
    permission.type === "user"
    && String(permission.emailAddress || "").trim().toLowerCase() === normalizedEmail
  ));
  if (existing?.role === "owner" || existing?.role === role || (role === "reader" && existing?.role === "writer")) return;

  if (existing?.id) {
    const params = new URLSearchParams({ supportsAllDrives: "true" });
    await driveJson(
      `${DRIVE_API}/files/${encodeURIComponent(folderId)}/permissions/${encodeURIComponent(existing.id)}?${params}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role }),
      },
      accessToken,
      fetchImpl,
    );
    return;
  }

  const params = new URLSearchParams({
    supportsAllDrives: "true",
    sendNotificationEmail: "false",
  });
  await driveJson(
    `${DRIVE_API}/files/${encodeURIComponent(folderId)}/permissions?${params}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "user", role, emailAddress: normalizedEmail }),
    },
    accessToken,
    fetchImpl,
  );
}

async function ensureAnyoneReader(folderId: string, accessToken: string, fetchImpl: typeof fetch) {
  const permissions = await listPermissions(folderId, accessToken, fetchImpl);
  const existing = permissions.find((permission) => permission.type === "anyone");
  if (existing?.role === "reader" && existing.allowFileDiscovery !== true) return;

  if (existing?.id) {
    const params = new URLSearchParams({ supportsAllDrives: "true" });
    await driveJson(
      `${DRIVE_API}/files/${encodeURIComponent(folderId)}/permissions/${encodeURIComponent(existing.id)}?${params}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role: "reader", allowFileDiscovery: false }),
      },
      accessToken,
      fetchImpl,
    );
    return;
  }

  const params = new URLSearchParams({ supportsAllDrives: "true" });
  await driveJson(
    `${DRIVE_API}/files/${encodeURIComponent(folderId)}/permissions?${params}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "anyone", role: "reader", allowFileDiscovery: false }),
    },
    accessToken,
    fetchImpl,
  );
}

async function removeAnyonePermission(fileId: string, accessToken: string, fetchImpl: typeof fetch) {
  const permissions = await listPermissions(fileId, accessToken, fetchImpl);
  for (const permission of permissions.filter((item) => item.type === "anyone" && item.id)) {
    const params = new URLSearchParams({ supportsAllDrives: "true" });
    await driveJson(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}/permissions/${encodeURIComponent(String(permission.id))}?${params}`,
      { method: "DELETE" },
      accessToken,
      fetchImpl,
    );
  }
}

async function moveFileBetweenFolders(
  fileId: string,
  sourceFolderId: string,
  targetFolderId: string,
  accessToken: string,
  fetchImpl: typeof fetch,
) {
  const params = new URLSearchParams({
    addParents: targetFolderId,
    removeParents: sourceFolderId,
    fields: "id,parents",
    supportsAllDrives: "true",
  });
  await driveJson(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?${params}`,
    { method: "PATCH" },
    accessToken,
    fetchImpl,
  );
}

async function migrateExistingProductionPdfs(
  base44: any,
  empresaId: string,
  cicloId: string,
  scriptsFolderId: string,
  productionFolderId: string,
  accessToken: string,
  fetchImpl: typeof fetch,
) {
  const roteiroEntity = base44.asServiceRole.entities.RoteiroGeracao;
  const rows = typeof roteiroEntity?.filter === "function"
    ? await roteiroEntity.filter({ empresa_id: empresaId, ciclo_mensal_id: cicloId }, "-gerado_em", 500).catch(() => [])
    : [];
  const knownProductionIds = new Set((Array.isArray(rows) ? rows : [])
    .map((row: any) => String(row?.drive_producao_pdf_file_id || "").trim())
    .filter(Boolean));
  const knownClientIds = new Set((Array.isArray(rows) ? rows : [])
    .map((row: any) => {
      const clientId = String(row?.drive_cliente_pdf_file_id || "").trim();
      if (clientId) return clientId;
      const productionId = String(row?.drive_producao_pdf_file_id || "").trim();
      return productionId ? "" : String(row?.drive_pdf_file_id || "").trim();
    })
    .filter(Boolean));

  const escapedParent = escapeDriveQuery(scriptsFolderId);
  const params = new URLSearchParams({
    q: `'${escapedParent}' in parents and trashed = false`,
    fields: "files(id,name,appProperties)",
    pageSize: "500",
    spaces: "drive",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  const data = await driveJson(`${DRIVE_API}/files?${params}`, { method: "GET" }, accessToken, fetchImpl);
  const files = Array.isArray(data?.files) ? data.files : [];
  for (const file of files) {
    const fileId = String(file?.id || "").trim();
    if (!fileId) continue;
    const role = String(file?.appProperties?.nextos_file_role || "");
    const name = String(file?.name || "").toLowerCase();
    const isProduction = knownProductionIds.has(fileId)
      || role === "roteiro_producao_pdf"
      || name.includes("producao")
      || name.includes("produção");
    const isClient = knownClientIds.has(fileId)
      || role === "roteiro_cliente_pdf"
      || name.includes("cliente")
      || /^roteiros?[_ -]/.test(name);

    // 01_ROTEIROS será público. Por segurança, só permanece nele o que é
    // reconhecido explicitamente como material do cliente. Produção e arquivos
    // legados sem classificação ficam na pasta interna privada.
    if (isClient && !isProduction) continue;
    await moveFileBetweenFolders(fileId, scriptsFolderId, productionFolderId, accessToken, fetchImpl);
    await removeAnyonePermission(fileId, accessToken, fetchImpl);
  }
}

async function ensureExistingClientPdfReaders(
  base44: any,
  empresaId: string,
  cicloId: string,
  accessToken: string,
  fetchImpl: typeof fetch,
) {
  const roteiroEntity = base44.asServiceRole.entities.RoteiroGeracao;
  if (!cicloId || typeof roteiroEntity?.filter !== "function") return 0;

  const rows = await roteiroEntity
    .filter({ empresa_id: empresaId, ciclo_mensal_id: cicloId }, "-gerado_em", 500)
    .catch(() => []);
  const fileIds = [...new Set((Array.isArray(rows) ? rows : []).map((row: any) => {
    const clientPdfId = String(row?.drive_cliente_pdf_file_id || "").trim();
    if (clientPdfId) return clientPdfId;
    const productionPdfId = String(row?.drive_producao_pdf_file_id || "").trim();
    return productionPdfId ? "" : String(row?.drive_pdf_file_id || "").trim();
  }).filter(Boolean))];

  for (const fileId of fileIds) {
    try {
      await ensureAnyoneReader(String(fileId), accessToken, fetchImpl);
    } catch (error) {
      // Referências antigas podem apontar para PDFs já removidos do Drive.
      // Isso não deve impedir a sincronização do restante da estrutura.
      if (error instanceof SafeFunctionError && error.code === "DRIVE_FOLDER_NOT_FOUND") continue;
      throw error;
    }
  }
  return fileIds.length;
}

async function resolveTeamEmails(base44: any, empresaId: string, envGet: (name: string) => string | undefined) {
  const configured = String(envGet("GOOGLE_DRIVE_TEAM_EMAILS") || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  const accessRows = await base44.asServiceRole.entities.UsuarioAcesso
    .filter({ empresa_id: empresaId, status: "ativo" }, "nome", 500)
    .catch(() => []);
  const operational = (Array.isArray(accessRows) ? accessRows : [])
    .filter((row: any) => row?.arquivado !== true && ["admin", "producao"].includes(String(row?.papel || "")))
    .map((row: any) => String(row?.email_normalizado || "").trim().toLowerCase())
    .filter(Boolean);
  return [...new Set([...configured, ...operational])];
}

function canOperateClient(user: any, cliente: any) {
  void cliente;
  return canPerform(user?.nextos_profile, "update", "CicloMensal");
}

function clientName(cliente: any) {
  return String(cliente?.nome_fantasia || cliente?.razao_social || cliente?.nome || "").trim();
}

function folderProperties(clientId: string, role: string, cycleId?: string) {
  return {
    nextos_client_id: clientId,
    ...(cycleId ? { nextos_cycle_id: cycleId } : {}),
    nextos_folder_role: role,
    nextos_structure_version: String(STRUCTURE_VERSION),
  };
}

const RECORDING_DELIVERABLE_TYPES = new Set([
  "video_curto",
  "reels",
  "storytelling",
  "criativo_campanha",
  "video_institucional",
  "stories",
]);

function countPlannedRecordings(product: any) {
  if (!product) return 0;
  if (Array.isArray(product.entregaveis) && product.entregaveis.length > 0) {
    return product.entregaveis.reduce((total: number, item: any) => {
      if (!RECORDING_DELIVERABLE_TYPES.has(String(item?.tipo || ""))) return total;
      return total + Math.max(0, Number(item?.quantidade || 0));
    }, 0);
  }
  return Math.max(0, Number(product.qtd_videos || 0))
    + Math.max(0, Number(product.qtd_stories || 0))
    + (product.inclui_story_sazonal ? 1 : 0);
}

async function resolveCycleRecordingPlan(base44: any, ciclo: any) {
  if (!ciclo?.id) return { count: 0, pieces: [] as any[] };
  const entities = base44.asServiceRole.entities;
  const rows = await entities.PecaConteudo
    ?.filter?.({ ciclo_mensal_id: ciclo.id }, "ordem_da_peca", 500)
    .catch(() => []);
  const pieces = (Array.isArray(rows) ? rows : [])
    .filter((piece: any) => piece?.arquivado !== true && piece?.status_da_peca !== "cancelado")
    .filter((piece: any) => RECORDING_DELIVERABLE_TYPES.has(String(piece?.tipo_de_peca || "")))
    .sort((a: any, b: any) => Number(a?.ordem_da_peca || 0) - Number(b?.ordem_da_peca || 0));

  const product = ciclo.produto_id
    ? await entities.Catalogo?.get?.(ciclo.produto_id).catch(() => null)
    : null;
  return {
    count: Math.max(pieces.length, countPlannedRecordings(product)),
    pieces,
  };
}

function validMonthReference(value: unknown): value is string {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || ""));
}

function safeLog(dependencies: DriveStructureDependencies, event: Record<string, unknown>) {
  if (dependencies.log) dependencies.log(event);
  else console.error("[createClientDriveFolder]", event);
}

export async function ensureClientDriveStructure(
  request: Request,
  dependencies: DriveStructureDependencies = defaultDependencies,
): Promise<Response> {
  const base44 = dependencies.createClient(request);
  const fetchImpl = dependencies.fetch || fetch;
  const envGet = dependencies.envGet || Deno.env.get;
  const now = dependencies.now || (() => new Date());
  let clienteEntity: any;
  let cicloEntity: any;
  let projetoEntity: any;
  let clienteId = "";
  let cicloId = "";
  let projetoId = "";
  let structureStarted = false;

  try {
    const user = await base44.auth.me();
    if (!user) throw new SafeFunctionError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHORIZED");
    const body = await request.json().catch(() => ({}));
    const access = await resolveAccessProfile(user, base44.asServiceRole.entities, { allowBootstrap: true, touchLastAccess: false, empresaId: String(body?.empresaId || "") });
    user.nextos_profile = access.rawProfile;
    if (!access.allowed || !user.nextos_profile || !access.company) throw new SafeFunctionError(403, "Acesso negado.", "FORBIDDEN");
    const empresaId = String(user.nextos_profile.empresa_id || "");
    const empresa = access.company;

    clienteId = String(body?.clienteId || body?.event?.entity_id || "").trim();
    cicloId = String(body?.cicloId || "").trim();
    projetoId = String(body?.projetoId || "").trim();
    if (!clienteId) throw new SafeFunctionError(400, "clienteId é obrigatório.", "INVALID_CLIENT");
    if (cicloId && projetoId) throw new SafeFunctionError(400, "Informe cicloId ou projetoId, nunca os dois.", "INVALID_CONTEXT");

    clienteEntity = base44.asServiceRole.entities.Cliente;
    cicloEntity = base44.asServiceRole.entities.CicloMensal;
    projetoEntity = base44.asServiceRole.entities.Projeto;
    const cliente = await clienteEntity.get(clienteId).catch(() => null);
    if (!cliente || String(cliente.empresa_id || "") !== empresaId) throw new SafeFunctionError(404, "Cliente não encontrado.", "CLIENT_NOT_FOUND");
    if (!canOperateClient(user, cliente)) {
      throw new SafeFunctionError(403, "Você não tem permissão para atualizar o Drive deste cliente.", "FORBIDDEN");
    }

    const ciclo = cicloId ? await cicloEntity.get(cicloId).catch(() => null) : null;
    if (cicloId && (!ciclo || String(ciclo.empresa_id || "") !== empresaId)) throw new SafeFunctionError(404, "Ciclo mensal não encontrado.", "CYCLE_NOT_FOUND");
    if (ciclo && ciclo.cliente_id !== clienteId) {
      throw new SafeFunctionError(400, "O ciclo mensal não pertence ao cliente informado.", "INVALID_RELATIONSHIP");
    }
    const projeto = projetoId ? await projetoEntity.get(projetoId).catch(() => null) : null;
    if (projetoId && (!projeto || String(projeto.empresa_id || "") !== empresaId)) throw new SafeFunctionError(404, "Projeto não encontrado.", "PROJECT_NOT_FOUND");
    if (projeto && projeto.cliente_id !== clienteId) throw new SafeFunctionError(400, "O projeto não pertence ao cliente informado.", "INVALID_RELATIONSHIP");

    const mesReferencia = ciclo?.mes_referencia || body?.mesReferencia || "";
    if (ciclo && !mesReferencia) {
      throw new SafeFunctionError(400, "O ciclo mensal não possui mes_referencia.", "INVALID_MONTH_REFERENCE");
    }
    if (mesReferencia && !validMonthReference(mesReferencia)) {
      throw new SafeFunctionError(400, "mesReferencia deve usar o formato YYYY-MM.", "INVALID_MONTH_REFERENCE");
    }

    const nomeCliente = clientName(cliente);
    if (!nomeCliente) throw new SafeFunctionError(400, "O cliente não possui nome válido.", "INVALID_CLIENT_NAME");

    let googleAccess;
    try {
      googleAccess = await getCompanyGoogleAccess({ entities: base44.asServiceRole.entities, empresaId, envGet, fetchImpl, requireService: "drive" });
    } catch (error) {
      if (error instanceof GoogleWorkspaceError) throw new SafeFunctionError(error.status, error.message, error.code);
      throw error;
    }
    const accessToken = googleText(googleAccess.accessToken, 5000);
    const parentFolderId = googleText(googleAccess.connection?.drive_parent_folder_id, 300);
    if (!accessToken || !parentFolderId) {
      throw new SafeFunctionError(503, "Conecte o Google Workspace desta empresa e configure o Drive.", "DRIVE_PARENT_NOT_CONFIGURED");
    }
    const companyRoot = await getFolder(parentFolderId, accessToken, fetchImpl);
    if (!companyRoot) {
      throw new SafeFunctionError(409, "A pasta raiz do Next OS não está mais disponível nesta conta Google. Reconecte o Google Workspace.", "DRIVE_PARENT_NOT_FOUND");
    }
    await base44.asServiceRole.entities.Empresa.update(empresaId, {
      drive_root_folder_id: companyRoot.id,
      drive_root_folder_url: buildDriveFolderUrl(companyRoot.id),
    });

    let root = cliente.driveFolderId
      ? await getFolder(cliente.driveFolderId, accessToken, fetchImpl)
      : null;
    let rootAlreadyExisted = Boolean(root);

    if (!root) {
      const ensuredRoot = await ensureFolder({
        name: nomeCliente,
        parentId: companyRoot.id,
        appProperties: folderProperties(clienteId, "client_root"),
        accessToken,
        fetchImpl,
      });
      root = ensuredRoot.folder;
      rootAlreadyExisted = ensuredRoot.alreadyExisted;
    }

    const folderExistence = [rootAlreadyExisted];
    structureStarted = true;
    root = await renameFolder({
      folderId: root.id,
      name: nomeCliente,
      appProperties: folderProperties(clienteId, "client_root"),
      accessToken,
      fetchImpl,
    });
    const rootUrl = buildDriveFolderUrl(root.id);
    await clienteEntity.update(clienteId, {
      driveFolderId: root.id,
      driveFolderUrl: rootUrl,
      driveFolderCreatedAt: cliente.driveFolderCreatedAt || now().toISOString(),
      driveStructureStatus: "syncing",
    });

    const teamEmails = await resolveTeamEmails(base44, empresaId, envGet);
    // A equipe muda ao longo do tempo. Sincronizamos o acesso sempre, não apenas
    // quando a pasta do cliente nasce, para evitar pastas antigas invisíveis a
    // novos usuários de Produção/Admin.
    for (const email of teamEmails) {
      await ensureUserPermission(root.id, email, accessToken, fetchImpl).catch(() => undefined);
    }

    const ativos = await ensureFolder({
      name: "01_ATIVOS_FIXOS",
      parentId: root.id,
      knownFolderId: cliente.driveAtivosFixosFolderId,
      appProperties: folderProperties(clienteId, "client_assets"),
      accessToken,
      fetchImpl,
    });
    folderExistence.push(ativos.alreadyExisted);
    await clienteEntity.update(clienteId, { driveAtivosFixosFolderId: ativos.folder.id });

    let projectResult: Record<string, unknown> | undefined;
    if (projeto) {
      await projetoEntity.update(projeto.id, { driveStructureStatus: "syncing" });
      const projectFolder = await ensureFolder({
        name: `PROJETO - ${String(projeto.nome_projeto || "Projeto").trim()}`,
        parentId: root.id,
        knownFolderId: projeto.driveFolderId,
        appProperties: { ...folderProperties(clienteId, "project_root"), nextos_project_id: projeto.id },
        accessToken,
        fetchImpl,
      });
      folderExistence.push(projectFolder.alreadyExisted);
      const projectUrl = buildDriveFolderUrl(projectFolder.folder.id);
      const projectChildren = [
        { name: "01_MATERIAIS", field: "driveMateriaisFolderId", role: "project_materials" },
        { name: "02_ENTREGAVEIS", field: "driveEntregaveisFolderId", role: "project_deliverables" },
      ];
      const childIds: Record<string, string> = {};
      for (const spec of projectChildren) {
        const child = await ensureFolder({
          name: spec.name,
          parentId: projectFolder.folder.id,
          knownFolderId: projeto?.[spec.field],
          appProperties: { ...folderProperties(clienteId, spec.role), nextos_project_id: projeto.id },
          accessToken,
          fetchImpl,
        });
        folderExistence.push(child.alreadyExisted);
        childIds[spec.field] = child.folder.id;
      }
      for (const folderId of [projectFolder.folder.id, ...Object.values(childIds)]) {
        for (const email of teamEmails) await ensureUserPermission(String(folderId), email, accessToken, fetchImpl).catch(() => undefined);
      }
      await ensureAnyoneReader(childIds.driveEntregaveisFolderId, accessToken, fetchImpl);
      const projectSyncedAt = now().toISOString();
      projectResult = {
        driveFolderId: projectFolder.folder.id,
        pasta_drive: projectUrl,
        ...childIds,
        driveStructureVersion: STRUCTURE_VERSION,
        driveStructureStatus: "ready",
        driveStructureSyncedAt: projectSyncedAt,
      };
      await projetoEntity.update(projeto.id, projectResult);
    }

    let cycleResult: Record<string, unknown> | undefined;
    if (mesReferencia) {
      const year = mesReferencia.slice(0, 4);
      const yearFolder = await ensureFolder({
        name: year,
        parentId: root.id,
        knownFolderId: ciclo?.driveYearFolderId,
        appProperties: folderProperties(clienteId, `year:${year}`),
        accessToken,
        fetchImpl,
      });
      folderExistence.push(yearFolder.alreadyExisted);
      if (ciclo) await cicloEntity.update(ciclo.id, { driveYearFolderId: yearFolder.folder.id, driveStructureStatus: "syncing" });

      const monthFolder = await ensureFolder({
        name: mesReferencia,
        parentId: yearFolder.folder.id,
        knownFolderId: ciclo?.driveFolderId,
        appProperties: folderProperties(clienteId, `month:${mesReferencia}`, ciclo?.id),
        accessToken,
        fetchImpl,
      });
      folderExistence.push(monthFolder.alreadyExisted);
      const monthUrl = buildDriveFolderUrl(monthFolder.folder.id);
      if (ciclo) {
        await cicloEntity.update(ciclo.id, {
          driveFolderId: monthFolder.folder.id,
          pasta_drive: monthUrl,
          driveStructureStatus: "syncing",
        });
      }

      const childSpecs = [
        { name: "01_ROTEIROS", parentId: monthFolder.folder.id, field: "driveRoteirosFolderId", role: "cycle_scripts" },
        { name: "03_SELECIONADOS", parentId: monthFolder.folder.id, field: "driveProjetosFolderId", role: "cycle_projects" },
        { name: "04_ENTREGAVEIS", parentId: monthFolder.folder.id, field: "driveEntregaveisFolderId", role: "cycle_deliverables" },
      ];
      const childIds: Record<string, string> = {};
      for (const spec of childSpecs) {
        const child = await ensureFolder({
          name: spec.name,
          parentId: spec.parentId,
          knownFolderId: ciclo?.[spec.field],
          appProperties: folderProperties(clienteId, spec.role, ciclo?.id),
          accessToken,
          fetchImpl,
        });
        folderExistence.push(child.alreadyExisted);
        childIds[spec.field] = child.folder.id;
        if (ciclo) await cicloEntity.update(ciclo.id, { [spec.field]: child.folder.id });
      }

      const productionInternal = await ensureFolder({
        name: "02_ROTEIROS_PRODUCAO",
        parentId: monthFolder.folder.id,
        appProperties: folderProperties(clienteId, "cycle_internal_production", ciclo?.id),
        accessToken,
        fetchImpl,
      });
      folderExistence.push(productionInternal.alreadyExisted);

      if (ciclo) {
        const selectedImages = await ensureFolder({
          name: "Imagens",
          parentId: childIds.driveProjetosFolderId,
          appProperties: folderProperties(clienteId, "cycle_selection_images", ciclo.id),
          accessToken,
          fetchImpl,
        });
        folderExistence.push(selectedImages.alreadyExisted);

        const deliverableImages = await ensureFolder({
          name: "Imagens",
          parentId: childIds.driveEntregaveisFolderId,
          appProperties: folderProperties(clienteId, "cycle_deliverable_images", ciclo.id),
          accessToken,
          fetchImpl,
        });
        folderExistence.push(deliverableImages.alreadyExisted);

        const recordingPlan = await resolveCycleRecordingPlan(base44, ciclo);
        for (let index = 1; index <= recordingPlan.count; index += 1) {
          const piece = recordingPlan.pieces[index - 1];
          const recordingFolder = await ensureFolder({
            name: `Gravação ${index}`,
            parentId: childIds.driveProjetosFolderId,
            appProperties: {
              ...folderProperties(clienteId, `cycle_recording:${index}`, ciclo.id),
              nextos_recording_index: String(index),
              ...(piece?.id ? { nextos_piece_id: String(piece.id) } : {}),
            },
            accessToken,
            fetchImpl,
          });
          folderExistence.push(recordingFolder.alreadyExisted);
        }
      }

      // Estrutura v8: não existe pasta de brutos no fluxo operacional.
      // Vídeos e fotos permanecem no dispositivo de captura até a seleção; somente
      // os materiais escolhidos para edição são enviados para 03_SELECIONADOS.
      // Dentro de 03_SELECIONADOS, cada entregável gravável recebe uma pasta
      // "Gravação N" e todo ciclo recebe "Imagens". Em 04_ENTREGAVEIS, "Imagens"
      // separa capas e demais arquivos finais de imagem.
      // Campos legados de brutos permanecem no banco apenas por compatibilidade,
      // mas não são criados, atualizados nem exibidos em novos fluxos.

      // Arquivos finais ficam diretamente em 04_ENTREGAVEIS.
      // Os campos legados VIDEO/FLYER continuam apontando para a pasta raiz para
      // preservar compatibilidade sem criar novas subdivisões.
      if (ciclo) await cicloEntity.update(ciclo.id, {
        driveEntregaveisVideoFolderId: childIds.driveEntregaveisFolderId,
        driveEntregaveisFlyerFolderId: childIds.driveEntregaveisFolderId,
      });

      const operationalFolderIds = [
        yearFolder.folder.id,
        monthFolder.folder.id,
        childIds.driveRoteirosFolderId,
        childIds.driveProjetosFolderId,
        childIds.driveEntregaveisFolderId,
        productionInternal.folder.id,
      ].filter(Boolean);
      for (const folderId of operationalFolderIds) {
        for (const email of teamEmails) {
          await ensureUserPermission(folderId, email, accessToken, fetchImpl).catch(() => undefined);
        }
      }

      // A produção interna é separada antes de liberar a pasta de roteiros ao cliente.
      await removeAnyonePermission(productionInternal.folder.id, accessToken, fetchImpl);
      if (ciclo) {
        await migrateExistingProductionPdfs(
          base44,
          empresaId,
          ciclo.id,
          childIds.driveRoteirosFolderId,
          productionInternal.folder.id,
          accessToken,
          fetchImpl,
        );
      }

      // Pastas consumidas pelo Portal do Cliente ficam públicas somente como leitor.
      // Selecionados, ativos fixos, pasta mensal, ano e produção interna permanecem privados.
      await ensureAnyoneReader(childIds.driveRoteirosFolderId, accessToken, fetchImpl);
      await ensureAnyoneReader(childIds.driveEntregaveisFolderId, accessToken, fetchImpl);
      if (ciclo) {
        await ensureExistingClientPdfReaders(base44, empresaId, ciclo.id, accessToken, fetchImpl);
      }

      const syncedAt = now().toISOString();
      const fullCycleUpdate = {
        driveFolderId: monthFolder.folder.id,
        pasta_drive: monthUrl,
        driveYearFolderId: yearFolder.folder.id,
        ...childIds,
        driveEntregaveisVideoFolderId: childIds.driveEntregaveisFolderId,
        driveEntregaveisFlyerFolderId: childIds.driveEntregaveisFolderId,
        driveStructureVersion: STRUCTURE_VERSION,
        driveStructureStatus: "ready",
        driveStructureSyncedAt: syncedAt,
      };
      if (ciclo) await cicloEntity.update(ciclo.id, fullCycleUpdate);
      cycleResult = fullCycleUpdate;
    }

    const syncedAt = now().toISOString();
    await clienteEntity.update(clienteId, {
      driveStructureVersion: STRUCTURE_VERSION,
      driveStructureStatus: "ready",
      driveStructureSyncedAt: syncedAt,
    });

    const structureAlreadyExisted = folderExistence.length > 0 && folderExistence.every(Boolean);
    return Response.json({
      ok: true,
      alreadyExisted: structureAlreadyExisted,
      message: structureAlreadyExisted
        ? "A estrutura do Drive já estava criada."
        : "Estrutura do Drive criada com sucesso.",
      cliente: {
        driveFolderId: root.id,
        driveFolderUrl: rootUrl,
        driveAtivosFixosFolderId: ativos.folder.id,
        driveStructureVersion: STRUCTURE_VERSION,
        driveStructureStatus: "ready",
        driveStructureSyncedAt: syncedAt,
      },
      ...(cycleResult ? { ciclo: cycleResult } : {}),
      ...(projectResult ? { projeto: projectResult } : {}),
    });
  } catch (caught) {
    const failure = caught instanceof SafeFunctionError
      ? caught
      : new SafeFunctionError(500, "Não foi possível sincronizar a estrutura do Google Drive.", "DRIVE_STRUCTURE_FAILED");

    if (structureStarted) {
      await clienteEntity?.update(clienteId, { driveStructureStatus: "error" }).catch(() => undefined);
      if (cicloId) await cicloEntity?.update(cicloId, { driveStructureStatus: "error" }).catch(() => undefined);
      if (projetoId) await projetoEntity?.update(projetoId, { driveStructureStatus: "error" }).catch(() => undefined);
    }
    safeLog(dependencies, { function: "createClientDriveFolder", status: failure.status, code: failure.code });
    return errorResponse(failure);
  } finally {
    base44.cleanup?.();
  }
}

export async function handleRequest(
  request: Request,
  dependencies: DriveStructureDependencies = defaultDependencies,
) {
  return ensureClientDriveStructure(request, dependencies);
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
