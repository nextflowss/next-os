import {
  handleRequest,
  type DriveStructureDependencies,
} from "../../base44/functions/createClientDriveFolder/handler.ts";
import {
  routeRequest,
  type CompatibilityRouteHandlers,
} from "../../base44/functions/createClientDriveFolder/router.ts";
import { withAccessEntities } from "./access-fixtures.ts";
import { GoogleWorkspaceError } from "../../base44/functions/createClientDriveFolder/lib/google-workspace.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEquals(actual: unknown, expected: unknown, message?: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message || `Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
  }
}

type Folder = { id: string; name: string; parentId: string; appProperties: Record<string, string>; trashed?: boolean; mimeType?: string };
type MockPermission = { id: string; type: string; role: string; emailAddress?: string; allowFileDiscovery?: boolean };

function driveMock(seed: Folder[] = [], failOnceForName = "") {
  const folders = new Map(seed.map((folder) => [folder.id, { ...folder }]));
  const permissionsByFile = new Map<string, MockPermission[]>();
  const permissionCalls: Array<{ fileId: string; permissionId: string; method: string; body: any }> = [];
  const creates: string[] = [];
  const patches: string[] = [];
  let nextId = seed.length + 1;
  let pendingFailure = failOnceForName;

  const fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method || "GET";
    const fileMatch = url.pathname.match(/\/drive\/v3\/files\/([^/]+)$/);
    const permissionMatch = url.pathname.match(/\/drive\/v3\/files\/([^/]+)\/permissions(?:\/([^/]+))?$/);
    if (permissionMatch) {
      const fileId = decodeURIComponent(permissionMatch[1]);
      const permissionId = permissionMatch[2] ? decodeURIComponent(permissionMatch[2]) : "";
      const body = init.body ? JSON.parse(String(init.body)) : null;
      permissionCalls.push({ fileId, permissionId, method, body });
      const current = permissionsByFile.get(fileId) || [];
      if (method === "GET") return Response.json({ permissions: current });
      if (method === "PATCH" && permissionId) {
        const updated = current.map((permission) => permission.id === permissionId ? { ...permission, ...(body || {}) } : permission);
        permissionsByFile.set(fileId, updated);
        return Response.json(updated.find((permission) => permission.id === permissionId) || { id: permissionId, ...(body || {}) });
      }
      if (method === "POST") {
        const permission = { id: `permission-${fileId}-${current.length + 1}`, ...(body || {}) } as MockPermission;
        permissionsByFile.set(fileId, [...current, permission]);
        return Response.json(permission);
      }
      return Response.json({ id: permissionId || "permission" });
    }

    if (fileMatch && method === "GET") {
      const folder = folders.get(decodeURIComponent(fileMatch[1]));
      return folder
        ? Response.json({ ...folder, mimeType: folder.mimeType || "application/vnd.google-apps.folder", parents: [folder.parentId] })
        : Response.json({ error: "not found" }, { status: 404 });
    }
    if (fileMatch && method === "PATCH") {
      const id = decodeURIComponent(fileMatch[1]);
      const folder = folders.get(id);
      if (!folder) return Response.json({ error: "not found" }, { status: 404 });
      const payload = JSON.parse(String(init.body || "{}"));
      Object.assign(folder, payload);
      patches.push(id);
      return Response.json(folder);
    }
    if (url.pathname.endsWith("/drive/v3/files") && method === "GET") {
      const query = url.searchParams.get("q") || "";
      const parent = query.match(/'([^']+)' in parents/)?.[1]?.replace(/\\'/g, "'");
      const name = query.match(/name = '([^']+)'/)?.[1]?.replace(/\\'/g, "'");
      const properties = [...query.matchAll(/appProperties has \{ key='([^']+)' and value='([^']+)' \}/g)];
      const found = [...folders.values()].find((folder) => (
        !folder.trashed
        && folder.parentId === parent
        && (!name || folder.name === name)
        && properties.every((match) => folder.appProperties?.[match[1]] === match[2])
      ));
      if(!query.includes("mimeType =")&&!name&&!properties.length)return Response.json({files:[...folders.values()].filter(f=>!f.trashed&&f.parentId===parent).map(f=>({...f,mimeType:f.mimeType||"application/vnd.google-apps.folder",parents:[f.parentId]}))});
      return Response.json({ files: found ? [found] : [] });
    }
    if (url.pathname.endsWith("/drive/v3/files") && method === "POST") {
      const payload = JSON.parse(String(init.body || "{}"));
      if (pendingFailure && payload.name === pendingFailure) {
        pendingFailure = "";
        return Response.json({ error: "mock failure" }, { status: 500 });
      }
      const folder = {
        id: `folder-${nextId++}`,
        name: payload.name,
        parentId: payload.parents[0],
        appProperties: payload.appProperties || {},
      };
      folders.set(folder.id, folder);
      creates.push(folder.name);
      return Response.json(folder);
    }
    throw new Error(`Unexpected Drive request: ${method} ${url}`);
  };

  return { folders, permissionsByFile, permissionCalls, creates, patches, fetch };
}

