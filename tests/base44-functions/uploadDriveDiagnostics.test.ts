import { handleRequest } from "../../base44/functions/uploadDriveFile/handler.ts";
import { ROLE_MAX_MODULES } from "../../base44/shared/nextos-access.ts";
import { encryptGoogleSecret } from "../../base44/shared/google-workspace.ts";

function assert(value: unknown, message = "Assertion failed"): asserts value { if (!value) throw new Error(message); }
function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
}
function setup() {
  const user = { id: "user-1", email: "admin@next.test", role: "user" };
  const profile = {
    id: "access-1", empresa_id: "empresa-a", user_id: user.id, email_normalizado: user.email,
    status: "ativo", papel: "admin", modulos_habilitados: [...ROLE_MAX_MODULES.admin],
    categorias_responsabilidade: [], arquivado: false,
  };
  const created: any[] = [];
  const entities: Record<string, any> = {
    Empresa: {
      get: async (id: string) => id === "empresa-a"
        ? { id, nome: "Empresa A", status: "ativa", plano: "business", arquivado: false }
        : null,
      filter: async () => [{ id: "empresa-a", nome: "Empresa", status: "ativa", plano: "business" }],
    },
    UsuarioAcesso: {
      get: async (id: string) => id === "access-1" ? profile : null,
      filter: async () => [profile],
    },
    EventoDiagnostico: {
      filter: async () => [],
      create: async (data: any) => {
        created.push(data);
        return { id: "event-1", ...data };
      },
    },
  };
  return {
    created,
    entities,
    deps: {
      createClient: () => ({ auth: { me: async () => user }, asServiceRole: { entities }, cleanup: () => {} }),
      now: () => new Date("2026-10-14T15:00:00Z"),
    },
  };
}

Deno.test("upload com contexto invalido registra codigo, fase e rastreamento no backend", async () => {
  const s = setup();
  const req = new Request("https://nextos.test/uploadDriveFile", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      action: "init_resumable", uploadId: "upload-abc", fileName: "segredo-do-cliente.mp4",
      target: "deliverables_video", pecaId: "piece-1", fileSize: 100,
    }),
  });
  const response = await handleRequest(req, s.deps);
  const data = await response.json();
  equal(response.status, 400);
  equal(data.code, "INVALID_CONTEXT");
  equal(data.etapa, "init_resumable");
  equal(data.correlation_id, "upload-abc");
  equal(s.created.length, 1);
  equal(s.created[0].codigo, "INVALID_CONTEXT");
  equal(s.created[0].referencia_id, "piece-1");
  equal(s.created[0].empresa_id, "empresa-a");
  assert(!JSON.stringify(s.created).includes("segredo-do-cliente.mp4"));
});

