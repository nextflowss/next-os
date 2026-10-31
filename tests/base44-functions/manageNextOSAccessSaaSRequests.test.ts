import { handleRequest } from "../../base44/functions/manageNextOSAccess/handler.ts";
import { ROLE_MAX_MODULES } from "../../base44/shared/nextos-access.ts";

function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
}
async function body(response: Response) { return { status: response.status, body: await response.json() as any }; }
function req(operation: string, extra: Record<string, unknown> = {}) {
  return new Request("http://next.test/manageNextOSAccess", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ operation, empresaId: "empresa-1", ...extra }) });
}
function setup() {
  const profile: any = {
    id: "access-1", empresa_id: "empresa-1", user_id: "user-1", email_normalizado: "admin@cliente.test",
    nome: "Admin Cliente", status: "ativo", papel: "admin", modulos_habilitados: [...ROLE_MAX_MODULES.admin],
    categorias_responsabilidade: [], arquivado: false,
  };
  const company = { id: "empresa-1", nome: "Agência Cliente", status: "ativa", plano: "business", is_plataforma: false, arquivado: false };
  const requests: any[] = [];
  const entities: any = {
    UsuarioAcesso: {
      filter: async (query: any) => (query.user_id === "user-1" || query.email_normalizado === "admin@cliente.test") ? [profile] : [],
      update: async (_id: string, patch: any) => Object.assign(profile, patch),
    },
    Empresa: { get: async (id: string) => id === "empresa-1" ? company : null },
    SolicitacaoSaaS: {
      filter: async (query: any) => requests.filter((item) => Object.entries(query).every(([key, value]) => item[key] === value)),
      create: async (data: any) => { const row = { id: `req-${requests.length + 1}`, ...data }; requests.push(row); return row; },
    },
    EventoSistema: { create: async (data: any) => data },
  };
  return {
    requests,
    deps: {
      createClient: () => ({
        auth: { me: async () => ({ id: "user-1", email: "admin@cliente.test", full_name: "Admin Cliente", role: "user" }) },
        asServiceRole: { entities },
        cleanup: () => undefined,
      }),
      now: () => new Date("2026-10-31T20:00:00.000Z"),
    },
  };
}

Deno.test("admin abre suporte e lista protocolo no proprio workspace", async () => {
  const state = setup();
  const created = await body(await handleRequest(req("create_saas_request", { tipo: "suporte", assunto: "Preciso de ajuda", mensagem: "Erro ao conectar uma integração." }), state.deps));
  assertEquals(created.status, 200);
  if (!String(created.body.request?.protocolo || "").startsWith("NX-20261031-")) throw new Error("Protocolo inválido");
  const listed = await body(await handleRequest(req("list_my_saas_requests"), state.deps));
  assertEquals(listed.status, 200);
  assertEquals(listed.body.requests.length, 1);
  assertEquals(listed.body.requests[0].assunto, "Preciso de ajuda");
});

Deno.test("exportacao integral cria um unico protocolo enquanto estiver aberta", async () => {
  const state = setup();
  const first = await body(await handleRequest(req("create_saas_request", {
    tipo: "exportacao_dados",
    mensagem: "A exportação self-service atingiu o limite em Tarefa.",
  }), state.deps));
  assertEquals(first.status, 200);
  assertEquals(first.body.alreadyOpen, false);
  assertEquals(first.body.request.tipo, "exportacao_dados");

  const second = await body(await handleRequest(req("create_saas_request", {
    tipo: "exportacao_dados",
    mensagem: "Solicitação repetida.",
  }), state.deps));
  assertEquals(second.status, 200);
  assertEquals(second.body.alreadyOpen, true);
  assertEquals(state.requests.length, 1);
});

Deno.test("encerramento exige frase exata e nao duplica pedido aberto", async () => {
  const state = setup();
  const denied = await body(await handleRequest(req("create_saas_request", {
    tipo: "encerramento_workspace", mensagem: "Quero encerrar minha conta.", confirmation: "ENCERRAR",
  }), state.deps));
  assertEquals(denied.status, 400);
  assertEquals(denied.body.code, "WORKSPACE_CLOSURE_CONFIRMATION_REQUIRED");

  const first = await body(await handleRequest(req("create_saas_request", {
    tipo: "encerramento_workspace", mensagem: "Quero encerrar minha conta.", confirmation: "ENCERRAR Agência Cliente",
  }), state.deps));
  assertEquals(first.status, 200);
  assertEquals(first.body.alreadyOpen, false);

  const second = await body(await handleRequest(req("create_saas_request", {
    tipo: "encerramento_workspace", mensagem: "Repetindo solicitação.", confirmation: "ENCERRAR Agência Cliente",
  }), state.deps));
  assertEquals(second.status, 200);
  assertEquals(second.body.alreadyOpen, true);
  assertEquals(state.requests.length, 1);
});
