import { handleRequest, type WhatsAppRelayDependencies } from "../../base44/functions/sendNextOSWhatsApp/handler.ts";
import { withAccessEntities } from "./access-fixtures.ts";
import { encryptWhatsAppToken } from "../../base44/shared/whatsapp-uazapi.ts";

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

function client(entities: any, authenticated = true, functionCalls: any[] = []) {
  return {
    auth: { me: async () => authenticated ? user : null },
    asServiceRole: {
      entities,
      functions: {
        invoke: async (name: string, data: Record<string, unknown>) => {
          functionCalls.push({ name, data });
          return { data: { ok: true } };
        },
      },
    },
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

Deno.test("Start não usa o relay integrado de WhatsApp", async () => {
  const previousPlan = company.plano;
  company.plano = "start";
  try {
    const { entities } = testEntities();
    const response = await json(await handleRequest(
      new Request("https://next.test/functions/sendNextOSWhatsApp", { method: "POST", body: JSON.stringify({ operation: "status" }) }),
      { createClient: () => client(entities) as any, envGet: env },
    ));
    assertEquals(response.status, 403);
    assertEquals(response.body.code, "WHATSAPP_PLAN_REQUIRED");
  } finally {
    company.plano = previousPlan;
  }
});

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
  assertEquals(providerBody.excludeMessages, ["wasSentByApi", "fromMeYes", "isGroupYes"]);
  assertEquals(providerBody.addUrlEvents, false);
  assertEquals(providerBody.addUrlTypesMessages, false);
});

Deno.test("manutenção agendada regrava webhook global sem depender de mensagem recebida", async () => {
  const encrypted = await encryptWhatsAppToken("secret-instance-token", "encryption-secret-for-tests");
  const connection = {
    id: "wa-maintenance",
    empresa_id: company.id,
    instance_name: "nextos-next",
    server_url: "https://next-os.uazapi.com",
    token_ciphertext: encrypted.ciphertext,
    token_iv: encrypted.iv,
    numero_conectado: "559891733625",
    status: "connected",
    agente_habilitado: true,
    notificacoes_habilitadas: true,
    primary: true,
    arquivado: false,
  };
  const { entities, events } = testEntities({
    WhatsAppConnection: {
      filter: async () => [connection],
      update: async (_id: string, patch: Record<string, unknown>) => ({ ...connection, ...patch }),
    },
  });
  const calls: Array<{ url: string; headers: Headers; body: any }> = [];
  const customEnv = (name: string) => {
    if (name === "NEXTOS_UAZAPI_BASE_URL") return "https://next-os.uazapi.com";
    if (name === "NEXTOS_UAZAPI_INSTANCE_TOKEN") return "secret-instance-token";
    if (name === "NEXTOS_UAZAPI_ADMIN_TOKEN") return "admin-secret";
    if (name === "NEXTOS_WHATSAPP_TOKEN_KEY") return "encryption-secret-for-tests";
    return undefined;
  };

  const response = await json(await handleRequest(
    new Request("https://next.test/functions/sendNextOSWhatsApp", {
      method: "POST",
      body: JSON.stringify({ operation: "maintain_webhook" }),
    }),
    {
      createClient: () => client(entities) as any,
      envGet: customEnv,
      now: () => new Date("2026-10-30T15:00:00.000Z"),
      fetchImpl: async (input, init) => {
        calls.push({
          url: String(input),
          headers: new Headers(init?.headers),
          body: JSON.parse(String(init?.body || "{}")),
        });
        return Response.json({ ok: true });
      },
    },
  ));

  assertEquals(response.status, 200);
  assertEquals(response.body.maintained, true);
  assertEquals(response.body.scope, "global");
  assertEquals(calls.length, 2);
  const globalCall = calls.find((call) => call.url.endsWith("/globalwebhook"));
  assert(globalCall);
  assertEquals(globalCall.body.events, ["messages", "messages_update", "connection"]);
  assertEquals(globalCall.body.excludeMessages, ["wasSentByApi", "fromMeYes", "isGroupYes"]);
  assertEquals(globalCall.headers.get("admintoken"), "admin-secret");
  const localCall = calls.find((call) => call.url.endsWith("/webhook"));
  assert(localCall);
  assertEquals(localCall.body.enabled, false);
  const maintenance = events.find((event) => event.comando === "whatsapp_webhook_maintenance");
  assert(maintenance);
  assert(maintenance.dados_posteriores.includes('"source":"scheduled_maintenance"'));
  assert(!JSON.stringify(maintenance).includes("secret-instance-token"));
});