Deno.test("init resumable autenticado chega ao Google e cria a sessao de upload", async () => {
  const s = setup();
  const secret = "test-upload-drive-secret";
  const encryptedAccess = await encryptGoogleSecret("access-token-ok", secret);
  const encryptedRefresh = await encryptGoogleSecret("refresh-token-ok", secret);

  Deno.env.set("NEXTOS_GOOGLE_TOKEN_KEY", secret);
  Deno.env.set("NEXT_GOOGLE_CLIENT_ID", "client-id");
  Deno.env.set("NEXT_GOOGLE_CLIENT_SECRET", "client-secret");

  Object.assign(s.entities, {
    Cliente: {
      get: async (id: string) => id === "cliente-1"
        ? { id, empresa_id: "empresa-a", nome: "Cliente" }
        : null,
    },
    CicloMensal: {
      get: async (id: string) => id === "ciclo-1"
        ? { id, empresa_id: "empresa-a", cliente_id: "cliente-1", driveEntregaveisFolderId: "folder-entregaveis" }
        : null,
    },
    Projeto: { get: async () => null },
    PecaConteudo: {
      get: async (id: string) => id === "peca-1"
        ? { id, empresa_id: "empresa-a", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", projeto_id: "", nome_peca: "Reel 06", tipo_de_peca: "reels" }
        : null,
    },
    Tarefa: { get: async () => null },
    GoogleConnection: {
      filter: async () => [{
        id: "google-1",
        empresa_id: "empresa-a",
        status: "active",
        arquivado: false,
        drive_enabled: true,
        access_token_ciphertext: encryptedAccess.ciphertext,
        access_token_iv: encryptedAccess.iv,
        refresh_token_ciphertext: encryptedRefresh.ciphertext,
        refresh_token_iv: encryptedRefresh.iv,
        token_expires_at: "2099-01-01T00:00:00.000Z",
      }],
      update: async () => null,
    },
  });

  let googleCalled = false;
  (s.deps as any).fetch = async (url: string | URL | Request, init?: RequestInit) => {
    googleCalled = true;
    assert(String(url).startsWith("https://www.googleapis.com/upload/drive/v3/files?"));
    const headers = new Headers(init?.headers);
    equal(headers.get("authorization"), "Bearer access-token-ok");
    return new Response("", {
      status: 200,
      headers: { location: "https://www.googleapis.com/upload/drive/v3/files?upload_id=session-1" },
    });
  };

  const req = new Request("https://nextos.test/uploadDriveFile", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      action: "init_resumable",
      uploadId: "upload-success",
      clienteId: "cliente-1",
      cicloId: "ciclo-1",
      projetoId: "",
      pecaId: "peca-1",
      tarefaId: "",
      target: "deliverables_video",
      fileName: "IMG_7865.mp4",
      mimeType: "video/mp4",
      fileSize: 144538997,
    }),
  });

  const response = await handleRequest(req, s.deps);
  equal(response.status, 200);
  const data = await response.json();
  assert(googleCalled, "Google deveria ter sido chamado");
  equal(data.ok, true);
  equal(data.uploadId, "upload-success");
  equal(data.folderId, "folder-entregaveis");
  assert(String(data.sessionUrl || "").includes("upload_id=session-1"));
});

Deno.test("init resumable repete uma vez quando o Google responde erro transitório", async () => {
  const s = setup();
  const secret = "test-upload-drive-retry-secret";
  const encryptedAccess = await encryptGoogleSecret("access-token-ok", secret);
  const encryptedRefresh = await encryptGoogleSecret("refresh-token-ok", secret);

  Deno.env.set("NEXTOS_GOOGLE_TOKEN_KEY", secret);
  Deno.env.set("NEXT_GOOGLE_CLIENT_ID", "client-id");
  Deno.env.set("NEXT_GOOGLE_CLIENT_SECRET", "client-secret");

  Object.assign(s.entities, {
    Cliente: { get: async () => ({ id: "cliente-1", empresa_id: "empresa-a", nome: "Cliente" }) },
    CicloMensal: { get: async () => ({ id: "ciclo-1", empresa_id: "empresa-a", cliente_id: "cliente-1", driveEntregaveisFolderId: "folder-entregaveis" }) },
    Projeto: { get: async () => null },
    PecaConteudo: { get: async () => ({ id: "peca-1", empresa_id: "empresa-a", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", projeto_id: "", nome_peca: "Reel retry", tipo_de_peca: "reels" }) },
    Tarefa: { get: async () => null },
    GoogleConnection: {
      filter: async () => [{
        id: "google-1", empresa_id: "empresa-a", status: "active", arquivado: false, drive_enabled: true,
        access_token_ciphertext: encryptedAccess.ciphertext, access_token_iv: encryptedAccess.iv,
        refresh_token_ciphertext: encryptedRefresh.ciphertext, refresh_token_iv: encryptedRefresh.iv,
        token_expires_at: "2099-01-01T00:00:00.000Z",
      }],
      update: async () => null,
    },
  });

  let calls = 0;
  (s.deps as any).fetch = async () => {
    calls += 1;
    if (calls === 1) return new Response(JSON.stringify({ error: { message: "temporary" } }), { status: 503 });
    return new Response("", {
      status: 200,
      headers: { location: "https://www.googleapis.com/upload/drive/v3/files?upload_id=session-retry" },
    });
  };

  const response = await handleRequest(new Request("https://nextos.test/uploadDriveFile", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      action: "init_resumable", uploadId: "upload-retry", clienteId: "cliente-1", cicloId: "ciclo-1",
      projetoId: "", pecaId: "peca-1", tarefaId: "", target: "deliverables_video",
      fileName: "retry.mp4", mimeType: "video/mp4", fileSize: 144538997,
    }),
  }), s.deps);

  equal(response.status, 200);
  equal(calls, 2);
  const data = await response.json();
  assert(String(data.sessionUrl || "").includes("session-retry"));
});

