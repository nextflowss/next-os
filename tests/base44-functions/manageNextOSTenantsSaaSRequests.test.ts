import { handleRequest } from "../../base44/functions/manageNextOSTenants/handler.ts";

function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
}
async function body(response: Response) { return { status: response.status, body: await response.json() as any }; }
function req(operation: string, extra: Record<string, unknown> = {}) {
  return new Request("http://next.test/manageNextOSTenants", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ operation, empresaId: "platform-1", ...extra }) });
}
function setup() {
  const profile: any = {
    id: "access-platform", empresa_id: "platform-1", user_id: "admin-1", email_normalizado: "admin@next.test",
    status: "ativo", papel: "admin", modulos_habilitados: ["configuracoes", "usuarios"], arquivado: false,
  };
  const companies = [
    { id: "platform-1", nome: "Next", status: "ativa", plano: "interno", is_plataforma: true, arquivado: false },
    { id: "empresa-1", nome: "Agência Cliente", status: "ativa", plano: "business", is_plataforma: false, arquivado: false },
  ];
  const requests: any[] = [{
    id: "req-1", empresa_id: "empresa-1", protocolo: "NX-20261031-ABC12345", tipo: "suporte", assunto: "Ajuda",
    mensagem: "Preciso de ajuda.", status: "aberto", prioridade: "normal", solicitante_nome: "Admin Cliente",
    solicitante_email: "admin@cliente.test", resposta: "", criado_em: "2026-10-31T18:00:00.000Z", arquivado: false,
  }];
  const events: any[] = [];
  const entities: any = {
    UsuarioAcesso: {
      filter: async (query: any) => (query.user_id === "admin-1" || query.email_normalizado === "admin@next.test") ? [profile] : [],
      update: async (_id: string, patch: any) => Object.assign(profile, patch),
    },
    Empresa: {
      get: async (id: string) => companies.find((item) => item.id === id) || null,
      list: async () => companies,
    },
    SolicitacaoSaaS: {
      list: async () => requests,
      get: async (id: string) => requests.find((item) => item.id === id) || null,
      update: async (id: string, patch: any) => Object.assign(requests.find((item) => item.id === id), patch),
    },
    EventoSistema: { create: async (data: any) => { events.push(data); return data; } },
  };
  return {
    requests, events,
    deps: {
      createClient: () => ({
        auth: { me: async () => ({ id: "admin-1", email: "admin@next.test", role: "admin" }) },
        asServiceRole: { entities },
        cleanup: () => undefined,
      }),
      now: () => new Date("2026-10-31T20:00:00.000Z"),
    },
  };
}

Deno.test("Super Admin lista protocolos com nome da empresa", async () => {
  const state = setup();
  const result = await body(await handleRequest(req("list_saas_requests"), state.deps));
  assertEquals(result.status, 200);
  assertEquals(result.body.requests[0].empresaNome, "Agência Cliente");
  assertEquals(result.body.requests[0].protocolo, "NX-20261031-ABC12345");
});

Deno.test("Super Admin resolve protocolo e registra resposta", async () => {
  const state = setup();
  const result = await body(await handleRequest(req("update_saas_request", { id: "req-1", status: "resolvido", resposta: "Ajuste concluído." }), state.deps));
  assertEquals(result.status, 200);
  assertEquals(state.requests[0].status, "resolvido");
  assertEquals(state.requests[0].resposta, "Ajuste concluído.");
  if (!state.requests[0].resolvido_em) throw new Error("resolvido_em não registrado");
  assertEquals(state.events.length, 1);
});

Deno.test("lista de protocolos não mascara o limite ao filtrar arquivados",async()=>{
  const state=setup();
  for(let i=1;i<500;i++)state.requests.push({id:"r-"+i,empresa_id:"empresa-1",status:"resolvido",arquivado:true});
  const result=await body(await handleRequest(req("list_saas_requests",{status:"aberto"}),state.deps));
  assertEquals(result.status,409);assertEquals(result.body.code,"SAAS_SCOPE_INCOMPLETE");
});