function setup(options: {
  cliente?: Record<string, unknown>;
  ciclo?: Record<string, unknown>;
  projeto?: Record<string, unknown>;
  product?: Record<string, unknown>;
  pieces?: Record<string, unknown>[];
  roteiros?: Record<string, unknown>[];
  user?: Record<string, unknown> | null;
  connector?: "ok" | "missing";
  parentId?: string;
  drive?: ReturnType<typeof driveMock>;
  accessRole?: "admin" | "producao" | "comercial" | "financeiro";
} = {}) {
  const cliente: Record<string, any> = {
    id: "cliente-1",
    empresa_id: "empresa-teste",
    nome: "Cliente Exato",
    responsavel_interno: "responsavel@next.test",
    ...(options.cliente || {}),
  };
  const ciclo: Record<string, any> = {
    id: "ciclo-1",
    empresa_id: "empresa-teste",
    cliente_id: "cliente-1",
    mes_referencia: "2027-03",
    ...(options.ciclo || {}),
  };
  const projeto = { id: "projeto-1", empresa_id: "empresa-teste", cliente_id: cliente.id, nome_projeto: "Captação", ...options.projeto };
  const drive = options.drive || driveMock();
  const configuredParentId = options.parentId === undefined ? "parent-root" : options.parentId;
  if (configuredParentId && !drive.folders.has(configuredParentId)) {
    drive.folders.set(configuredParentId, {
      id: configuredParentId,
      name: "NEXT_OS",
      parentId: "drive-root",
      appProperties: {},
    });
  }
  const user = options.user === undefined ? { id: "admin-1", email: "admin@next.test", role: "admin" } : options.user;
  const accessRole = options.accessRole || (String(user?.role || "").toLowerCase() === "admin" ? "admin" : "producao");
  const client = {
    auth: { me: async () => user },
    asServiceRole: {
      entities: withAccessEntities({
        Cliente: {
          get: async (id: string) => id === cliente.id ? cliente : null,
          update: async (_id: string, patch: Record<string, unknown>) => Object.assign(cliente, patch),
        },
        CicloMensal: {
          filter: async (_query: any, _sort: any, _limit: any, skip=0) => skip ? [] : [ciclo],
          get: async (id: string) => id === ciclo.id ? ciclo : null,
          update: async (_id: string, patch: Record<string, unknown>) => Object.assign(ciclo, patch),
        },
        Projeto: {
          filter: async (_query: any, _sort: any, _limit: any, skip=0) => skip ? [] : [projeto],
          get: async (id: string) => id === projeto.id ? projeto : null,
          update: async (_id: string, patch: Record<string, unknown>) => Object.assign(projeto, patch),
        },
        Catalogo: {
          get: async (id: string) => id === String(options.product?.id || "") ? options.product : null,
        },
        PecaConteudo: {
          filter: async (query: Record<string, unknown>) => (options.pieces || []).filter((piece) => (
            !query.ciclo_mensal_id || String(piece.ciclo_mensal_id || "") === String(query.ciclo_mensal_id)
          )),
        },
        EventoSistema: { create: async (row:any) => ({...row,id:"audit"}) },
        RoteiroGeracao: {
          filter: async (query: Record<string, unknown>) => (options.roteiros || []).filter((row) => (
            (!query.empresa_id || String(row.empresa_id || "") === String(query.empresa_id))
            && (!query.ciclo_mensal_id || String(row.ciclo_mensal_id || "") === String(query.ciclo_mensal_id))
          )),
        },
      }, user, accessRole),
      connectors: {
        getConnection: async () => {
          if (options.connector === "missing") throw new Error("token-interno");
          return { accessToken: "token-drive-mock" };
        },
      },
    },
    cleanup: () => undefined,
  };
  const dependencies: DriveStructureDependencies = {
    createClient: () => client,
    fetch: drive.fetch as typeof fetch,
    envGet: () => undefined,
    getGoogleAccess: async () => {
      if (options.connector === "missing") {
        throw new GoogleWorkspaceError(409, "Conecte o Google Workspace desta empresa.", "GOOGLE_NOT_CONNECTED");
      }
      return {
        accessToken: "token-drive-mock",
        connection: { id: "google-1", drive_parent_folder_id: configuredParentId, drive_enabled: true, status: "active" },
      };
    },
    now: () => new Date("2027-03-10T12:00:00.000Z"),
    log: () => undefined,
  };
  return { cliente, ciclo, projeto, drive, dependencies };
}

