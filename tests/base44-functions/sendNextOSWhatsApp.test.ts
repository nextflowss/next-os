import { handleRequest, type WhatsAppRelayDependencies } from "../../base44/functions/sendNextOSWhatsApp/handler.ts";
import { withAccessEntities } from "./access-fixtures.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEquals(actual: unknown, expected: unknown, message?: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message || `Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
  }
}

const user = { id: "user-1", email: "admin@next.test", role: "admin" };
const company = { id: "empresa-teste", nome: "Next", status: "ativa", plano: "business", is_plataforma: true, arquivado: false };

function testEntities(overrides: Record<string, any> = {}) {
  const events: any[] = [];
  const entities = withAccessEntities({
    Empresa: {
      get: async (id: string) => id === company.id ? company : null,
      filter: async (query: Record<string, unknown>) => query.is_plataforma === true ? [company] : [],
      list: async () => [company],
    },
    EventoSistema: {
      filter: async (query: Record<string, unknown>) => events.filter((item) => (
        (!query.empresa_id || item.empresa_id === query.empresa_id)
        && (!query.correlation_id || item.correlation_id === query.correlation_id)
      )),
      create: async (data: Record<string, unknown>) => {
        const record = { id: `event-${events.length + 1}`, ...data };
        events.push(record);
        return record;
      },
    },
    WhatsAppConnection: {
      filter: async () => [],
      update: async (_id: string, patch: Record<string, unknown>) => ({ id: _id, ...patch }),
    },
    ...overrides,
  }, user, "admin", {
    empresa_id: company.id,
    whatsapp_numero_autorizado: "5598888877777",
    whatsapp_agente_habilitado: true,
  });
  const originalAccess = entities.UsuarioAcesso;
  entities.UsuarioAcesso = {
    ...originalAccess,
    filter: async (query: Record<string, unknown>) => {
      if (Object.keys(query).length === 1 && query.empresa_id === company.id) return originalAccess.list();
      return originalAccess.filter(query);
    },
  };
  return { entities, events };
}

function client(entities: any, authenticated = true) {
  return {
    auth: { me: async () => authenticated ? user : null },
    asServiceRole: { entities },
    cleanup: () => undefined,
  };
}

function env(name: string) {
  if (name === "NEXTOS_UAZAPI_BASE_URL") return "https://next-os.uazapi.com";
  if (name === "NEXTOS_UAZAPI_INSTANCE_TOKEN") return "secret-instance-token";
  return undefined;
}

async function json(response: Response) {
  return { status: response.status, body: await response.json() as Record<string, any> };
}

Deno.test("consulta status da Uazapi sem expor segredo", async () => {
  const { entities } = testEntities();
  let requestedUrl = "";
  let sentToken = "";
  const response = await json(await handleRequest(
    new Request("https://next.test/functions/sendNextOSWhatsApp", { method: "POST", body: JSON.stringify({ operation: "status" }) }),
    {
      createClient: () => client(entities) as any,
      envGet: env,
      fetchImpl: async (input, init) => {
        requestedUrl = String(input);
        sentToken = new Headers(init?.headers).get("token") || "";
        return Response.json({ owner: "5598999912345", instance: { name: "nextos-next", status: "connected" } });
      },
    },
  ));
  assertEquals(response.status, 200);
  assertEquals(response.body.connected, true);
  assertEquals(response.body.number_last4, "2345");
  assertEquals(requestedUrl, "https://next-os.uazapi.com/instance/status");
  assertEquals(sentToken, "secret-instance-token");
  assert(!JSON.stringify(response.body).includes("secret-instance-token"));
});

Deno.test("configura webhook com eventos mínimos e filtro anti-loop", async () => {
  const { entities } = testEntities();
  let providerBody: any = null;
  const functionUrl = "https://next.test/functions/sendNextOSWhatsApp";
  const response = await json(await handleRequest(
    new Request(functionUrl, { method: "POST", body: JSON.stringify({ operation: "configure_webhook" }) }),
    {
      createClient: () => client(entities) as any,
      envGet: env,
      fetchImpl: async (_input, init) => {
        providerBody = JSON.parse(String(init?.body || "{}"));
        return Response.json({ ok: true });
      },
    },
  ));
  assertEquals(response.status, 200);
  assertEquals(providerBody.url, functionUrl);
  assertEquals(providerBody.events, ["messages", "messages_update", "connection"]);
  assertEquals(providerBody.excludeMessages, ["wasSentByApi", "isGroupYes"]);
  assertEquals(providerBody.addUrlEvents, false);
  assertEquals(providerBody.addUrlTypesMessages, false);
});

