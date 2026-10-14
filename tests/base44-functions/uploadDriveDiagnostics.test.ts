import { handleRequest } from "../../base44/functions/uploadDriveFile/handler.ts";
import { ROLE_MAX_MODULES } from "../../base44/shared/nextos-access.ts";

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
