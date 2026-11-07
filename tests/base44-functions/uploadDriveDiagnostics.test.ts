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
