import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canPerform, resolveAccessProfile } from "./lib/nextos-access.ts";
import { GoogleWorkspaceError, getCompanyGoogleAccess, googleText } from "./lib/google-workspace.ts";
import { resolveProjectPortalFolders } from "./lib/project-portal-media.ts";

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const STRUCTURE_VERSION = 8;
const PROJECT_STRUCTURE_VERSION = 9;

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
  getGoogleAccess?: typeof getCompanyGoogleAccess;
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
        const metadataMatches = known.name === options.name
          && Object.entries(options.appProperties || {}).every(([field, value]) =>
            known.appProperties?.[field] === value);
        if (metadataMatches) return { folder: known, alreadyExisted: true };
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
  view?: string;
};

async function listPermissions(folderId: string, accessToken: string, fetchImpl: typeof fetch): Promise<DrivePermission[]> {
  const params = new URLSearchParams({
    fields: "nextPageToken,permissions(id,type,role,emailAddress,allowFileDiscovery,view)",
    pageSize: "100",
    supportsAllDrives: "true",
  });
  const permissions:DrivePermission[]=[];
  for (let page=0;page<30;page++){
    const data=await driveJson(`${DRIVE_API}/files/${encodeURIComponent(folderId)}/permissions?${params}`,{ method: "GET" },accessToken,fetchImpl);
    if(!Array.isArray(data?.permissions))break;
    permissions.push(...data.permissions);
    if(!data.nextPageToken)return permissions;
    params.set("pageToken",String(data.nextPageToken));
  }
  throw new SafeFunctionError(503,"Não foi possível confirmar a lista completa de permissões do Drive.","DRIVE_PERMISSION_NOT_VERIFIED");
}