Deno.test("ignora webhook com token desconhecido sem registrar evento", async () => {
  const { entities, events } = testEntities();
  const response = await json(await handleRequest(
    new Request("https://next.test/functions/sendNextOSWhatsApp", {
      method: "POST",
      body: JSON.stringify({ EventType: "messages", token: "wrong-token", BaseUrl: "https://next-os.uazapi.com", instanceName: "unknown-instance" }),
    }),
    {
      createClient: () => client(entities) as any,
      envGet: env,
    },
  ));
  assertEquals(response.status, 200);
  assertEquals(response.body.ignored, true);
  assertEquals(events.length, 0);
});

Deno.test("ignora silenciosamente remetente nao autorizado", async () => {
  const { entities, events } = testEntities();
  const response = await json(await handleRequest(
    new Request("https://next.test/functions/sendNextOSWhatsApp", {
      method: "POST",
      body: JSON.stringify({
        EventType: "messages",
        owner: "5598999990000",
        token: "secret-instance-token",
        BaseUrl: "https://next-os.uazapi.com",
        instanceName: "nextos-next",
        message: {
          messageid: "wamid-outsider",
          sender: "5598111122222@s.whatsapp.net",
          fromMe: false,
          isGroup: false,
          messageType: "text",
          text: "oi",
        },
      }),
    }),
    { createClient: () => client(entities) as any, envGet: env },
  ));
  assertEquals(response.status, 200);
  assertEquals(response.body.ignored, true);
  assertEquals(events.length, 0);
});

Deno.test("ignora usuario cadastrado quando agente nao esta autorizado", async () => {
  const { entities, events } = testEntities();
  const originalAccess = entities.UsuarioAcesso;
  entities.UsuarioAcesso = {
    ...originalAccess,
    filter: async (query: Record<string, unknown>) => {
      const rows = await originalAccess.filter(query);
      return rows.map((row: any) => ({ ...row, whatsapp_agente_habilitado: false }));
    },
  };
  const response = await json(await handleRequest(
    new Request("https://next.test/functions/sendNextOSWhatsApp", {
      method: "POST",
      body: JSON.stringify({
        EventType: "messages", owner: "5598999990000", token: "secret-instance-token",
        BaseUrl: "https://next-os.uazapi.com", instanceName: "nextos-next",
        message: { messageid: "wamid-blocked", sender: "5598888877777@s.whatsapp.net", fromMe: false, isGroup: false, messageType: "text", text: "agenda" },
      }),
    }),
    { createClient: () => client(entities) as any, envGet: env },
  ));
  assertEquals(response.status, 200);
  assertEquals(response.body.ignored, true);
  assertEquals(events.length, 0);
});

Deno.test("aceita comando manual no chat do proprio numero conectado", async () => {
  const { entities, events } = testEntities();
  const response = await json(await handleRequest(
    new Request("https://next.test/functions/sendNextOSWhatsApp", {
      method: "POST",
      body: JSON.stringify({
        EventType: "messages",
        owner: "5598888877777",
        token: "secret-instance-token",
        BaseUrl: "https://next-os.uazapi.com",
        instanceName: "nextos-next",
        message: {
          messageid: "wamid-self",
          chatid: "5598888877777@s.whatsapp.net",
          sender: "5598888877777@s.whatsapp.net",
          fromMe: true,
          isGroup: false,
          messageType: "text",
          text: "qual minha agenda?",
        },
      }),
    }),
    { createClient: () => client(entities) as any, envGet: env },
  ));
  assertEquals(response.status, 200);
  assertEquals(response.body.accepted, true);
  assertEquals(events.length, 1);
  assert(events[0].dados_posteriores.includes('"self_chat":true'));
});