function request(body: Record<string, unknown> = { clienteId: "cliente-1", cicloId: "ciclo-1" }) {
  return new Request("http://nextos.test/createClientDriveFolder", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function result(response: Response) {
  return { status: response.status, body: await response.json() as Record<string, any> };
}

function routeHandlers(calls: string[]): CompatibilityRouteHandlers {
  const response = (name: string) => async () => {
    calls.push(name);
    return Response.json({ routedTo: name });
  };
  return {
    createClientDriveFolder: response("createClientDriveFolder"),
    manageContractDocument: response("manageContractDocument"),
    manageNextOSAccess: response("manageNextOSAccess"),
    nextosAuthorizedData: response("nextosAuthorizedData"),
    nextosAI: response("nextosAI"),
    syncInstagramPortfolio: response("syncInstagramPortfolio"),
  };
}

Deno.test("entry preserva o handler original de Drive sem rota de compatibilidade", async () => {
  const calls: string[] = [];
  const response = await result(await routeRequest(request(), routeHandlers(calls)));

  assertEquals(response.status, 200);
  assertEquals(response.body.routedTo, "createClientDriveFolder");
  assertEquals(calls, ["createClientDriveFolder"]);
});

Deno.test("entry encaminha as rotas lógicas de compatibilidade permitidas", async () => {
  for (const name of ["manageNextOSAccess", "nextosAuthorizedData", "manageContractDocument", "nextosAI", "syncInstagramPortfolio"] as const) {
    const calls: string[] = [];
    const routedRequest = new Request(`http://nextos.test/createClientDriveFolder?__nextos_function=${name}`, {
      method: "POST",
      body: "{}",
    });
    const response = await result(await routeRequest(routedRequest, routeHandlers(calls)));

    assertEquals(response.status, 200);
    assertEquals(response.body.routedTo, name);
    assertEquals(calls, [name]);
  }
});

Deno.test("entry aceita a rota lógica no body quando o runtime remove a query", async () => {
  const calls: Array<{ name: string; body: Record<string, unknown> }> = [];
  const responseFor = (name: string) => async (routedRequest: Request) => {
    calls.push({ name, body: await routedRequest.json() });
    return Response.json({ routedTo: name });
  };
  const handlers: CompatibilityRouteHandlers = {
    createClientDriveFolder: responseFor("createClientDriveFolder"),
    manageContractDocument: responseFor("manageContractDocument"),
    manageNextOSAccess: responseFor("manageNextOSAccess"),
    nextosAuthorizedData: responseFor("nextosAuthorizedData"),
    nextosAI: responseFor("nextosAI"),
    syncInstagramPortfolio: responseFor("syncInstagramPortfolio"),
  };
  const routedRequest = request({
    __nextos_function: "manageNextOSAccess",
    operation: "resolve_current_access",
  });

  const response = await result(await routeRequest(routedRequest, handlers));

  assertEquals(response.status, 200);
  assertEquals(response.body.routedTo, "manageNextOSAccess");
  assertEquals(calls, [{
    name: "manageNextOSAccess",
    body: {
      __nextos_function: "manageNextOSAccess",
      operation: "resolve_current_access",
    },
  }]);
});

Deno.test("entry rejeita seletores divergentes entre URL e body", async () => {
  const calls: string[] = [];
  const routedRequest = new Request(
    "http://nextos.test/createClientDriveFolder?__nextos_function=manageNextOSAccess",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ __nextos_function: "nextosAuthorizedData" }),
    },
  );

  const response = await result(await routeRequest(routedRequest, routeHandlers(calls)));

  assertEquals(response.status, 400);
  assertEquals(response.body.code, "INVALID_COMPATIBILITY_ROUTE");
  assertEquals(calls, []);
});

Deno.test("entry rejeita rota de compatibilidade desconhecida sem chamar handlers", async () => {
  const calls: string[] = [];
  const routedRequest = new Request("http://nextos.test/createClientDriveFolder?__nextos_function=unknownFunction", {
    method: "POST",
    body: "{}",
  });
  const response = await result(await routeRequest(routedRequest, routeHandlers(calls)));

  assertEquals(response.status, 400);
  assertEquals(response.body.code, "INVALID_COMPATIBILITY_ROUTE");
  assertEquals(calls, []);
});

Deno.test("cria a estrutura v8 com roteiros, selecionados e entregáveis como leitura pública e produção privada", async () => {
  const state = setup();
  const response = await result(await handleRequest(request(), state.dependencies));

  assertEquals(response.status, 200);
  assertEquals(response.body.alreadyExisted, false);
  assertEquals(response.body.message, "Estrutura do Drive criada com sucesso.");
  assertEquals(state.drive.creates, [
    "Cliente Exato", "01_ATIVOS_FIXOS", "2027", "2027-03", "01_ROTEIROS",
    "03_SELECIONADOS", "04_ENTREGAVEIS", "02_ROTEIROS_PRODUCAO", "Imagens", "Imagens",
  ]);
  assertEquals(state.cliente.driveStructureVersion, 8);
  assertEquals(state.ciclo.driveStructureVersion, 8);
  assertEquals(state.ciclo.driveEntregaveisVideoFolderId, state.ciclo.driveEntregaveisFolderId);
  assertEquals(state.ciclo.driveEntregaveisFlyerFolderId, state.ciclo.driveEntregaveisFolderId);
  assertEquals(state.ciclo.pasta_drive, `https://drive.google.com/drive/folders/${state.ciclo.driveFolderId}`);
  const scriptsPermissions = state.drive.permissionCalls.filter((call) => call.fileId === state.ciclo.driveRoteirosFolderId);
  const selectedPermissions = state.drive.permissionCalls.filter((call) => call.fileId === state.ciclo.driveProjetosFolderId);
  const deliverablePermissions = state.drive.permissionCalls.filter((call) => call.fileId === state.ciclo.driveEntregaveisFolderId);
  const productionFolder = [...state.drive.folders.values()].find((folder) => folder.name === "02_ROTEIROS_PRODUCAO");
  const productionPermissions = state.drive.permissionCalls.filter((call) => call.fileId === productionFolder?.id);
  assertEquals(scriptsPermissions.map((call) => call.method), ["GET", "POST", "GET"]);
  assertEquals(selectedPermissions.map((call) => call.method), ["GET", "POST", "GET"]);
  assertEquals(deliverablePermissions.map((call) => call.method), ["GET", "POST", "GET"]);
  assertEquals(scriptsPermissions[1]?.body, { type: "anyone", role: "reader", allowFileDiscovery: false });
  assertEquals(selectedPermissions[1]?.body, { type: "anyone", role: "reader", allowFileDiscovery: false });
  assertEquals(deliverablePermissions[1]?.body, { type: "anyone", role: "reader", allowFileDiscovery: false });
  assertEquals(productionPermissions.map((call) => call.method), ["GET"]);
  assert(!state.drive.creates.some((name) => ["Propostas", "Briefing", "Contrato", "Financeiro"].includes(name)));
});