Deno.test("registro indisponivel nao altera o status de erro retornado ao usuario", async () => {
  const s = setup();
  s.deps.createClient().asServiceRole.entities.EventoDiagnostico.create = async () => {
    throw new Error("diagnostic-service-failed-private");
  };
  const req = new Request("https://nextos.test/uploadDriveFile", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "init_resumable", uploadId: "upload-xyz", target: "deliverables_video", fileSize: 100 }),
  });
  const response = await handleRequest(req, s.deps);
  equal(response.status, 400);
  const data = await response.json();
  equal(data.code, "INVALID_CONTEXT");
  assert(!JSON.stringify(data).includes("diagnostic-service-failed-private"));
});

async function photoFixture({ foreignFolder = false, legacyLink = "", cancel = false } = {}) {
  const s = setup();
  const secret = "test-upload-drive-secret";
  const encryptedAccess = await encryptGoogleSecret("access-token-ok", secret);
  const encryptedRefresh = await encryptGoogleSecret("refresh-token-ok", secret);
  Deno.env.set("NEXTOS_GOOGLE_TOKEN_KEY", secret);
  Deno.env.set("NEXT_GOOGLE_CLIENT_ID", "client-id");
  Deno.env.set("NEXT_GOOGLE_CLIENT_SECRET", "client-secret");
  const piece = { id: "photo-piece", empresa_id: "empresa-a", cliente_id: "cliente-1", ciclo_mensal_id: "", projeto_id: "projeto-1",
    nome_peca: "Fotos", tipo_de_peca: "foto", controle_entregavel: "lote", quantidade_total: 15, quantidade_concluida: 0,
    status_da_peca: cancel ? "cancelado" : "producao", link_do_arquivo: legacyLink };
  Object.assign(s.entities, {
    Cliente: { get: async () => ({ id: "cliente-1", empresa_id: "empresa-a" }) },
    Projeto: { get: async () => ({ id: "projeto-1", empresa_id: "empresa-a", cliente_id: "cliente-1", driveEntregaveisFolderId: "final-root" }) },
    PecaConteudo: { get: async () => ({ ...piece }), update: async (_id: string, fields: any) => Object.assign(piece, fields) },
    GoogleConnection: { filter: async () => [{
      id: "google-1", empresa_id: "empresa-a", status: "active", arquivado: false, drive_enabled: true,
      access_token_ciphertext: encryptedAccess.ciphertext, access_token_iv: encryptedAccess.iv,
      refresh_token_ciphertext: encryptedRefresh.ciphertext, refresh_token_iv: encryptedRefresh.iv,
      token_expires_at: "2099-01-01T00:00:00.000Z",
    }] },
  });
  const root = "https://www.googleapis.com";
  const folderMime = "application/vnd.google-apps.folder";
  const files = new Map<string, any>();
  const mutations: any[] = [];
  let failUploadNumber = 0;
  let writeCount = 0;
  let albumAdditions = 0;
  if (foreignFolder) files.set("album", { id: "album", mimeType: folderMime, parents: ["different-root"], name: "Imagens" });
  const deps = { ...s.deps, fetch: async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    equal(url.origin, root);
    const method = init?.method || "GET";
    if (method === "GET" && url.pathname === "/drive/v3/files") {
      const q = url.searchParams.get("q") || "";
      const parent = q.match(/^'([^']+)' in parents/)?.[1];
      const list = [...files.values()].filter(file => file.parents.includes(parent)
        && (q.includes(folderMime) ? file.mimeType === folderMime : file.mimeType.startsWith("image/")));
      // Artificial pagination tests counting all direct confirmed files.
      const offset = Number(url.searchParams.get("pageToken") || "0");
      return Response.json({ files: list.slice(offset, offset + 5), ...(list.length > offset + 5 ? { nextPageToken: String(offset + 5) } : {}) });
    }
    if (method === "GET") {
      const got = files.get(url.pathname.split("/").at(-1) || "");
      return got ? Response.json(got) : Response.json({}, { status: 404 });
    }
    if (method === "POST" && url.pathname === "/drive/v3/files") {
      const created = { ...JSON.parse(String(init?.body)), id: "album-" + (++albumAdditions) };
      files.set(created.id, created);
      mutations.push(created);
      return Response.json(created);
    }
    if (method === "POST" && url.pathname === "/upload/drive/v3/files") {
      if (++writeCount === failUploadNumber) return Response.json({ error: { message: "Falha simulada" } }, { status: 503 });
      const body = await (init?.body as Blob).text();
      const metadata = JSON.parse(body.split("\r\n")[3]);
      const file = { ...metadata, id: "photo-" + writeCount };
      files.set(file.id, file);
      mutations.push(file);
      return Response.json(file);
    }
    if (method === "PATCH") {
      const change = JSON.parse(String(init?.body));
      assert(!change.trashed, "Fluxo incremental jamais envia arquivos para a lixeira");
      const file = files.get(url.pathname.split("/").at(-1) || "");
      Object.assign(file, change);
      mutations.push(change);
      return Response.json(file);
    }
    throw new Error("Unexpected Drive request");
  }};
  return { piece, files, mutations, failOnWrite: (position: number) => { failUploadNumber = position; },
    run: async (numbers: number[], token = "send-1", mime = "image/jpeg") => {
      const form = new FormData();
      for (const n of numbers) form.append("file", new File(["photo " + n], n + ".jpg", { type: mime }));
      for (const [key, value] of Object.entries({ clienteId: "cliente-1", projetoId: "projeto-1",
        pecaId: "photo-piece", target: "project_deliverables", uploadId: token, bundle: "true" })) form.append(key, value);
      const response = await handleRequest(new Request("https://nextos.test/uploadDriveFile", { method: "POST", body: form }), deps);
      return { status: response.status, data: await response.json() };
    } };
}

