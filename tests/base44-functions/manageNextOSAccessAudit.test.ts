import { handleRequest } from "../../base44/functions/manageNextOSAccess/handler.ts";
import { ROLE_MAX_MODULES } from "../../base44/shared/nextos-access.ts";

function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
}
async function json(response: Response) { return { status: response.status, body: await response.json() as any }; }
function request(operation: string, payload: Record<string, unknown> = {}) {
  return new Request("http://next.test/manageNextOSAccess", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation, empresaId: "empresa-1", ...payload }),
  });
}
function setup() {
  const profile: any = {
    id: "access-1", empresa_id: "empresa-1", user_id: "user-1", email_normalizado: "pessoa@cliente.test",
    nome: "Pessoa Cliente", status: "ativo", papel: "admin", modulos_habilitados: [...ROLE_MAX_MODULES.admin],
    categorias_responsabilidade: [], arquivado: false,
  };
  const company = { id: "empresa-1", nome: "Agência Cliente", status: "ativa", plano: "business", arquivado: false };
  const events: any[] = [];
  const aiHistory: any[] = [];
  const entities: any = {
    UsuarioAcesso: {
      filter: async (query: any) => (query.user_id === "user-1" || query.email_normalizado === "pessoa@cliente.test") ? [profile] : [],
      update: async (_id: string, patch: any) => Object.assign(profile, patch),
    },
    Empresa: { get: async (id: string) => id === "empresa-1" ? company : null },
    EventoSistema: { create: async (data: any) => { const row = { id: "event-1", ...data }; events.push(row); return row; } },
    RegistroIA: { create: async (data: any) => { const row = { id: "ai-1", ...data }; aiHistory.push(row); return row; } },
    Tarefa: { filter: async (query: any, options: any) => ({ items: [{ id: "task-1", empresa_id: query.empresa_id }], has_more: false, next_cursor: "", options }) },
  };
  return {
    events, aiHistory,
    deps: {
      createClient: () => ({
        auth: { me: async () => ({ id: "user-1", email: "pessoa@cliente.test", role: "user" }) },
        asServiceRole: { entities },
        cleanup: () => undefined,
      }),
      now: () => new Date("2026-10-31T22:00:00.000Z"),
    },
  };
}

Deno.test("auditoria operacional deriva empresa e usuario da sessao autenticada", async () => {
  const state = setup();
  const result = await json(await handleRequest(request("append_client_audit_event", {
    entity: "Tarefa",
    action: "update",
    recordId: "task-1",
    beforeSnapshot: "{\"status\":\"pendente\"}",
    afterSnapshot: "{\"status\":\"concluida\"}",
    origin: "usuario",
    command: "ConcluirTarefa",
    correlationId: "corr-12345678",
    usuario_id: "forjado",
    target_empresa_id: "empresa-forjada",
  }), state.deps));
  assertEquals(result.status, 200);
  assertEquals(state.events.length, 1);
  assertEquals(state.events[0].empresa_id, "empresa-1");
  assertEquals(state.events[0].usuario_id, "user-1");
  assertEquals(state.events[0].registro_id, "task-1");
});

Deno.test("exportacao paginada usa tenant autenticado e bloqueia credenciais", async () => {
  const state = setup();
  const page = await json(await handleRequest(request("export_workspace_page", {
    resource: "Tarefa",
    cursor: "cursor-anterior",
    limit: 200,
  }), state.deps));
  assertEquals(page.status, 200);
  assertEquals(page.body.items[0].empresa_id, "empresa-1");
  assertEquals(page.body.hasMore, false);

  const secret = await json(await handleRequest(request("export_workspace_page", {
    resource: "GoogleConnection",
  }), state.deps));
  assertEquals(secret.status, 400);
  assertEquals(secret.body.code, "INVALID_EXPORT_RESOURCE");
});

Deno.test("historico de IA deriva tenant e solicitante no servidor", async () => {
  const state = setup();
  const result = await json(await handleRequest(request("append_ai_history_event", {
    tipo_acao: "gerar_roteiro",
    origem: "ia",
    descricao: "Gerou roteiro",
    entidade_afetada: "PecaConteudo",
    registro_id: "piece-1",
    status: "executado",
    usuario_solicitante: "forjado",
    empresa_id: "empresa-forjada",
  }), state.deps));
  assertEquals(result.status, 200);
  assertEquals(state.aiHistory.length, 1);
  assertEquals(state.aiHistory[0].empresa_id, "empresa-1");
  assertEquals(state.aiHistory[0].usuario_solicitante, "user-1");
});