Deno.test("sincronização libera PDFs Cliente existentes como reader sem abrir PDF Produção", async () => {
  const state = setup({
    roteiros: [
      {
        id: "roteiro-1",
        empresa_id: "empresa-teste",
        ciclo_mensal_id: "ciclo-1",
        drive_cliente_pdf_file_id: "pdf-cliente-1",
        drive_producao_pdf_file_id: "pdf-producao-1",
      },
      {
        id: "roteiro-2",
        empresa_id: "empresa-teste",
        ciclo_mensal_id: "ciclo-1",
        drive_pdf_file_id: "pdf-cliente-legado",
        drive_producao_pdf_file_id: "",
      },
    ],
  });

  await handleRequest(request(), state.dependencies);
  const scriptsId = String(state.ciclo.driveRoteirosFolderId);
  state.drive.permissionsByFile.set(scriptsId, []);
  for (const id of ["pdf-cliente-1", "pdf-cliente-legado", "pdf-producao-1"]) {
    state.drive.folders.set(id, {id,name:id+".pdf",parentId:scriptsId,mimeType:"application/pdf",appProperties:{}});
  }
  const response = await result(await handleRequest(request(), state.dependencies));
  assertEquals((state.drive.permissionsByFile.get(scriptsId)||[]).some(p=>p.type==="anyone"),false);
  assertEquals(response.body.roteirosAcessoRevisao.length,1);
  const clientOne = state.drive.permissionCalls.filter((call) => call.fileId === "pdf-cliente-1");
  const clientLegacy = state.drive.permissionCalls.filter((call) => call.fileId === "pdf-cliente-legado");
  const production = state.drive.permissionCalls.filter((call) => call.fileId === "pdf-producao-1");

  assertEquals(response.status, 200);
  assertEquals(clientOne.map((call) => call.method), ["GET", "POST", "GET"]);
  assertEquals(clientLegacy.map((call) => call.method), ["GET", "POST", "GET"]);
  assertEquals(clientOne[1]?.body, { type: "anyone", role: "reader", allowFileDiscovery: false });
  assertEquals(clientLegacy[1]?.body, { type: "anyone", role: "reader", allowFileDiscovery: false });
  assertEquals(production.length, 0);
});

Deno.test("cria Gravação N conforme entregáveis graváveis do produto do ciclo", async () => {
  const state = setup({
    ciclo: { produto_id: "produto-1" },
    product: {
      id: "produto-1",
      entregaveis: [
        { tipo: "reels", nome: "Reel", quantidade: 2 },
        { tipo: "stories", nome: "Story", quantidade: 2 },
        { tipo: "carrossel", nome: "Carrossel", quantidade: 1 },
      ],
    },
  });

  const response = await result(await handleRequest(request(), state.dependencies));

  assertEquals(response.status, 200);
  for (const name of ["Gravação 1", "Gravação 2", "Gravação 3", "Gravação 4"]) {
    assert(state.drive.creates.includes(name), `Pasta ${name} não foi criada`);
  }
  assert(!state.drive.creates.includes("Gravação 5"));

  const selectedFolderId = String(state.ciclo.driveProjetosFolderId || "");
  const deliverablesFolderId = String(state.ciclo.driveEntregaveisFolderId || "");
  const folders = [...state.drive.folders.values()];
  const selectedImages = folders.find((folder) => folder.parentId === selectedFolderId && folder.name === "Imagens");
  const deliverableImages = folders.find((folder) => folder.parentId === deliverablesFolderId && folder.name === "Imagens");
  assert(selectedImages, "Pasta Imagens de selecionados não foi criada");
  assert(deliverableImages, "Pasta Imagens de entregáveis não foi criada");

  const recordings = folders
    .filter((folder) => folder.parentId === selectedFolderId && folder.name.startsWith("Gravação "))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  assertEquals(recordings.map((folder) => folder.name), ["Gravação 1", "Gravação 2", "Gravação 3", "Gravação 4"]);
  assertEquals(recordings.map((folder) => folder.appProperties.nextos_recording_index), ["1", "2", "3", "4"]);
});