function isEffectiveLinkReader(item:DrivePermission) {
  return item.type==="anyone"&&item.role==="reader"&&item.allowFileDiscovery!==true&&!item.view;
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

async function verifyAnyoneReader(folderId: string, accessToken: string, fetchImpl: typeof fetch) {
  const permissions = await listPermissions(folderId, accessToken, fetchImpl);
  if (!permissions.some(isEffectiveLinkReader)) {
    throw new SafeFunctionError(503, "O Drive não confirmou o acesso de leitura por link.", "DRIVE_PERMISSION_NOT_VERIFIED");
  }
}

async function ensureAnyoneReader(folderId: string, accessToken: string, fetchImpl: typeof fetch) {
  const permissions = await listPermissions(folderId, accessToken, fetchImpl);
  const existing = permissions.find((permission) => permission.type === "anyone");
  if (permissions.some(isEffectiveLinkReader)) return;
  if (existing?.view) throw new SafeFunctionError(409,"O Drive confirmou só uma visualização limitada; revise a pasta sem mudar suas restrições.","DRIVE_PERMISSION_LIMITED");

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
    await verifyAnyoneReader(folderId, accessToken, fetchImpl);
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
  await verifyAnyoneReader(folderId, accessToken, fetchImpl);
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

// Only a dedicated, project-owned video destination may be opened by link.
// Existing mixed folders must be reviewed instead of exposing their contents.
async function ensureProjectRawVideoReader(options: { folderId: string; materialsId: string; projectId: string; clientId: string; accessToken: string; fetchImpl: typeof fetch }) {
  const {folderId,materialsId,projectId,clientId,accessToken,fetchImpl}=options;
  const folder=await getFolder(folderId,accessToken,fetchImpl);
  if(!folder || folder.mimeType!==FOLDER_MIME || !Array.isArray(folder.parents) || folder.parents.length!==1 || folder.parents[0]!==materialsId ||
    folder.name!=="BRUTOS_VIDEOS" || folder.appProperties?.nextos_project_id!==projectId || folder.appProperties?.nextos_client_id!==clientId ||
    folder.appProperties?.nextos_folder_role!=="project_raw_videos")return false;
  const params=new URLSearchParams({q:"'"+escapeDriveQuery(folderId)+"' in parents and trashed = false",fields:"nextPageToken,incompleteSearch,files(id,mimeType,parents,trashed,appProperties)",pageSize:"100",spaces:"drive",supportsAllDrives:"true",includeItemsFromAllDrives:"true"});
  for(let page=0;page<30;page++){
    const data=await driveJson(DRIVE_API+"/files?"+params,{method:"GET"},accessToken,fetchImpl);
    if(data?.incompleteSearch===true||!Array.isArray(data?.files))return false;
    if(data.files.some((file:any)=>file?.trashed===true||!String(file?.mimeType||"").startsWith("video/")||
      !Array.isArray(file.parents)||file.parents.length!==1||file.parents[0]!==folderId||
      (file.appProperties?.nextos_client_id&&file.appProperties.nextos_client_id!==clientId)||
      (file.appProperties?.nextos_project_id&&file.appProperties.nextos_project_id!==projectId)))return false;
    if(!data.nextPageToken){await ensureAnyoneReader(folderId,accessToken,fetchImpl);return true;}
    params.set("pageToken",String(data.nextPageToken));
  }
  return false;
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


type PublicContextKind = "cycle" | "project";
type PublicSyncResult = { label: string; state: "confirmed" | "released" | "would_release" | "review" | "error"; reason?: string };
function activeDriveContext(row:any,empresaId:string,kind:PublicContextKind){
  return Boolean(row?.id && row.cliente_id && String(row.empresa_id||"")===empresaId && row.arquivado!==true && String(kind==="cycle"?row.status_do_ciclo:row.status)!=="cancelado" && row.driveFolderId);
}
async function completeScopedRows(entity:any,query:Record<string,string>){
  const rows:any[]=[]; const ids=new Set<string>();
  for(let skip=0;skip<2000;skip+=100){
    const page=await entity.filter(query,"id",100,skip);
    if(!Array.isArray(page)||page.length>100)throw new SafeFunctionError(503,"Não foi possível confirmar a lista completa.","DRIVE_SYNC_LIST_INVALID");
    for(const row of page){
      if(!row?.id||ids.has(String(row.id)))throw new SafeFunctionError(503,"A paginação não pôde ser confirmada.","DRIVE_SYNC_LIST_INVALID");
      ids.add(String(row.id));rows.push(row);
    }
    if(page.length<100)return rows;
  }
  throw new SafeFunctionError(409,"Há mais registros do que o limite de sincronização. Revise o lote.","DRIVE_SYNC_LIST_LIMIT");
}
async function listVerifiedDriveChildren(id:string,accessToken:string,fetchImpl:typeof fetch):Promise<any[]>{
    const params=new URLSearchParams({q:"'"+escapeDriveQuery(id)+"' in parents and trashed = false",fields:"nextPageToken,incompleteSearch,files(id,name,mimeType,parents,trashed,appProperties)",pageSize:"100",spaces:"drive",supportsAllDrives:"true",includeItemsFromAllDrives:"true"});
    const rows:any[]=[];
    for(let page=0;page<30;page++){
      const data=await driveJson(DRIVE_API+"/files?"+params,{method:"GET"},accessToken,fetchImpl);
      if(data?.incompleteSearch===true||!Array.isArray(data?.files))throw new SafeFunctionError(503,"Listagem incompleta.","DRIVE_SYNC_LIST_INVALID");
      if(data.files.some((f:any)=>!f?.id||f.trashed===true||!Array.isArray(f.parents)||f.parents.length!==1||f.parents[0]!==id))throw new SafeFunctionError(409,"Vínculo de arquivo não confirmado.","DRIVE_SYNC_CONTENT_MISMATCH");
      rows.push(...data.files);
      if(!data.nextPageToken)return rows;
      params.set("pageToken",String(data.nextPageToken));
    }
    throw new SafeFunctionError(409,"Listagem extensa demais.","DRIVE_SYNC_LIST_LIMIT");
}

async function syncClientScripts(options:{
  entities:any; empresaId:string; contextId:string; clientId:string; scriptsId:string;
  accessToken:string; fetchImpl:typeof fetch; release:(id:string,label:string)=>Promise<boolean>;
  review:(label:string,reason:string)=>void;
}){
  const {entities,empresaId,contextId,clientId,scriptsId,accessToken,fetchImpl,release,review}=options;
  const listChildren=(id:string)=>listVerifiedDriveChildren(id,accessToken,fetchImpl);
  const currentlyPublic=async(id:string)=>(await listPermissions(id,accessToken,fetchImpl)).some(p=>p.type==="anyone");
  const folderMatches=(f:DriveFile,parent:string,name:string,role:string)=>f.mimeType===FOLDER_MIME&&
    f.parents?.length===1&&f.parents[0]===parent&&f.name===name&&
    (!f.appProperties?.nextos_client_id||f.appProperties.nextos_client_id===clientId)&&
    (!f.appProperties?.nextos_cycle_id||f.appProperties.nextos_cycle_id===contextId)&&
    !f.appProperties?.nextos_project_id&&
    (!f.appProperties?.nextos_folder_role||f.appProperties.nextos_folder_role===role);
  // Não ampliar acesso a um PDF de produção ou um arquivo de finalidade incerta.
  const rows=contextId?await completeScopedRows(entities.RoteiroGeracao,{empresa_id:empresaId,ciclo_mensal_id:contextId}):[];
  const owned=rows.filter(r=>r.empresa_id===empresaId&&String(r.ciclo_mensal_id||"")===contextId);
  const production=new Set(owned.map(r=>String(r.drive_producao_pdf_file_id||"")).filter(Boolean));
  const approved=new Set(owned.map(r=>String(r.drive_cliente_pdf_file_id||(!r.drive_producao_pdf_file_id?r.drive_pdf_file_id:"")||"")).filter(id=>id&&!production.has(id)));
  const isCustomerPdf=(f:any)=>f.mimeType==="application/pdf"&&!production.has(String(f.id))&&!f.appProperties?.nextos_project_id&&(!f.appProperties?.nextos_client_id||f.appProperties.nextos_client_id===clientId)&&(!f.appProperties?.nextos_cycle_id||f.appProperties.nextos_cycle_id===contextId)&&(!f.appProperties?.nextos_file_role||f.appProperties.nextos_file_role==="roteiro_cliente_pdf")&&(approved.has(String(f.id))||(f.appProperties?.nextos_file_role==="roteiro_cliente_pdf"&&f.appProperties?.nextos_client_id===clientId));
  const direct=await listChildren(scriptsId);
  const customerFolders=direct.filter(f=>folderMatches(f,scriptsId,"Cliente","cycle_scripts_cliente"));
  const unknown=direct.filter(f=>!isCustomerPdf(f)&&!customerFolders.some(c=>c.id===f.id));
  let allSafe=unknown.length===0&&customerFolders.length<=1;
  for(const sub of customerFolders){
    const files=await listChildren(sub.id);
    if(files.every(isCustomerPdf)){if(customerFolders.length===1)await release(sub.id,"Roteiros / Cliente");}
    else{allSafe=false;for(const file of files.filter(isCustomerPdf))await release(file.id,"PDF Cliente");review("Roteiros / Cliente","Há arquivos de finalidade não confirmada.");}
  }
  if(allSafe)await release(scriptsId,"Roteiros cliente");
  else{
    for(const file of direct.filter(isCustomerPdf))await release(file.id,"PDF Cliente");
    const hasExistingPublic=await currentlyPublic(scriptsId)|| (await Promise.all(customerFolders.map(f=>currentlyPublic(f.id)))).some(Boolean);
    review("Roteiros cliente",hasExistingPublic
      ?"Pasta mista com acesso por link existente. Revisar acesso herdado; nada foi revogado automaticamente."
      :"Pasta contém arquivos não identificados ou internos; somente PDFs confirmados podem ser liberados.");
  }
}

async function syncPublicDrivePermissions(options:{base44:any;user:any;empresaId:string;body:any;dependencies:DriveStructureDependencies;fetchImpl:typeof fetch;envGet:(key:string)=>string|undefined;now:()=>Date}):Promise<Response>{
  const {base44,user,empresaId,body,dependencies,fetchImpl,envGet,now}=options;
  if(user.nextos_profile?.papel!=="admin" || !canPerform(user.nextos_profile,"update","CicloMensal"))throw new SafeFunctionError(403,"Somente o administrador pode sincronizar permissões em lote.","FORBIDDEN");
  const entities=base44.asServiceRole.entities;
  const phase=String(body.phase||"");
  if(phase==="list"){
    const [cycles,projects]=await Promise.all([completeScopedRows(entities.CicloMensal,{empresa_id:empresaId}),completeScopedRows(entities.Projeto,{empresa_id:empresaId})]);
    const contexts=[...cycles.filter(r=>activeDriveContext(r,empresaId,"cycle")).map(r=>({kind:"cycle",id:String(r.id),label:String(r.nome_ciclo||r.mes_referencia||"Ciclo").slice(0,180)})),...projects.filter(r=>activeDriveContext(r,empresaId,"project")).map(r=>({kind:"project",id:String(r.id),label:String(r.nome_projeto||"Projeto").slice(0,180)}))];
    return Response.json({ok:true,empresaId,contexts,withoutStructure:cycles.filter(r=>r.empresa_id===empresaId&&r.arquivado!==true&&r.status_do_ciclo!=="cancelado"&&!r.driveFolderId).length+projects.filter(r=>r.empresa_id===empresaId&&r.arquivado!==true&&r.status!=="cancelado"&&!r.driveFolderId).length});
  }
  const preview=phase==="preview";
  if((!preview&&phase!=="apply")||!["cycle","project"].includes(String(body.kind))||!body.contextId||(!preview&&body.confirmed!==true))throw new SafeFunctionError(400,"Confirme a sincronização de um contexto válido.","INVALID_DRIVE_SYNC");
  const kind=body.kind as PublicContextKind;
  const entity=kind==="cycle"?entities.CicloMensal:entities.Projeto;
  const context=await entity.get(String(body.contextId)).catch(()=>null);
  if(!activeDriveContext(context,empresaId,kind)||String(context.id)!==String(body.contextId))throw new SafeFunctionError(404,"Contexto não encontrado ou sem estrutura válida.","DRIVE_SYNC_CONTEXT_NOT_FOUND");
  const client=await entities.Cliente.get(String(context.cliente_id)).catch(()=>null);
  if(!client||String(client.id)!==String(context.cliente_id)||String(client.empresa_id||"")!==empresaId||client.arquivado===true||!client.driveFolderId)throw new SafeFunctionError(404,"Cadastro do cliente sem pasta válida.","DRIVE_SYNC_CLIENT_NOT_FOUND");
  const google=await (dependencies.getGoogleAccess||getCompanyGoogleAccess)({entities,empresaId,requireService:"drive",fetchImpl,envGet});
  const accessToken=googleText(google.accessToken,5000);
  const companyRootId=googleText(google.connection?.drive_parent_folder_id,300);
  if(!accessToken||!companyRootId)throw new SafeFunctionError(503,"Drive não configurado.","DRIVE_PARENT_NOT_CONFIGURED");
  const clientId=String(client.id),contextId=String(context.id);
  const results:PublicSyncResult[]=[];
  const norm=(v:unknown)=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
  const folderMatches=(f:DriveFile|null,parent:string,name?:string,role?:string,scoped=true)=>{
    if(!f||f.trashed||f.mimeType!==FOLDER_MIME||!Array.isArray(f.parents)||f.parents.length!==1||f.parents[0]!==parent||(name&&norm(f.name)!==norm(name)))return false;
    const p=f.appProperties||{};
    return (!p.nextos_client_id||p.nextos_client_id===clientId)&&(!role||!p.nextos_folder_role||p.nextos_folder_role===role)&&(!scoped||((!p.nextos_cycle_id||kind==="cycle"&&p.nextos_cycle_id===contextId)&&(!p.nextos_project_id||kind==="project"&&p.nextos_project_id===contextId)));
  };
  const root=await getFolder(String(client.driveFolderId),accessToken,fetchImpl);
  if(!folderMatches(root,companyRootId,undefined,"client_root",false))throw new SafeFunctionError(409,"A pasta do cliente não pertence à raiz Google configurada.","DRIVE_CLIENT_ROOT_MISMATCH");
  const listChildren=(id:string)=>listVerifiedDriveChildren(id,accessToken,fetchImpl);
  const release=async(id:string,label:string)=>{
    try{
      const before=await listPermissions(id,accessToken,fetchImpl);
      if(before.some(isEffectiveLinkReader)){results.push({label,state:"confirmed"});return true;}
      if(before.some(p=>p.type==="anyone"&&p.view)){results.push({label,state:"review",reason:"Acesso limitado: leitura dos arquivos não confirmada."});return false;}
      if(preview){results.push({label,state:"would_release"});return true;}
      await ensureAnyoneReader(id,accessToken,fetchImpl);
      results.push({label,state:"released"});return true;
    }catch{results.push({label,state:"error",reason:"O Drive não confirmou a permissão."});return false;}
  };
  const review=(label:string,reason:string)=>results.push({label,state:"review",reason});
  const verifyInternal=async(id:string,label:string)=>{
    const acl=await listPermissions(id,accessToken,fetchImpl);
    if(acl.some(p=>p.type==="anyone"))review(label,"Acesso amplo detectado. A origem pode ser herdada; nenhum acesso foi revogado.");
  };
  try {
  await verifyInternal(root!.id,"Raiz do cliente");
  if(kind==="project"){
    const projectRoot=await getFolder(String(context.driveFolderId),accessToken,fetchImpl);
    if(!folderMatches(projectRoot,root!.id,undefined,"project_root"))throw new SafeFunctionError(409,"Hierarquia do projeto não confirmada.","DRIVE_SYNC_CONTEXT_MISMATCH");
    await verifyInternal(projectRoot!.id,"Raiz do projeto");
    const materials=context.driveMateriaisFolderId?await getFolder(String(context.driveMateriaisFolderId),accessToken,fetchImpl):null;
    if(folderMatches(materials,projectRoot!.id,"01_MATERIAIS","project_materials"))await verifyInternal(materials!.id,"Materiais internos");
    const labels=new Map<string,string>();
    labels.set(String(context.driveEntregaveisFolderId||""),"Entregáveis");
    if(context.driveBrutosVideosFolderId)labels.set(String(context.driveBrutosVideosFolderId),"Takes brutos");
    const media=await resolveProjectPortalFolders({...context,portal_kind:"project",portal_project_id:contextId,clientDriveFolderId:root!.id},{
      getFolder:async id=>await getFolder(id,accessToken,fetchImpl) as any,
      listChildren:async id=>{
        const rows=await listChildren(id);
        for(const f of rows){
          if(f.mimeType!==FOLDER_MIME)continue;
          labels.set(f.id,String(f.name||"Pasta"));
          if(id===materials?.id&&folderMatches(f,id,"BRUTOS"))await verifyInternal(f.id,"Pasta-pai dos brutos");
        }
        return rows;
      },
      ensureReader:async id=>release(id,labels.get(id)||"Takes brutos")
    });
    if(!media.deliverablesId&&!results.some(r=>r.label==="Entregáveis"))review("Entregáveis","Pasta final não identificada.");
    if(!media.rawFolders.length&&!results.some(r=>r.label.startsWith("Takes")||r.label==="BRUTOS_VIDEOS"||r.label.startsWith("Videos ")))review("Takes brutos","Sem pasta dedicada de vídeos confirmada ou sem vídeos.");
  }else{
    const cycleRoot=await getFolder(String(context.driveFolderId),accessToken,fetchImpl);
    const yearId=Array.isArray(cycleRoot?.parents)&&cycleRoot!.parents!.length===1?cycleRoot!.parents![0]:"";
    const year=yearId?await getFolder(yearId,accessToken,fetchImpl):null;
    const month=String(context.mes_referencia||"");
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||!folderMatches(year,root!.id,month.slice(0,4),undefined,false)||!folderMatches(cycleRoot,yearId,month,undefined))throw new SafeFunctionError(409,"Hierarquia do ciclo não confirmada.","DRIVE_SYNC_CONTEXT_MISMATCH");
    await verifyInternal(cycleRoot!.id,"Raiz do ciclo");
    for(const spec of [{id:context.driveEntregaveisFolderId,name:"04_ENTREGAVEIS",role:"cycle_deliverables",label:"Entregáveis"},{id:context.driveProjetosFolderId,name:"03_SELECIONADOS",role:"cycle_projects",label:"Selecionados"}]){
      const folder=spec.id?await getFolder(String(spec.id),accessToken,fetchImpl):null;
      if(folderMatches(folder,cycleRoot!.id,spec.name,spec.role))await release(folder!.id,spec.label);
      else review(spec.label,"Pasta canônica não confirmada.");
    }
    const scripts=context.driveRoteirosFolderId?await getFolder(String(context.driveRoteirosFolderId),accessToken,fetchImpl):null;
    if(!folderMatches(scripts,cycleRoot!.id,"01_ROTEIROS","cycle_scripts"))review("Roteiros cliente","Pasta não confirmada.");
    else{
      await syncClientScripts({entities,empresaId,contextId,clientId,scriptsId:scripts!.id,accessToken,fetchImpl,release,review});
    }
  }
  }catch{
    results.push({label:"Sincronização do contexto",state:"error",reason:"Não foi possível concluir todas as verificações. Confira os resultados parciais e tente novamente."});
  }
  if(preview)return Response.json({ok:true,preview:true,contextId,results});
  let auditRecorded=false;
  try{
    await entities.EventoSistema.create({empresa_id:empresaId,entidade:kind==="cycle"?"CicloMensal":"Projeto",registro_id:contextId,acao:"update",dados_anteriores:"{}",dados_posteriores:JSON.stringify({drive_public_permissions:results}),usuario_id:String(user.id||""),origem:"funcao_backend",comando:"SincronizarPermissoesDrive",correlation_id:crypto.randomUUID(),status_processamento:"nao_aplicavel",processado_pelo_agente:false,data_evento:now().toISOString()});
    auditRecorded=true;
  }catch{ /* O resultado distingue acesso confirmado de falha de auditoria. */ }
  return Response.json({ok:true,contextId,results,auditRecorded});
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
    if(body.operation==="sync_public_permissions")return await syncPublicDrivePermissions({base44,user,empresaId,body,dependencies,fetchImpl,envGet,now});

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

    const projectProduct = projeto?.produto_catalogo_id
      ? await base44.asServiceRole.entities.Catalogo.get(String(projeto.produto_catalogo_id)).catch((error: any) => {
        if (Number(error?.status ?? error?.response?.status) === 404) return null;
        throw error;
      })
      : null;
    const isMediaType = (type: unknown) => String(type || "") === "foto" || RECORDING_DELIVERABLE_TYPES.has(String(type || ""));
    const projectProductMatches = projectProduct && String(projectProduct.empresa_id || "") === empresaId;
    let hasProjectMedia = Boolean(projeto && (
      projeto.driveBrutosVideosFolderId || projeto.driveBrutosImagensFolderId ||
      (projectProductMatches && (countPlannedRecordings(projectProduct) > 0 ||
        (Array.isArray(projectProduct.entregaveis) && projectProduct.entregaveis.some((item: any) => isMediaType(item?.tipo) && Number(item?.quantidade) > 0))))
    ));
    if (projeto && !hasProjectMedia) {
      const rows = await base44.asServiceRole.entities.PecaConteudo?.filter?.({ projeto_id: projeto.id, empresa_id: empresaId }, "ordem_da_peca", 500);
      hasProjectMedia = Array.isArray(rows) && rows.some((piece: any) =>
        String(piece?.empresa_id || "") === empresaId && String(piece?.projeto_id || "") === projeto.id &&
        piece?.arquivado !== true && piece?.status_da_peca !== "cancelado" && isMediaType(piece?.tipo_de_peca));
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
      const getGoogleAccess = dependencies.getGoogleAccess || getCompanyGoogleAccess;
      googleAccess = await getGoogleAccess({ entities: base44.asServiceRole.entities, empresaId, envGet, fetchImpl, requireService: "drive" });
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
    if (root && (!Array.isArray(root.parents) || !root.parents.includes(companyRoot.id) || root.mimeType !== FOLDER_MIME || (root.appProperties?.nextos_client_id && root.appProperties.nextos_client_id !== clienteId))) {
      throw new SafeFunctionError(409, "A pasta cadastrada não pertence à estrutura deste cliente. Revise o vínculo antes de sincronizar.", "DRIVE_CLIENT_ROOT_MISMATCH");
    }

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

    if (!root?.id) throw new SafeFunctionError(503, "Não foi possível validar a pasta raiz do cliente.", "DRIVE_CLIENT_ROOT_MISSING");
    const folderExistence = [rootAlreadyExisted];
    structureStarted = true;
    if (root.name !== nomeCliente || Object.entries(folderProperties(clienteId, "client_root")).some(([key, value]) => root?.appProperties?.[key] !== value)) {
      root = await renameFolder({
        folderId: root.id,
        name: nomeCliente,
        appProperties: folderProperties(clienteId, "client_root"),
        accessToken,
        fetchImpl,
      });
    }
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
    await Promise.allSettled(teamEmails.map((email) =>
      ensureUserPermission(root.id, email, accessToken, fetchImpl)));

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
    let projectRawVideoPublic = false;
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
      if (hasProjectMedia) {
        // Materiais contém apenas os destinos de captação. O álbum final
        // nasce em 02_ENTREGAVEIS quando as fotos forem enviadas em lote.
        // Não movemos nem apagamos pastas/arquivos antigos nesta sincronização.
        for (const spec of [
          { name: "BRUTOS_VIDEOS", field: "driveBrutosVideosFolderId", role: "project_raw_videos" },
          { name: "BRUTOS_IMAGENS", field: "driveBrutosImagensFolderId", role: "project_raw_images" },
        ]) {
          const child = await ensureFolder({
            name: spec.name,
            parentId: childIds.driveMateriaisFolderId,
            knownFolderId: projeto?.[spec.field],
            appProperties: { ...folderProperties(clienteId, spec.role), nextos_project_id: projeto.id },
            accessToken,
            fetchImpl,
          });
          childIds[spec.field] = child.folder.id;
          folderExistence.push(child.alreadyExisted);
        }
      }
      for (const folderId of [projectFolder.folder.id, ...Object.values(childIds)]) {
        for (const email of teamEmails) await ensureUserPermission(String(folderId), email, accessToken, fetchImpl).catch(() => undefined);
      }
      await ensureAnyoneReader(childIds.driveEntregaveisFolderId, accessToken, fetchImpl);
      const rawVideoFolderId = childIds.driveBrutosVideosFolderId;
      projectRawVideoPublic = rawVideoFolderId ? await ensureProjectRawVideoReader({folderId:rawVideoFolderId,materialsId:childIds.driveMateriaisFolderId,projectId:String(projeto.id),clientId:clienteId,accessToken,fetchImpl}) : false;
      const projectSyncedAt = now().toISOString();
      projectResult = {
        driveFolderId: projectFolder.folder.id,
        pasta_drive: projectUrl,
        ...childIds,
        driveStructureVersion: PROJECT_STRUCTURE_VERSION,
        driveStructureStatus: "ready",
        driveStructureSyncedAt: projectSyncedAt,
      };
      await projetoEntity.update(projeto.id, projectResult);
    }

    let cycleResult: Record<string, unknown> | undefined;
    const scriptSharingReviews:string[]=[];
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
      // Filhos independentes no mesmo nível podem nascer em paralelo.
      // Seus IDs continuam vinculados pelos papéis canônicos da estrutura.
      const ensuredChildren = await Promise.all(childSpecs.map((spec) => ensureFolder({
        name: spec.name,
        parentId: spec.parentId,
        knownFolderId: ciclo?.[spec.field],
        appProperties: folderProperties(clienteId, spec.role, ciclo?.id),
        accessToken,
        fetchImpl,
      })));
      ensuredChildren.forEach((child, index) => {
        folderExistence.push(child.alreadyExisted);
        childIds[childSpecs[index].field] = child.folder.id;
      });
      if (ciclo) await cicloEntity.update(ciclo.id, childIds);

      const productionInternal = await ensureFolder({
        name: "02_ROTEIROS_PRODUCAO",
        parentId: monthFolder.folder.id,
        appProperties: folderProperties(clienteId, "cycle_internal_production", ciclo?.id),
        accessToken,
        fetchImpl,
      });
      folderExistence.push(productionInternal.alreadyExisted);

      if (ciclo) {
        const [selectedImages, deliverableImages, recordingPlan] = await Promise.all([
          ensureFolder({
            name: "Imagens",
            parentId: childIds.driveProjetosFolderId,
            appProperties: folderProperties(clienteId, "cycle_selection_images", ciclo.id),
            accessToken,
            fetchImpl,
          }),
          ensureFolder({
            name: "Imagens",
            parentId: childIds.driveEntregaveisFolderId,
            appProperties: folderProperties(clienteId, "cycle_deliverable_images", ciclo.id),
            accessToken,
            fetchImpl,
          }),
          resolveCycleRecordingPlan(base44, ciclo),
        ]);
        folderExistence.push(selectedImages.alreadyExisted, deliverableImages.alreadyExisted);
        // Quatro gravações simultâneas evitam vinte chamadas em série
        // mantendo um limite conservador para a API do Google.
        for (let offset = 0; offset < recordingPlan.count; offset += 4) {
          const end = Math.min(recordingPlan.count, offset + 4);
          const results = await Promise.all(Array.from({ length: end - offset }, (_, position) => {
            const index = offset + position + 1;
            const piece = recordingPlan.pieces[index - 1];
            return ensureFolder({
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
          }));
          results.forEach((item) => folderExistence.push(item.alreadyExisted));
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
      const permissionsToCheck = operationalFolderIds.flatMap((folderId) =>
        teamEmails.map((email) => ({ folderId, email })));
      for (let offset = 0; offset < permissionsToCheck.length; offset += 4) {
        await Promise.allSettled(permissionsToCheck.slice(offset, offset + 4)
          .map(({ folderId, email }) => ensureUserPermission(folderId, email, accessToken, fetchImpl)));
      }

      // A pasta de produção fica privada. A sincronização nunca move arquivos
      // existentes entre pastas: preservamos IDs, links e a organização já usada
      // pelo Portal do Cliente. Novos PDFs de produção já nascem no destino correto.
      // A pasta interna de produção continua privada. Roteiros, selecionados
      // e entregáveis podem ser visualizados pelo cliente como leitor, sem permissão
      // para editar, mover, renomear ou excluir arquivos.
      await Promise.all([
        removeAnyonePermission(productionInternal.folder.id, accessToken, fetchImpl),

        ensureAnyoneReader(childIds.driveProjetosFolderId, accessToken, fetchImpl),
        ensureAnyoneReader(childIds.driveEntregaveisFolderId, accessToken, fetchImpl),
        syncClientScripts({
          entities:base44.asServiceRole.entities,empresaId,contextId:String(ciclo?.id||""),clientId:clienteId,
          scriptsId:childIds.driveRoteirosFolderId,accessToken,fetchImpl,
          release:async(id)=>{await ensureAnyoneReader(id,accessToken,fetchImpl);return true;},
          review:(_label,reason)=>scriptSharingReviews.push(reason),
        }),
      ]);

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
      ...(cycleResult ? { ciclo: cycleResult, roteirosAcessoRevisao: scriptSharingReviews } : {}),
      ...(projectResult ? { projeto: projectResult, compartilhamento: { entregaveis: true, takes: projectRawVideoPublic } } : {}),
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
