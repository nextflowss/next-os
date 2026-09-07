import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canPerform, resolveAccessProfile } from "./lib/nextos-access.ts";
import { GoogleWorkspaceError, getCompanyGoogleAccess, googleText } from "../../shared/google-workspace.ts";

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const STRUCTURE_VERSION = 3;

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
};

async function listPermissions(folderId: string, accessToken: string, fetchImpl: typeof fetch): Promise<DrivePermission[]> {
  const params = new URLSearchParams({
    fields: "permissions(id,type,role,emailAddress)",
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
  if (existing && ["reader", "writer"].includes(String(existing.role || ""))) return;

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

function companyFolderProperties(companyId: string) {
  return {
    nextos_company_id: companyId,
    nextos_folder_role: "company_root",
    nextos_structure_version: String(STRUCTURE_VERSION),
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
  let clienteId = "";
  let cicloId = "";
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
    if (!clienteId) throw new SafeFunctionError(400, "clienteId é obrigatório.", "INVALID_CLIENT");

    clienteEntity = base44.asServiceRole.entities.Cliente;
    cicloEntity = base44.asServiceRole.entities.CicloMensal;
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
    let companyRoot = await getFolder(parentFolderId, accessToken, fetchImpl);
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
    let alreadyExisted = Boolean(root);
    let createdRoot = false;

    if (!root) {
      const ensuredRoot = await ensureFolder({
        name: nomeCliente,
        parentId: companyRoot.id,
        appProperties: folderProperties(clienteId, "client_root"),
        accessToken,
        fetchImpl,
      });
      root = ensuredRoot.folder;
      alreadyExisted = ensuredRoot.alreadyExisted;
      createdRoot = !ensuredRoot.alreadyExisted;
    }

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
    await clienteEntity.update(clienteId, { driveAtivosFixosFolderId: ativos.folder.id });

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
      if (ciclo) await cicloEntity.update(ciclo.id, { driveYearFolderId: yearFolder.folder.id, driveStructureStatus: "syncing" });

      const monthFolder = await ensureFolder({
        name: mesReferencia,
        parentId: yearFolder.folder.id,
        knownFolderId: ciclo?.driveFolderId,
        appProperties: folderProperties(clienteId, `month:${mesReferencia}`, ciclo?.id),
        accessToken,
        fetchImpl,
      });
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
        { name: "02_BRUTOS", parentId: monthFolder.folder.id, field: "driveBrutosFolderId", role: "cycle_raw" },
        { name: "03_PROJETOS", parentId: monthFolder.folder.id, field: "driveProjetosFolderId", role: "cycle_projects" },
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
        childIds[spec.field] = child.folder.id;
        if (ciclo) await cicloEntity.update(ciclo.id, { [spec.field]: child.folder.id });
      }

      const video = await ensureFolder({
        name: "VIDEO",
        parentId: childIds.driveBrutosFolderId,
        knownFolderId: ciclo?.driveVideoFolderId,
        appProperties: folderProperties(clienteId, "cycle_raw_video", ciclo?.id),
        accessToken,
        fetchImpl,
      });
      if (ciclo) await cicloEntity.update(ciclo.id, { driveVideoFolderId: video.folder.id });

      const fotos = await ensureFolder({
        name: "FOTOS",
        parentId: childIds.driveBrutosFolderId,
        knownFolderId: ciclo?.driveFotosFolderId,
        appProperties: folderProperties(clienteId, "cycle_raw_photos", ciclo?.id),
        accessToken,
        fetchImpl,
      });
      if (ciclo) await cicloEntity.update(ciclo.id, { driveFotosFolderId: fotos.folder.id });

      const entregaveisVideo = await ensureFolder({
        name: "VIDEO",
        parentId: childIds.driveEntregaveisFolderId,
        knownFolderId: ciclo?.driveEntregaveisVideoFolderId,
        appProperties: folderProperties(clienteId, "cycle_deliverables_video", ciclo?.id),
        accessToken,
        fetchImpl,
      });
      const entregaveisFlyer = await ensureFolder({
        name: "FLYER",
        parentId: childIds.driveEntregaveisFolderId,
        knownFolderId: ciclo?.driveEntregaveisFlyerFolderId,
        appProperties: folderProperties(clienteId, "cycle_deliverables_flyer", ciclo?.id),
        accessToken,
        fetchImpl,
      });
      if (ciclo) await cicloEntity.update(ciclo.id, {
        driveEntregaveisVideoFolderId: entregaveisVideo.folder.id,
        driveEntregaveisFlyerFolderId: entregaveisFlyer.folder.id,
      });

      const operationalFolderIds = [
        yearFolder.folder.id,
        monthFolder.folder.id,
        childIds.driveRoteirosFolderId,
        childIds.driveBrutosFolderId,
        childIds.driveProjetosFolderId,
        childIds.driveEntregaveisFolderId,
        entregaveisVideo.folder.id,
        entregaveisFlyer.folder.id,
        video.folder.id,
        fotos.folder.id,
      ].filter(Boolean);
      for (const folderId of operationalFolderIds) {
        for (const email of teamEmails) {
          await ensureUserPermission(folderId, email, accessToken, fetchImpl).catch(() => undefined);
        }
      }

      // Somente a pasta de entregáveis finais recebe acesso público de leitura.
      // Roteiros, brutos, projetos e ativos fixos continuam restritos à equipe.
      await ensureAnyoneReader(childIds.driveEntregaveisFolderId, accessToken, fetchImpl);

      const syncedAt = now().toISOString();
      const fullCycleUpdate = {
        driveFolderId: monthFolder.folder.id,
        pasta_drive: monthUrl,
        driveYearFolderId: yearFolder.folder.id,
        ...childIds,
        driveVideoFolderId: video.folder.id,
        driveFotosFolderId: fotos.folder.id,
        driveEntregaveisVideoFolderId: entregaveisVideo.folder.id,
        driveEntregaveisFlyerFolderId: entregaveisFlyer.folder.id,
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

    return Response.json({
      ok: true,
      alreadyExisted,
      cliente: {
        driveFolderId: root.id,
        driveFolderUrl: rootUrl,
        driveAtivosFixosFolderId: ativos.folder.id,
        driveStructureVersion: STRUCTURE_VERSION,
        driveStructureStatus: "ready",
        driveStructureSyncedAt: syncedAt,
      },
      ...(cycleResult ? { ciclo: cycleResult } : {}),
    });
  } catch (caught) {
    const failure = caught instanceof SafeFunctionError
      ? caught
      : new SafeFunctionError(500, "Não foi possível sincronizar a estrutura do Google Drive.", "DRIVE_STRUCTURE_FAILED");

    if (structureStarted) {
      await clienteEntity?.update(clienteId, { driveStructureStatus: "error" }).catch(() => undefined);
      if (cicloId) await cicloEntity?.update(cicloId, { driveStructureStatus: "error" }).catch(() => undefined);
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