Deno.test("messages_update vivo corrige webhook global e bloqueia mensagens fromMe", async () => {
  const encrypted = await encryptWhatsAppToken("secret-instance-token", "encryption-secret-for-tests");
  const connection = {
    id: "wa-self-heal",
    empresa_id: company.id,
    instance_name: "nextos-next",
    server_url: "https://next-os.uazapi.com",
    token_ciphertext: encrypted.ciphertext,
    token_iv: encrypted.iv,
    numero_conectado: "559891733625",
    status: "connected",
    agente_habilitado: true,
    arquivado: false,
  };
  const { entities, events } = testEntities({
    WhatsAppConnection: {
      filter: async (query: Record<string, unknown>) => (
        query.instance_name === "nextos-next" && query.arquivado === false ? [connection] : []
      ),
      update: async (_id: string, patch: Record<string, unknown>) => ({ ...connection, ...patch }),
    },
  });
  const calls: Array<{ url: string; headers: Headers; body: any }> = [];
  const customEnv = (name: string) => {
    if (name === "NEXTOS_UAZAPI_BASE_URL") return "https://next-os.uazapi.com";
    if (name === "NEXTOS_UAZAPI_INSTANCE_TOKEN") return "secret-instance-token";
    if (name === "NEXTOS_UAZAPI_ADMIN_TOKEN") return "admin-secret";
    if (name === "NEXTOS_WHATSAPP_TOKEN_KEY") return "encryption-secret-for-tests";
    return undefined;
  };
  const response = await json(await handleRequest(
    new Request("https://next.test/functions/sendNextOSWhatsApp", {
      method: "POST",
      body: JSON.stringify({
        EventType: "messages_update",
        owner: "559891733625",
        token: "secret-instance-token",
        BaseUrl: "https://next-os.uazapi.com",
        instanceName: "nextos-next",
        state: "Read",
        event: {
          Type: "Read",
          Sender: "559891733625@s.whatsapp.net",
          MessageIDs: ["self-chat-message-id"],
          Timestamp: 1793217600,
        },
      }),
    }),
    {
      createClient: () => client(entities) as any,
      envGet: customEnv,
      now: () => new Date("2026-10-28T20:40:00.000Z"),
      fetchImpl: async (input, init) => {
        const url = String(input);
        calls.push({
          url,
          headers: new Headers(init?.headers),
          body: JSON.parse(String(init?.body || "{}")),
        });
        return Response.json({ ok: true });
      },
    },
  ));

  assertEquals(response.status, 200);
  assertEquals(response.body.accepted, true);
  const globalCall = calls.find((call) => call.url.endsWith("/globalwebhook"));
  assert(globalCall);
  assertEquals(globalCall.headers.get("admintoken"), "admin-secret");
  assertEquals(globalCall.body.excludeMessages, ["wasSentByApi", "fromMeYes", "isGroupYes"]);
  assert(globalCall.body.excludeMessages.includes("fromMeYes"));
  assertEquals(globalCall.body.url, "https://next.test/functions/sendNextOSWhatsApp");

  const instanceCall = calls.find((call) => call.url.endsWith("/webhook"));
  assert(instanceCall);
  assertEquals(instanceCall.headers.get("token"), "secret-instance-token");
  assertEquals(instanceCall.body.enabled, false);

  const syncEvent = events.find((event) => event.entidade === "WhatsAppWebhookSync");
  assert(syncEvent);
  assert(syncEvent.dados_posteriores.includes('"excludes_from_me":true'));
  assert(!JSON.stringify(syncEvent).includes("secret-instance-token"));
  assert(events.some((event) => event.entidade === "WhatsAppWebhook"));
});