Deno.test("fotos: salta de 7/15 para 15/15 no mesmo álbum, preserva anteriores e não duplica reenvio", async () => {
  const s = await photoFixture();
  const first = await s.run([1, 2, 3, 4, 5, 6, 7]);
  equal(first.status, 200);
  equal(first.data.completedCount, 7);
  equal(first.data.plannedCount, 15);
  equal(s.piece.status_da_peca, "producao");
  const second = await s.run([7, 8, 9, 10, 11, 12, 13, 14, 15], "send-2");
  equal(second.status, 200);
  equal(second.data.fileId, first.data.fileId);
  equal(second.data.completedCount, 15);
  equal(second.data.albumImageCount, 15);
  equal(second.data.fileCount, 8);
  equal(s.piece.status_da_peca, "aguardando_aprovacao");
  equal(s.piece.quantidade_total, 15);
  const repeat = await s.run([1, 2, 15], "send-3");
  equal(repeat.status, 200);
  equal(repeat.data.fileCount, 0);
  equal(repeat.data.completedCount, 15);
  equal(s.files.size, 16);
});

Deno.test("fotos: falha na transferência preserva partes já recebidas e reenvio recupera sem duplicar pasta", async () => {
  const s = await photoFixture();
  s.failOnWrite(2);
  equal((await s.run([1, 2, 3], "failed")).status, 503);
  equal(s.files.size, 2);
  equal(s.piece.status_da_peca, "producao");
  const recovered = await s.run([1, 2, 3], "retry");
  equal(recovered.status, 200);
  equal(recovered.data.completedCount, 3);
  equal(s.files.size, 4);
  equal(s.piece.link_do_arquivo, recovered.data.webViewLink);
});

Deno.test("fotos: bloqueia pasta fora do projeto, arquivo legado e entrada não fotográfica sem mudança no Drive", async () => {
  const outside = await photoFixture({ foreignFolder: true, legacyLink: "https://drive.google.com/drive/folders/album" });
  equal((await outside.run([1])).status, 409);
  equal(outside.mutations.length, 0);
  const legacy = await photoFixture({ legacyLink: "https://drive.google.com/file/d/legacy/view" });
  equal((await legacy.run([1])).status, 409);
  equal(legacy.mutations.length, 0);
  const png = await photoFixture();
  equal((await png.run([1], "invalid", "application/pdf")).status, 400);
  equal(png.mutations.length, 0);
  const archived = await photoFixture({ cancel: true });
  equal((await archived.run([1])).status, 409);
  equal(archived.mutations.length, 0);
});
