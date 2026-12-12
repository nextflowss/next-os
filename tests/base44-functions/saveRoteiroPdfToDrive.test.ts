import {
  handleRequest,
  type SaveRoteiroPdfDependencies,
} from "../../base44/functions/saveRoteiroPdfToDrive/handler.ts";
import { withAccessEntities } from "./access-fixtures.ts";
import { GoogleWorkspaceError } from "../../base44/shared/google-workspace.ts";

const MAX_BYTES = 20 * 1024 * 1024;

function assert(condition: unknown, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEquals(actual: unknown, expected: unknown, message?: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message || `Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
  }
}

function pdfRequest(options: {
  type?: string;
  content?: BlobPart;
  clienteId?: string;
  cicloId?: string;
  conversaId?: string;
  pecaId?: string;
  folderId?: string;
  fileRole?: "cliente" | "producao";
  replaceExisting?: boolean;
  contentHash?: string;
} = {}) {
  const form = new FormData();
  form.append("pdf", new File([
    options.content === undefined ? "%PDF-1.7\nmock" : options.content,
  ], "roteiro.pdf", { type: options.type || "application/pdf" }));
  form.append("clienteId", options.clienteId || "cliente-1");
  form.append("cicloId", options.cicloId || "ciclo-1");
  form.append("conversaId", options.conversaId || "conversa-1");
  if (options.pecaId !== "") form.append("pecaId", options.pecaId || "peca-1");
  if (options.folderId) form.append("folderId", options.folderId);
  if (options.fileRole) form.append("fileRole", options.fileRole);
  if (options.replaceExisting) {
    form.append("replaceExisting","true");
    form.append("contentHash",options.contentHash || "a".repeat(64));
  }
  return new Request("http://nextos.test/saveRoteiroPdfToDrive", { method: "POST", body: form });
}

function setup(options: {
  user?: Record<string, unknown> | null;
  cliente?: Record<string, unknown>;
  ciclo?: Record<string, unknown>;
  conversa?: Record<string, unknown>;
  peca?: Record<string, unknown>;
  generation?: Record<string, unknown>;
  connector?: "ok" | "missing";
  fetch?: typeof fetch;
} = {}) {
  const cliente: Record<string, any> = { id: "cliente-1", empresa_id: "empresa-teste", nome: "Cliente", responsavel_interno: "owner@next.test", ...(options.cliente || {}) };
  const ciclo: Record<string, any> = { id: "ciclo-1", empresa_id: "empresa-teste", cliente_id: "cliente-1", mes_referencia: "2027-03", driveFolderId: "cycle-folder", driveRoteirosFolderId: "folder-backend", ...(options.ciclo || {}) };
  const conversa: Record<string, any> = { id: "conversa-1", empresa_id: "empresa-teste", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "peca-1", created_by: "owner@next.test", titulo: "Roteiro", ...(options.conversa || {}) };
  const peca: Record<string, any> = { id: "peca-1", empresa_id: "empresa-teste", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", nome_peca: "Peça", ...(options.peca || {}) };
  const updates = { conversa: [] as Record<string, unknown>[], peca: [] as Record<string, unknown>[], generation: [] as Record<string, unknown>[], audit: [] as Record<string, unknown>[] };
  const generation: Record<string, any> = {id:"generation-1",empresa_id:"empresa-teste",conversa_id:conversa.id,cliente_id:cliente.id,ciclo_mensal_id:ciclo.id,...(options.generation || {})};
  const user = options.user === undefined ? { id: "user-1", email: "owner@next.test", role: "user" } : options.user;
  const accessRole = String(user?.role || "").toLowerCase() === "admin" ? "admin" : "producao";
  const client = {
    auth: { me: async () => user },
    asServiceRole: {
      entities: withAccessEntities({
        Cliente: { get: async (id: string) => id === cliente.id ? cliente : null },
        CicloMensal: { get: async (id: string) => id === ciclo.id ? ciclo : null },
        ConversaIA: {
          get: async (id: string) => id === conversa.id ? conversa : null,
          update: async (_id: string, patch: Record<string, unknown>) => { updates.conversa.push(patch); Object.assign(conversa, patch); },
        },
        PecaConteudo: {
          get: async (id: string) => id === peca.id ? peca : null,
          update: async (_id: string, patch: Record<string, unknown>) => { updates.peca.push(patch); Object.assign(peca, patch); },
        },
        RoteiroGeracao: {
          filter: async () => options.generation ? [generation] : [],
          update: async (_id:string,patch:Record<string, unknown>) => {updates.generation.push(patch);Object.assign(generation,patch);return generation;},
        },
        EventoSistema: { create: async (event: Record<string, unknown>) => { updates.audit.push(event); return event; } },
      }, user, accessRole),
      connectors: {
        getConnection: async () => {
          if (options.connector === "missing") throw new Error("credencial-interna");
          return { accessToken: "token-drive-mock" };
        },
      },
    },
    cleanup: () => undefined,
  };
  const calls: Array<{ url: string; method: string; body: BodyInit | null | undefined; authorization: string }> = [];
  const fetchImpl: typeof fetch = async (input, init = {}) => {
    const url = String(input);
    const method = init.method || "GET";
    calls.push({
      url,
      method,
      body: init.body,
      authorization: new Headers(init.headers).get("authorization") || "",
    });
    const driveParams = new URL(url).searchParams;
    if (method === "POST" && !url.includes("/upload/") && !url.includes("/permissions")
      && typeof init.body === "string" && JSON.parse(init.body)?.name === "Cliente") {
      return Response.json({ id: "customer-folder" });
    }
    if (method === "GET" && driveParams.get("q")?.includes("name = 'Cliente'") && !options.ciclo?.mockFolderLookup) {
      return Response.json({ files: [] });
    }
    if (options.fetch) return options.fetch(input, init);
    if (url.includes("/permissions")) {
      if (method === "GET") return Response.json({ permissions: [] });
      return Response.json({ id: "permission-anyone-reader" });
    }
    if (method === "GET") return Response.json({ files: [] });
    return Response.json({ id: conversa.drive_pdf_file_id || "drive-file-1", webViewLink: "https://drive.google.com/file/d/drive-file-1/view" });
  };
  const dependencies: SaveRoteiroPdfDependencies = {
    createClient: () => client,
    fetch: fetchImpl,
    now: () => new Date("2027-03-10T12:00:00.000Z"),
    log: () => undefined,
    getGoogleAccess: async () => {
      if (options.connector === "missing") throw new GoogleWorkspaceError(503,"O Google Drive não está conectado.","DRIVE_CONNECTOR_UNAVAILABLE");
      return { accessToken: "token-drive-mock", connection: { status: "active" } } as any;
    },
  };
  return { cliente, ciclo, conversa, peca, generation, updates, calls, dependencies };
}

async function result(response: Response) {
  return { status: response.status, body: await response.json() as Record<string, any> };
}

Deno.test("aceita somente PDF real de até 20 MB", async () => {
  const invalidMime = await result(await handleRequest(pdfRequest({ type: "text/plain" }), setup().dependencies));
  const invalidSignature = await result(await handleRequest(pdfRequest({ content: "não é pdf" }), setup().dependencies));
  const oversized = new Uint8Array(MAX_BYTES + 1);
  oversized.set(new TextEncoder().encode("%PDF-"));
  const invalidSize = await result(await handleRequest(pdfRequest({ content: oversized }), setup().dependencies));

  assertEquals(invalidMime.status, 400);
  assertEquals(invalidSignature.status, 400);
  assertEquals(invalidSize.status, 400);
  assertEquals(invalidSize.body.code, "INVALID_PDF");
});

Deno.test("bloqueia vínculo inválido antes do upload", async () => {
  const state = setup({ ciclo: { cliente_id: "outro-cliente" } });
  const response = await result(await handleRequest(pdfRequest(), state.dependencies));

  assertEquals(response.status, 400);
  assertEquals(response.body.code, "INVALID_RELATIONSHIP");
  assertEquals(state.calls.length, 0);
});

Deno.test("exige que a peça enviada seja a peça vinculada à conversa", async () => {
  const state = setup({ conversa: { peca_conteudo_id: "" } });
  const response = await result(await handleRequest(pdfRequest(), state.dependencies));

  assertEquals(response.status, 400);
  assertEquals(response.body.code, "INVALID_RELATIONSHIP");
  assertEquals(state.calls.length, 0);
});

Deno.test("upload novo usa Cliente dentro da pasta 01_ROTEIROS do backend", async () => {
  const state = setup();
  const response = await result(await handleRequest(pdfRequest({ folderId: "folder-atacante" }), state.dependencies));
  const uploadCall = state.calls.find((call) => call.method === "POST" && call.url.includes("/upload/drive/v3/files"));
  const multipartText = await (uploadCall?.body as Blob).text();
  const permissionCalls = state.calls.filter((call) => call.url.includes("/permissions"));

  assertEquals(response.status, 200);
  assertEquals(state.calls.filter((call) => call.url.includes("/upload/drive/v3/files")).map((call) => call.method), ["POST"]);
  assertEquals(permissionCalls.map((call) => call.method), ["GET", "POST"]);
  assertEquals(JSON.parse(String(permissionCalls[1]?.body || "{}")), { type: "anyone", role: "reader", allowFileDiscovery: false });
  const createdFolder = state.calls.find((call) => call.method === "POST" && typeof call.body === "string" && call.body.includes('"name":"Cliente"'));
  assertEquals(JSON.parse(String(createdFolder?.body)).parents, ["folder-backend"]);
  assert(multipartText.includes("customer-folder"));
  assert(!multipartText.includes("folder-atacante"));
  assertEquals(state.updates.conversa.length, 1);
  assertEquals(state.updates.peca.length, 1);
  assertEquals(state.updates.audit.length, 1);
  assert(!JSON.stringify(state.updates.audit).includes("%PDF-"));
  assert(!JSON.stringify(response.body).includes("token-drive-mock"));
});

Deno.test("atualiza o mesmo fileId com PATCH e não cria duplicata", async () => {
  const state = setup({
    fetch: async (input, init = {}) => {
      const url = String(input);
      const method = init.method || "GET";
      if (url.includes("/permissions")) return method === "GET" ? Response.json({ permissions: [] }) : Response.json({ id: "permission" });
      if (method === "GET") return Response.json({ files: [{ id: "drive-existing" }] });
      return Response.json({ id: "drive-existing", webViewLink: "https://drive.google.com/file/d/drive-existing/view" });
    },
  });
  const response = await result(await handleRequest(pdfRequest(), state.dependencies));
  const uploadCalls = state.calls.filter((call) => call.url.includes("/upload/drive/v3/files"));

  assertEquals(response.status, 200);
  assertEquals(response.body.updatedExisting, true);
  assertEquals(uploadCalls.map((call) => call.method), ["PATCH"]);
  assert(uploadCalls[0].url.includes("/drive-existing?"));
});

Deno.test("arquivo remoto removido é recriado uma única vez após 404", async () => {
  const state = setup({
    fetch: async (input, init = {}) => {
      const url = String(input);
      const method = init.method || "GET";
      if (url.includes("/permissions")) return method === "GET" ? Response.json({ permissions: [] }) : Response.json({ id: "permission" });
      if (method === "GET") return Response.json({ files: [{ id: "drive-removido" }] });
      if (method === "PATCH") return Response.json({ error: "not found" }, { status: 404 });
      return Response.json({ id: "drive-recriado", webViewLink: "https://drive.google.com/file/d/drive-recriado/view" });
    },
  });
  const response = await result(await handleRequest(pdfRequest(), state.dependencies));
  const uploadMethods = state.calls
    .filter((call) => call.url.includes("/upload/drive/v3/files"))
    .map((call) => call.method);

  assertEquals(response.status, 200);
  assertEquals(uploadMethods, ["PATCH", "POST"]);
  assertEquals(response.body.fileId, "drive-recriado");
  assertEquals(response.body.updatedExisting, false);
});

Deno.test("recupera por appProperties um upload persistido apenas no Drive", async () => {
  const state = setup({
    fetch: async (input, init = {}) => {
      const url = String(input);
      const method = init.method || "GET";
      if (url.includes("/permissions")) return method === "GET" ? Response.json({ permissions: [] }) : Response.json({ id: "permission" });
      if (method === "GET") return Response.json({ files: [{ id: "drive-recuperado" }] });
      return Response.json({ id: "drive-recuperado", webViewLink: "https://drive.google.com/file/d/drive-recuperado/view" });
    },
  });
  const response = await result(await handleRequest(pdfRequest(), state.dependencies));
  const uploadMethods = state.calls
    .filter((call) => call.url.includes("/upload/drive/v3/files"))
    .map((call) => call.method);

  assertEquals(response.status, 200);
  assertEquals(uploadMethods, ["PATCH"]);
  assertEquals(response.body.fileId, "drive-recuperado");
  assertEquals(response.body.updatedExisting, true);
});

Deno.test("PDF Cliente converte acesso público writer em reader sem tocar nos editores nomeados", async () => {
  const state = setup({
    fetch: async (input, init = {}) => {
      const url = String(input);
      const method = init.method || "GET";
      if (url.includes("/permissions")) {
        if (method === "GET") {
          return Response.json({ permissions: [
            { id: "editor-1", type: "user", role: "writer", emailAddress: "equipe@next.test" },
            { id: "public-1", type: "anyone", role: "writer", allowFileDiscovery: true },
          ] });
        }
        return Response.json({ id: "public-1" });
      }
      if (method === "GET") return Response.json({ files: [] });
      return Response.json({ id: "drive-client-pdf", webViewLink: "https://drive.google.com/file/d/drive-client-pdf/view" });
    },
  });

  const response = await result(await handleRequest(pdfRequest(), state.dependencies));
  const permissionPatch = state.calls.find((call) => call.method === "PATCH" && call.url.includes("/permissions/public-1"));
  const permissionDeletes = state.calls.filter((call) => call.method === "DELETE" && call.url.includes("/permissions"));

  assertEquals(response.status, 200);
  assert(permissionPatch, "Permissão pública existente deveria ser reduzida para reader");
  assertEquals(JSON.parse(String(permissionPatch?.body || "{}")), { role: "reader", allowFileDiscovery: false });
  assertEquals(permissionDeletes.length, 0);
});

Deno.test("PDF Produção vai para pasta privada separada e não cria permissão pública", async () => {
  const state = setup({generation:{drive_pdf_file_id:"existing-client-file",drive_cliente_pdf_file_id:"existing-client-file"}});
  const response = await result(await handleRequest(pdfRequest({ fileRole: "producao" }), state.dependencies));
  const folderCreate = state.calls.find((call) => call.method === "POST" && call.url.includes("/drive/v3/files?") && !call.url.includes("/upload/"));
  const folderBody = folderCreate?.body ? JSON.parse(String(folderCreate.body)) : {};
  const publicPermissionWrites = state.calls.filter((call) => (
    call.url.includes("/permissions")
    && ["POST", "PATCH"].includes(call.method)
    && String(call.body || "").includes('"type":"anyone"')
  ));

  assertEquals(response.status, 200);
  assertEquals(folderBody.name, "02_ROTEIROS_PRODUCAO");
  assertEquals(folderBody.parents, ["cycle-folder"]);
  assertEquals(publicPermissionWrites.length, 0);
  assertEquals(state.updates.conversa.length, 0);
  assertEquals(state.updates.peca.length, 0);
  assertEquals(state.generation.drive_pdf_file_id, "existing-client-file");
  assertEquals(state.generation.drive_cliente_pdf_file_id, "existing-client-file");
  assertEquals(state.generation.drive_producao_pdf_file_id, response.body.fileId);
});

Deno.test("bloqueia usuário sem permissão e conector indisponível sem vazar credenciais", async () => {
  const forbidden = setup({ user: { id: "user-2", email: "outra@next.test", role: "user" } });
  const forbiddenResponse = await result(await handleRequest(pdfRequest(), forbidden.dependencies));
  const unavailable = setup({ connector: "missing" });
  const unavailableResponse = await result(await handleRequest(pdfRequest(), unavailable.dependencies));

  assertEquals(forbiddenResponse.status, 403);
  assertEquals(unavailableResponse.status, 503);
  assertEquals(unavailableResponse.body.code, "DRIVE_CONNECTOR_UNAVAILABLE");
  assert(!JSON.stringify(unavailableResponse.body).includes("credencial-interna"));
});

Deno.test("substituição como Entregáveis: publica o novo antes de descartar o PDF antigo", async () => {
  const oldId = "pdf-original-gerenciado";
  const newId = "pdf-novo-aprovado";
  const contentHash = "a".repeat(64);
  let state: ReturnType<typeof setup>;
  let linkWasUpdatedWhenTrashed = false;
  state = setup({
    conversa: {peca_conteudo_id:""},
    generation: {drive_cliente_pdf_file_id:oldId,
      drive_cliente_pdf_url:`https://drive.google.com/file/d/${oldId}/view`,
      drive_cliente_pdf_saved_at:"2027-03-09T00:00:00.000Z"},
    fetch: async (input, init={}) => {
      const url=String(input), method=init.method || "GET";
      if(url.includes("/permissions")) return method==="GET"
        ? Response.json({permissions:[]}) : Response.json({id:"public-reader"});
      if(url.includes(`/${oldId}?`) && method==="GET") return Response.json({
        id:oldId,mimeType:"application/pdf",trashed:false,
        appProperties:{nextos_client_id:"cliente-1",nextos_conversation_id:"conversa-1",
          nextos_file_role:"roteiro_cliente_pdf"},
      });
      if(url.includes(`/${oldId}?`) && method==="PATCH") {
        linkWasUpdatedWhenTrashed=state.generation.drive_cliente_pdf_file_id===newId;
        return Response.json({id:oldId,trashed:true});
      }
      if(url.includes("/upload/drive/v3/files") && method==="POST") return Response.json({
        id:newId,webViewLink:`https://drive.google.com/file/d/${newId}/view`,
      });
      return Response.json({files:[]});
    },
  });
  const response=await result(await handleRequest(pdfRequest({
    replaceExisting:true,contentHash,pecaId:"",fileRole:"cliente",
  }),state.dependencies));
  assertEquals(response.status,200);
  assertEquals(response.body.fileId,newId);
  assertEquals(response.body.replacedPreviousFile,true);
  assertEquals(state.generation.drive_cliente_pdf_file_id,newId);
  assertEquals(state.generation.drive_cliente_pdf_content_hash,contentHash);
  assert(linkWasUpdatedWhenTrashed,"O arquivo antigo só pode ir para a lixeira após o novo vínculo");
  const upload=state.calls.filter(c=>c.url.includes("/upload/drive/v3/files"));
  assertEquals(upload.map(c=>c.method),["POST"]);
  const before=upload.length;
  const repeated=await result(await handleRequest(pdfRequest({
    replaceExisting:true,contentHash,pecaId:"",fileRole:"cliente",
  }),state.dependencies));
  assertEquals(repeated.status,200);
  assertEquals(repeated.body.reusedConfirmedVersion,true);
  assertEquals(state.calls.filter(c=>c.url.includes("/upload/drive/v3/files")).length,before);
});