Deno.test("é idempotente e a repetição não cria pastas duplicadas", async () => {
  const state = setup();
  await handleRequest(request(), state.dependencies);
  const createCount = state.drive.creates.length;
  const second = await result(await handleRequest(request(), state.dependencies));

  assertEquals(second.status, 200);
  assertEquals(second.body.alreadyExisted, true);
  assertEquals(second.body.message, "A estrutura do Drive já estava criada.");
  assertEquals(state.drive.creates.length, createCount);
});

Deno.test("corrige referências duplicadas de papéis diferentes sem colapsar pastas", async () => {
  const props = (role: string, cycleId = "") => ({
    nextos_client_id: "cliente-1",
    ...(cycleId ? { nextos_cycle_id: cycleId } : {}),
    nextos_folder_role: role,
    nextos_structure_version: "8",
  });
  const drive = driveMock([
    { id: "client-root", name: "Cliente Exato", parentId: "parent-root", appProperties: props("client_root") },
    { id: "assets", name: "01_ATIVOS_FIXOS", parentId: "client-root", appProperties: props("client_assets") },
    { id: "year", name: "2027", parentId: "client-root", appProperties: props("year:2027") },
    { id: "month", name: "2027-03", parentId: "year", appProperties: props("month:2027-03", "ciclo-1") },
    { id: "projects", name: "02_SELECIONADOS", parentId: "month", appProperties: props("cycle_projects", "ciclo-1") },
  ]);
  const state = setup({
    drive,
    cliente: { driveFolderId: "client-root", driveAtivosFixosFolderId: "assets" },
    ciclo: {
      driveYearFolderId: "year",
      driveFolderId: "month",
      driveProjetosFolderId: "projects",
      driveEntregaveisFolderId: "projects",
    },
  });

  const response = await result(await handleRequest(request(), state.dependencies));

  assertEquals(response.status, 200);
  assertEquals(state.ciclo.driveProjetosFolderId, "projects");
  assert(state.ciclo.driveEntregaveisFolderId !== "projects");
  assertEquals(drive.folders.get("projects")?.name, "03_SELECIONADOS");
  assert(drive.creates.includes("04_ENTREGAVEIS"));
});

Deno.test("reutiliza e renomeia somente a raiz legada, preservando filhos legados", async () => {
  const drive = driveMock([
    { id: "legacy-root", name: "Nome Antigo", parentId: "parent-root", appProperties: {} },
    { id: "legacy-files", name: "Financeiro legado", parentId: "legacy-root", appProperties: {} },
  ]);
  const state = setup({ drive, cliente: { driveFolderId: "legacy-root" } });
  const response = await result(await handleRequest(request(), state.dependencies));

  assertEquals(response.status, 200);
  assertEquals(response.body.alreadyExisted, false);
  assertEquals(drive.folders.get("legacy-root")?.name, "Cliente Exato");
  assertEquals(drive.folders.get("legacy-files")?.name, "Financeiro legado");
  assertEquals(drive.folders.get("legacy-files")?.parentId, "legacy-root");
});

Deno.test("mes_referencia do ciclo prevalece sobre payload e data atual", async () => {
  const state = setup();
  await handleRequest(request({ clienteId: "cliente-1", cicloId: "ciclo-1", mesReferencia: "2035-12" }), state.dependencies);

  assert(state.drive.creates.includes("2027"));
  assert(state.drive.creates.includes("2027-03"));
  assert(!state.drive.creates.includes("2035-12"));
});

Deno.test("falha intermediária é recuperável sem recriar a parte já persistida", async () => {
  const drive = driveMock([], "03_SELECIONADOS");
  const state = setup({ drive });
  const first = await result(await handleRequest(request(), state.dependencies));
  const countAfterFailure = drive.creates.length;
  const second = await result(await handleRequest(request(), state.dependencies));

  assertEquals(first.status, 503);
  assertEquals(first.body.code, "DRIVE_UNAVAILABLE");
  assertEquals(second.status, 200);
  assertEquals(drive.creates.filter((name) => name === "01_ROTEIROS").length, 1);
  assertEquals(drive.creates.filter((name) => name === "03_SELECIONADOS").length, 1);
  assert(drive.creates.length > countAfterFailure);
});

Deno.test("bloqueia usuário sem permissão antes de acessar o Drive", async () => {
  const state = setup({ user: { id: "user-2", email: "outra@next.test", role: "user" }, accessRole: "financeiro" });
  const response = await result(await handleRequest(request(), state.dependencies));

  assertEquals(response.status, 403);
  assertEquals(response.body.code, "FORBIDDEN");
  assertEquals(state.drive.creates.length, 0);
});

Deno.test("informa pasta raiz Google ausente sem expor detalhes", async () => {
  const state = setup({ parentId: "" });
  const response = await result(await handleRequest(request(), state.dependencies));

  assertEquals(response.status, 503);
  assertEquals(response.body.code, "DRIVE_PARENT_NOT_CONFIGURED");
  assert(!JSON.stringify(response.body).includes("token-drive-mock"));
});