Deno.test("auto-reparo do webhook revalida por janela sem bombardear a Uazapi", async () => {
  const encrypted = await encryptWhatsAppToken("secret-instance-token", "encryption-secret-for-tests");
  const connection = {
    id: "wa-periodic-heal",
    empresa_id: company.id,
    instance_name: "nextos-next",
    server_url: "https://next-os.uazapi.com",
    token_ciphertext: encrypted.ciphertext,
    token_iv: encrypted.iv,
    numero_conectado: "559891733625",
    status: "connected",
    agente_habilitado: true,
    arquivado: false,
  };
  const { entities, events } = testEntities({
    WhatsAppConnection: {
      filter: async (query: Record<string, unknown>) => (
        query.instance_name === "nextos-next" && query.arquivado === false ? [connection] : []
      ),
      update: async (_id: string, patch: Record<string, unknown>) => ({ ...connection, ...patch }),
    },
  });
  const calls: string[] = [];
  let currentNow = new Date("2026-10-30T14:10:00.000Z");
  const customEnv = (name: string) => {
    if (name === "NEXTOS_UAZAPI_BASE_URL") return "https://next-os.uazapi.com";
    if (name === "NEXTOS_UAZAPI_INSTANCE_TOKEN") return "secret-instance-token";
    if (name === "NEXTOS_UAZAPI_ADMIN_TOKEN") return "admin-secret";
    if (name === "NEXTOS_WHATSAPP_TOKEN_KEY") return "encryption-secret-for-tests";
    return undefined;
  };
  const sendUpdate = async (messageId: string, timestamp: number) => handleRequest(
    new Request("https://next.test/functions/sendNextOSWhatsApp", {
      method: "POST",
      body: JSON.stringify({
        EventType: "messages_update",
        owner: "559891733625",
        token: "secret-instance-token",
        BaseUrl: "https://next-os.uazapi.com",
        instanceName: "nextos-next",
        state: "Read",
        event: { Type: "Read", Sender: "5598991111111@s.whatsapp.net", MessageIDs: [messageId], Timestamp: timestamp },
      }),
    }),
    {
      createClient: () => client(entities) as any,
      envGet: customEnv,
      now: () => currentNow,
      fetchImpl: async (input) => {
        calls.push(String(input));
        return Response.json({ ok: true });
      },
    },
  );

  assertEquals((await sendUpdate("msg-a", 1793370000)).status, 200);
  assertEquals(calls.length, 2, "primeira janela deve regravar global + desativar webhook local");

  currentNow = new Date("2026-10-30T14:40:00.000Z");
  assertEquals((await sendUpdate("msg-b", 1793371800)).status, 200);
  assertEquals(calls.length, 2, "mesma hora não deve regravar novamente");

  currentNow = new Date("2026-10-30T15:10:00.000Z");
  assertEquals((await sendUpdate("msg-c", 1793373600)).status, 200);
  assertEquals(calls.length, 4, "nova janela deve revalidar a configuração");

  const syncEvents = events.filter((event) => event.entidade === "WhatsAppWebhookSync");
  assertEquals(syncEvents.length, 2);
  assert(syncEvents.every((event) => event.dados_posteriores.includes('"excludes_from_me":true')));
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

Deno.test("aceita celular brasileiro equivalente quando a Uazapi omite o nono digito", async () => {
  const { entities, events } = testEntities();
  const originalAccess = entities.UsuarioAcesso;
  entities.UsuarioAcesso = {
    ...originalAccess,
    filter: async (query: Record<string, unknown>) => {
      const rows = await originalAccess.filter(query);
      return rows.map((row: any) => ({
        ...row,
        whatsapp_numero_autorizado: "5598988153492",
        whatsapp_agente_habilitado: true,
      }));
    },
  };
  const functionCalls: any[] = [];
  const response = await json(await handleRequest(
    new Request("https://next.test/functions/sendNextOSWhatsApp", {
      method: "POST",
      body: JSON.stringify({
        EventType: "messages",
        owner: "559891733625",
        token: "secret-instance-token",
        BaseUrl: "https://next-os.uazapi.com",
        instanceName: "nextos-next",
        message: {
          messageid: "wamid-br-ninth-digit",
          sender: "559888153492@s.whatsapp.net",
          fromMe: false,
          isGroup: false,
          messageType: "text",
          text: "Nex, o que voce faz?",
        },
      }),
    }),
    { createClient: () => client(entities, true, functionCalls) as any, envGet: env },
  ));

  assertEquals(response.status, 200);
  assertEquals(response.body.accepted, true);
  assertEquals(events.length, 1);
  const snapshot = JSON.parse(String(events[0].dados_posteriores || "{}"));
  assertEquals(snapshot.chat_phone, "559888153492");
  assertEquals(snapshot.authorized_profile_id !== "", true);
  assertEquals(functionCalls.length, 1);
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

Deno.test("ignora comando enviado pelo proprio numero conectado", async () => {
  const { entities, events } = testEntities();
  const functionCalls: any[] = [];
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
    { createClient: () => client(entities, true, functionCalls) as any, envGet: env },
  ));
  assertEquals(response.status, 200);
  assertEquals(response.body.ignored, true);
  assertEquals(events.length, 0);
  assertEquals(functionCalls.length, 0);
});

Deno.test("clique em botão de confirmação de usuário autorizado usa o id técnico recebido do WhatsApp", async () => {
  const { entities, events } = testEntities();
  const functionCalls: any[] = [];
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
          messageid: "wamid-confirm-button",
          chatid: "5598888877777@s.whatsapp.net",
          sender: "5598888877777@s.whatsapp.net",
          fromMe: false,
          isGroup: false,
          messageType: "buttonsResponseMessage",
          text: "Confirmar",
          buttonOrListid: "CONFIRMAR",
        },
      }),
    }),
    { createClient: () => client(entities, true, functionCalls) as any, envGet: env },
  ));

  assertEquals(response.status, 200);
  assertEquals(response.body.accepted, true);
  assertEquals(events.length, 1);
  const snapshot = JSON.parse(String(events[0].dados_posteriores || "{}"));
  assertEquals(snapshot.message_text, "CONFIRMAR");
  assertEquals(snapshot.interactive_response_id, "CONFIRMAR");
  assertEquals(functionCalls.length, 1);
  assertEquals(functionCalls[0].name, "processWhatsAppAgent");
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
  assertEquals(Object.prototype.hasOwnProperty.call(providerBody, "linkPreview"), false, "envio comum deve preservar o comportamento normal de prévia");
  assertEquals(events.length, 1);
  assert(events[0].dados_posteriores.includes("uazapi"));
});