Deno.test("ignora mensagem manual do numero conectado enviada a terceiro", async () => {
  const { entities, events } = testEntities();
  const response = await json(await handleRequest(
    new Request("https://next.test/functions/sendNextOSWhatsApp", {
      method: "POST",
      body: JSON.stringify({
        EventType: "messages",
        owner: "5598888877777",
        token: "secret-instance-token",
        BaseUrl: "https://next-os.uazapi.com",
        instanceName: "nextos-next",
        message: {
          messageid: "wamid-outbound-manual",
          chatid: "5598111122222@s.whatsapp.net",
          sender: "5598888877777@s.whatsapp.net",
          fromMe: true,
          isGroup: false,
          messageType: "text",
          text: "bom dia cliente",
        },
      }),
    }),
    { createClient: () => client(entities) as any, envGet: env },
  ));
  assertEquals(response.status, 200);
  assertEquals(response.body.ignored, true);
  assertEquals(events.length, 0);
});

Deno.test("registra webhook sanitizado e ignora repetição", async () => {
  const { entities, events } = testEntities();
  const deps: WhatsAppRelayDependencies = {
    createClient: () => client(entities) as any,
    envGet: env,
    now: () => new Date("2026-10-28T15:00:00.000Z"),
  };
  const payload = {
    EventType: "messages",
    owner: "5598999990000",
    token: "secret-instance-token",
    BaseUrl: "https://next-os.uazapi.com",
    instanceName: "nextos-next",
    message: {
      id: "local-1",
      messageid: "wamid-1",
      sender: "5598888877777@s.whatsapp.net",
      fromMe: false,
      isGroup: false,
      messageType: "text",
      text: "qual minha agenda amanhã?",
      messageTimestamp: 1793200000000,
    },
  };
  const request = () => new Request("https://next.test/functions/sendNextOSWhatsApp", { method: "POST", body: JSON.stringify(payload) });
  const first = await json(await handleRequest(request(), deps));
  const second = await json(await handleRequest(request(), deps));
  assertEquals(first.status, 200);
  assertEquals(first.body.accepted, true);
  assertEquals(second.body.duplicate, true);
  assertEquals(events.length, 1);
  assertEquals(events[0].correlation_id, "wamid-1");
  assertEquals(events[0].status_processamento, "pendente");
  assert(!events[0].dados_posteriores.includes("secret-instance-token"));
  assert(events[0].dados_posteriores.includes("7777"));
  assert(events[0].dados_posteriores.includes("qual minha agenda"));
});

Deno.test("envia link do portal pela Uazapi somente no tenant da plataforma", async () => {
  const cycle = { id: "cycle-1", empresa_id: company.id, cliente_id: "client-1", mes_referencia: "2026-10", arquivado: false };
  const customer = { id: "client-1", empresa_id: company.id, nome: "Cliente Teste", telefone_whatsapp: "(98) 99999-1234", arquivado: false };
  const { entities, events } = testEntities({
    CicloMensal: { get: async (id: string) => id === cycle.id ? cycle : null },
    Cliente: { get: async (id: string) => id === customer.id ? customer : null },
    CycleShare: { filter: async () => [{ token: "portal-token", enabled: true, empresa_id: company.id, cycle_id: cycle.id, client_id: customer.id }] },
  });
  let providerUrl = "";
  let providerBody: any = null;
  const response = await json(await handleRequest(
    new Request("https://next.test/functions/sendNextOSWhatsApp", {
      method: "POST",
      body: JSON.stringify({ cycleId: cycle.id, token: "portal-token", portalUrl: "https://nextflowss.com/acompanhar/portal-token" }),
    }),
    {
      createClient: () => client(entities) as any,
      envGet: env,
      uuid: () => "audit-1",
      fetchImpl: async (input, init) => {
        providerUrl = String(input);
        providerBody = JSON.parse(String(init?.body || "{}"));
        return Response.json({ messageid: "provider-msg-1" });
      },
    },
  ));
  assertEquals(response.status, 200);
  assertEquals(response.body.channel, "uazapi");
  assertEquals(response.body.providerMessageId, "provider-msg-1");
  assertEquals(providerUrl, "https://next-os.uazapi.com/send/text");
  assertEquals(providerBody.number, "5598999991234");
  assert(String(providerBody.text).includes("Portal do Cliente"));
  assertEquals(events.length, 1);
  assert(events[0].dados_posteriores.includes("uazapi"));
});