Deno.test("informa Google Workspace desconectado com erro sanitizado", async () => {
  const state = setup({ connector: "missing" });
  const response = await result(await handleRequest(request(), state.dependencies));

  assertEquals(response.status, 409);
  assertEquals(response.body.code, "GOOGLE_NOT_CONNECTED");
  assert(!JSON.stringify(response.body).includes("token-interno"));
});

Deno.test("ciclo sem mes_referencia falha antes de acessar o Drive", async () => {
  const state = setup({ ciclo: { mes_referencia: "" } });
  const response = await result(await handleRequest(request(), state.dependencies));

  assertEquals(response.status, 400);
  assertEquals(response.body.code, "INVALID_MONTH_REFERENCE");
  assertEquals(state.drive.creates.length, 0);
});

Deno.test("projeto com 15 fotos usa somente dois destinos de brutos e preserva a pasta final, inclusive ao sincronizar de novo", async () => {
  const state = setup({
    projeto: { produto_catalogo_id: "produto-1" },
    product: { id: "produto-1", empresa_id: "empresa-teste", entregaveis: [
      { tipo: "video_institucional", quantidade: 1 },
      { tipo: "foto", quantidade: 15 },
    ] },
  });
  const body = { clienteId: "cliente-1", projetoId: "projeto-1" };
  assertEquals((await result(await handleRequest(request(body), state.dependencies))).status, 200);
  const folders = [...state.drive.folders.values()];
  const materials = folders.find((item) => item.name === "01_MATERIAIS");
  const deliverables = folders.find((item) => item.name === "02_ENTREGAVEIS");
  assert(materials && deliverables);
  const stages = folders.filter((item) => item.parentId === materials.id);
  assertEquals(stages.map((item) => item.name).sort(), ["BRUTOS_IMAGENS", "BRUTOS_VIDEOS"]);
  assertEquals(state.projeto.driveStructureVersion, 9);
  assertEquals(state.projeto.driveBrutosVideosFolderId, stages.find((item) => item.name === "BRUTOS_VIDEOS")?.id);
  assertEquals(state.projeto.driveBrutosImagensFolderId, stages.find((item) => item.name === "BRUTOS_IMAGENS")?.id);
  for (const stage of stages) {
    assertEquals(folders.filter((item) => item.parentId === stage.id).length, 0);
    const publicReader=state.drive.permissionsByFile.get(stage.id)?.some((item)=>item.type==="anyone"&&item.role==="reader"&&item.allowFileDiscovery===false)||false;
    assertEquals(publicReader,stage.name==="BRUTOS_VIDEOS");
  }
  assertEquals(folders.filter((item) => item.parentId === deliverables.id).length, 0);
  const created = state.drive.creates.length;
  assertEquals((await result(await handleRequest(request(body), state.dependencies))).status, 200);
  assertEquals(state.drive.creates.length, created);
  const privateFolders=folders.filter(f=>["Cliente Exato","01_ATIVOS_FIXOS","01_MATERIAIS","BRUTOS_IMAGENS","PROJETO - Captação"].includes(f.name));
  assert(privateFolders.every(f=>!(state.drive.permissionsByFile.get(f.id)||[]).some(p=>p.type==="anyone")));
  assertEquals(state.drive.permissionCalls.filter(c=>c.fileId===state.projeto.driveBrutosVideosFolderId&&c.method==="POST"&&c.body?.type==="anyone").length,1);
});

Deno.test("projeto de vídeo também recebe os dois destinos de brutos", async () => {
  const state = setup({
    projeto: { produto_catalogo_id: "produto-1" },
    product: { id: "produto-1", empresa_id: "empresa-teste", entregaveis: [{ tipo: "video_institucional", quantidade: 1 }] },
  });
  const body = { clienteId: "cliente-1", projetoId: "projeto-1" };
  assertEquals((await result(await handleRequest(request(body), state.dependencies))).status, 200);
  assert(state.drive.creates.includes("01_MATERIAIS") && state.drive.creates.includes("02_ENTREGAVEIS"));
  assert(state.drive.creates.includes("BRUTOS_VIDEOS") && state.drive.creates.includes("BRUTOS_IMAGENS"));
  assert(!state.drive.creates.some((name) => ["BRUTOS", "SELECIONADOS", "Imagens"].includes(name)));
});

Deno.test("sincronização de projeto não publica uma pasta de takes existente com material interno", async()=>{
  const state=setup({projeto:{produto_catalogo_id:"produto-1"},product:{id:"produto-1",empresa_id:"empresa-teste",entregaveis:[{tipo:"video_institucional",quantidade:1}]}});
  const body={clienteId:"cliente-1",projetoId:"projeto-1"};
  const initial=await result(await handleRequest(request(body),state.dependencies));
  assertEquals(initial.status,200);
  const rawId=String(state.projeto.driveBrutosVideosFolderId);
  state.drive.permissionsByFile.set(rawId,[]);
  state.drive.folders.set("internal",{id:"internal",name:"Material interno",parentId:rawId,appProperties:{}});
  const second=await result(await handleRequest(request(body),state.dependencies));
  assertEquals(second.status,200);
  assertEquals((state.drive.permissionsByFile.get(rawId)||[]).some(p=>p.type==="anyone"),false);
});
Deno.test("não altera pasta cadastrada que pertence a outro cliente",async()=>{
  const drive=driveMock([{id:"wrong",name:"Outro cliente",parentId:"other-root",appProperties:{nextos_client_id:"other-client"}}]);
  const state=setup({drive,cliente:{driveFolderId:"wrong"}});
  const response=await result(await handleRequest(request(),state.dependencies));
  assertEquals(response.status,409);
  assertEquals(drive.permissionCalls.length,0);
  assertEquals(drive.patches.length,0);
});