Deno.test("falha ao enviar substituição mantém PDF antigo e não confirma versão nova", async () => {
  const oldId="pdf-anterior";
  const state=setup({
    conversa:{peca_conteudo_id:""},
    generation:{
      drive_cliente_pdf_file_id:oldId,
      drive_cliente_pdf_url:`https://drive.google.com/file/d/${oldId}/view`,
      drive_cliente_pdf_saved_at:"2027-03-09T00:00:00.000Z",
    },
    fetch:async(input,init={})=>{
      const url=String(input),method=init.method||"GET";
      if(url.includes("/upload/drive/v3/files") && method==="POST")
        return Response.json({error:"Drive sobrecarregado"},{status:503});
      if(url.includes("/permissions")) return Response.json({permissions:[]});
      return Response.json({files:[]});
    },
  });
  const response=await result(await handleRequest(pdfRequest({
    pecaId:"",fileRole:"cliente",replaceExisting:true,
  }),state.dependencies));
  assertEquals(response.status,503);
  assertEquals(state.generation.drive_cliente_pdf_file_id,oldId);
  assertEquals(state.updates.generation.length,0);
  assertEquals(state.calls.filter(c=>c.method==="PATCH").length,0);
});



Deno.test("não salva em subpasta Cliente sem vínculo comprovado", async () => {
  const state = setup({
    ciclo: { mockFolderLookup: true },
    fetch: async (input) => {
      const query = new URL(String(input)).searchParams.get("q") || "";
      if (query.includes("name = 'Cliente'")) return Response.json({ files: [{ id: "unverified", parents: ["folder-backend"] }] });
      return Response.json({ files: [] });
    },
  });
  const response = await result(await handleRequest(pdfRequest(), state.dependencies));
  assertEquals(response.status, 409);
  assertEquals(response.body.code, "DRIVE_FOLDER_AMBIGUOUS");
  assertEquals(state.calls.filter((call) => call.url.includes("/upload/")).length, 0);
  assertEquals(state.updates.generation.length, 0);
});

Deno.test("PDF Produção sem geração não pode sobrescrever o vínculo de Cliente", async () => {
  const state = setup();
  const response = await result(await handleRequest(pdfRequest({fileRole:"producao"}), state.dependencies));
  assertEquals(response.status,409);
  assertEquals(response.body.code,"PRODUCTION_GENERATION_REQUIRED");
  assertEquals(state.calls.length,0);
});