Deno.test("lote administrativo regulariza apenas destinos canônicos sem recriar estrutura",async()=>{
  const state=setup();
  await handleRequest(request(),state.dependencies);
  const final=String(state.ciclo.driveEntregaveisFolderId);
  const selected=String(state.ciclo.driveProjetosFolderId);
  const scripts=String(state.ciclo.driveRoteirosFolderId);
  state.drive.permissionsByFile.set(final,[]);
  state.drive.permissionsByFile.set(selected,[]);
  state.drive.permissionsByFile.set(scripts,[]);
  const initialCreates=state.drive.creates.length;
  const list=await result(await handleRequest(request({operation:"sync_public_permissions",phase:"list"}),state.dependencies));
  assertEquals(list.status,200);
  assertEquals(list.body.contexts.map((r:any)=>r.id),["ciclo-1"]);
  const body={operation:"sync_public_permissions",phase:"apply",kind:"cycle",contextId:"ciclo-1",confirmed:true};
  const synced=await result(await handleRequest(request(body),state.dependencies));
  assertEquals(synced.status,200);
  assertEquals(synced.body.results.map((r:any)=>r.state),["released","released","released"]);
  assertEquals(synced.body.auditRecorded,true);
  assertEquals(state.drive.creates.length,initialCreates);
  assertEquals((await result(await handleRequest(request(body),state.dependencies))).body.results.map((r:any)=>r.state),["confirmed","confirmed","confirmed"]);
  assert(!(state.drive.permissionsByFile.get(String(state.cliente.driveFolderId))||[]).some(p=>p.type==="anyone"));
});
Deno.test("lote não libera PDF interno ou ambíguo em roteiros privados",async()=>{
  const state=setup({roteiros:[{id:"g",empresa_id:"empresa-teste",ciclo_mensal_id:"ciclo-1",drive_cliente_pdf_file_id:"customer",drive_producao_pdf_file_id:"internal"}]});
  await handleRequest(request(),state.dependencies);
  const scripts=String(state.ciclo.driveRoteirosFolderId);
  state.drive.permissionsByFile.set(scripts,[]);
  state.drive.permissionsByFile.set("customer",[]);
  state.drive.folders.set("customer",{id:"customer",name:"Cliente.pdf",parentId:scripts,mimeType:"application/pdf",appProperties:{}});
  state.drive.folders.set("internal",{id:"internal",name:"Produção.pdf",parentId:scripts,mimeType:"application/pdf",appProperties:{nextos_file_role:"roteiro_producao_pdf"}});
  const response=await result(await handleRequest(request({operation:"sync_public_permissions",phase:"apply",kind:"cycle",contextId:"ciclo-1",confirmed:true}),state.dependencies));
  assertEquals(response.status,200);
  assert(response.body.results.some((r:any)=>r.label==="Roteiros cliente"&&r.state==="review"));
  assert((state.drive.permissionsByFile.get("customer")||[]).some(p=>p.type==="anyone"&&p.role==="reader"));
  assert(!(state.drive.permissionsByFile.get(scripts)||[]).some(p=>p.type==="anyone"));
  assert(!(state.drive.permissionsByFile.get("internal")||[]).some(p=>p.type==="anyone"));
});
Deno.test("lote destaca pasta mista com compartilhamento existente sem revogar ACL",async()=>{
  const state=setup();
  await handleRequest(request(),state.dependencies);
  const scripts=String(state.ciclo.driveRoteirosFolderId);
  state.drive.folders.set("internal",{id:"internal",name:"Produção.pdf",parentId:scripts,mimeType:"application/pdf",appProperties:{nextos_file_role:"roteiro_producao_pdf"}});
  const start=state.drive.permissionCalls.length;
  const r=await result(await handleRequest(request({operation:"sync_public_permissions",phase:"apply",kind:"cycle",contextId:"ciclo-1",confirmed:true}),state.dependencies));
  assertEquals(r.status,200);
  assert(r.body.results.some((x:any)=>x.label==="Roteiros cliente"&&x.state==="review"&&x.reason.includes("acesso por link existente")));
  assert(state.drive.permissionCalls.slice(start).every(x=>x.method!=="DELETE"&&!(x.method==="POST"&&[scripts,"internal"].includes(x.fileId))));
});
Deno.test("lote nega usuário de produção e contexto de outro tenant",async()=>{
  const body={operation:"sync_public_permissions",phase:"apply",kind:"cycle",contextId:"ciclo-1",confirmed:true};
  const worker=setup({accessRole:"producao",user:{id:"prod",email:"prod@next.test",role:"user"}});
  assertEquals((await result(await handleRequest(request(body),worker.dependencies))).status,403);
  assertEquals(worker.drive.permissionCalls.length,0);
  const admin=setup({ciclo:{empresa_id:"empresa-outra",driveFolderId:"other"}});
  assertEquals((await result(await handleRequest(request(body),admin.dependencies))).status,404);
  assertEquals(admin.drive.permissionCalls.length,0);
});

Deno.test("lote de projeto legado libera os dois diretórios de vídeo, mas não a pasta de materiais",async()=>{
  const state=setup({projeto:{produto_catalogo_id:"produto-1"},product:{id:"produto-1",empresa_id:"empresa-teste",entregaveis:[{tipo:"video_institucional",quantidade:1}]}});
  const body={clienteId:"cliente-1",projetoId:"projeto-1"};
  await handleRequest(request(body),state.dependencies);
  const material=String(state.projeto.driveMateriaisFolderId),final=String(state.projeto.driveEntregaveisFolderId),modern=String(state.projeto.driveBrutosVideosFolderId);
  state.drive.folders.delete(modern);
  state.drive.permissionsByFile.delete(modern);
  state.drive.permissionsByFile.set(final,[]);
  state.drive.folders.set("legacy-raw",{id:"legacy-raw",name:"BRUTOS",parentId:material,appProperties:{}});
  state.drive.folders.set("horizontal",{id:"horizontal",name:"Videos 16x9",parentId:"legacy-raw",appProperties:{}});
  state.drive.folders.set("vertical",{id:"vertical",name:"Videos 9x16",parentId:"legacy-raw",appProperties:{}});
  state.drive.folders.set("take-h",{id:"take-h",name:"clip.mp4",parentId:"horizontal",mimeType:"video/mp4",appProperties:{}});
  state.drive.folders.set("take-v",{id:"take-v",name:"clip.mov",parentId:"vertical",mimeType:"video/quicktime",appProperties:{}});
  const response=await result(await handleRequest(request({operation:"sync_public_permissions",phase:"apply",kind:"project",contextId:"projeto-1",confirmed:true}),state.dependencies));
  assertEquals(response.status,200);
  assertEquals(response.body.results.map((r:any)=>r.state),["released","released","released"]);
  for(const id of [final,"horizontal","vertical"])assert((state.drive.permissionsByFile.get(id)||[]).some(p=>p.type==="anyone"&&p.role==="reader"));
  for(const id of [material,"legacy-raw",String(state.projeto.driveFolderId)])assert(!(state.drive.permissionsByFile.get(id)||[]).some(p=>p.type==="anyone"));
});

Deno.test("prévia do ciclo separa acesso atual, mudança prevista e acesso apenas a metadados",async()=>{
  const state=setup();
  await handleRequest(request(),state.dependencies);
  const final=String(state.ciclo.driveEntregaveisFolderId), selected=String(state.ciclo.driveProjetosFolderId);
  const scripts=String(state.ciclo.driveRoteirosFolderId);
  state.drive.permissionsByFile.set(final,[{id:"limited",type:"anyone",role:"reader",allowFileDiscovery:false,view:"metadata"} as MockPermission]);
  state.drive.permissionsByFile.set(selected,[]);
  const start=state.drive.permissionCalls.length;
  const response=await result(await handleRequest(request({operation:"sync_public_permissions",phase:"preview",kind:"cycle",contextId:"ciclo-1"}),state.dependencies));
  assertEquals(response.status,200);
  assertEquals(response.body.preview,true);
  assertEquals(response.body.auditRecorded,undefined);
  assert(response.body.results.some((r:any)=>r.label==="Entregáveis"&&r.state==="review"));
  assert(response.body.results.some((r:any)=>r.label==="Selecionados"&&r.state==="would_release"));
  assert(response.body.results.some((r:any)=>r.label==="Roteiros cliente"&&r.state==="confirmed"));
  assert(state.drive.permissionCalls.slice(start).every(x=>x.method==="GET"));
  assert((state.drive.permissionsByFile.get(scripts)||[]).some(p=>p.type==="anyone"));
});
Deno.test("prévia denuncia acesso amplo em materiais internos sem alterar os links válidos",async()=>{
  const state=setup({projeto:{produto_catalogo_id:"produto-1"},product:{id:"produto-1",empresa_id:"empresa-teste",entregaveis:[{tipo:"video_institucional",quantidade:1}]}});
  await handleRequest(request({clienteId:"cliente-1",projetoId:"projeto-1"}),state.dependencies);
  const folder=String(state.projeto.driveMateriaisFolderId);
  state.drive.permissionsByFile.set(folder,[{id:"existing",type:"anyone",role:"reader",allowFileDiscovery:false}]);
  const start=state.drive.permissionCalls.length;
  const response=await result(await handleRequest(request({operation:"sync_public_permissions",phase:"preview",kind:"project",contextId:"projeto-1"}),state.dependencies));
  assertEquals(response.status,200);
  assert(response.body.results.some((r:any)=>r.label==="Materiais internos"&&r.state==="review"));
  assert(response.body.results.some((r:any)=>r.label==="Entregáveis"&&r.state==="confirmed"));
  assert(state.drive.permissionCalls.slice(start).every(x=>x.method==="GET"));
});
