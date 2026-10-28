import { handleRequest } from "../../base44/functions/processWhatsAppAgent/handler.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}
function assertEquals(actual: unknown, expected: unknown, message?: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message || `Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
}

function setup(message = "qual minha agenda amanhã?") {
  const now = new Date("2026-10-28T18:00:00.000Z");
  const profile = {
    id: "access-1",
    user_id: "user-1",
    email_normalizado: "admin@next.test",
    nome: "Admin",
    empresa_id: "empresa-1",
    empresa_plano: "business",
    status: "ativo",
    papel: "admin",
    whatsapp_numero_autorizado: "5598988887777",
    whatsapp_agente_habilitado: true,
    arquivado: false,
  };
  const connection = {
    id: "wa-1",
    empresa_id: "empresa-1",
    server_url: "https://next-os.uazapi.com",
    instance_name: "nextos-empresa1",
    token_ciphertext: "cipher",
    token_iv: "iv",
    status: "connected",
    agente_habilitado: true,
    notificacoes_habilitadas: true,
    primary: true,
    arquivado: false,
  };
  const events: any[] = [{
    id: "event-1",
    empresa_id: "empresa-1",
    entidade: "WhatsAppWebhook",
    status_processamento: "pendente",
    correlation_id: "wamid-1",
    data_evento: now.toISOString(),
    dados_posteriores: JSON.stringify({
      authorized_profile_id: profile.id,
      authorized_user_id: profile.user_id,
      connection_id: connection.id,
      chat_phone: "5598988887777",
      sender_last4: "7777",
      self_chat: true,
      message_text: message,
    }),
  }];
  const commands: any[] = [];
  const sent: any[] = [];
  const entities: any = {
    EventoSistema: {
      filter: async (query: any) => events.filter((row) => Object.entries(query).every(([key, value]) => row[key] === value)),
      get: async (id: string) => events.find((row) => row.id === id) || null,
      update: async (id: string, patch: any) => { const row = events.find((item) => item.id === id); Object.assign(row, patch); return row; },
      create: async (data: any) => { const row = { id: `extra-${events.length + 1}`, ...data }; events.push(row); return row; },
    },
    UsuarioAcesso: {
      get: async (id: string) => id === profile.id ? profile : null,
      filter: async () => [profile],
    },
    WhatsAppConnection: {
      get: async (id: string) => id === connection.id ? connection : null,
      filter: async () => [connection],
    },
    WhatsAppPendingCommand: {
      filter: async (query: any) => commands.filter((row) => Object.entries(query).every(([key, value]) => row[key] === value)),
      create: async (data: any) => { const row = { id: `cmd-${commands.length + 1}`, ...data }; commands.push(row); return row; },
      update: async (id: string, patch: any) => { const row = commands.find((item) => item.id === id); Object.assign(row, patch); return row; },
    },
  };

  const createClient = () => ({
    auth: { me: async () => ({ id: "automation-admin", email: "system@next.test", role: "admin" }) },
    asServiceRole: { entities },
    cleanup: () => undefined,
  }) as any;

  const envGet = (name: string) => {
    if (name === "NEXTOS_WHATSAPP_TOKEN_KEY") return "test-key";
    if (name === "NEXTOS_UAZAPI_BASE_URL") return "https://next-os.uazapi.com";
    return undefined;
  };

  return { now, profile, connection, events, commands, sent, entities, createClient, envGet };
}

function request() {
  return new Request("https://next.test/processWhatsAppAgent", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "manual_whatsapp_agent" }),
  });
}

Deno.test("agente WhatsApp consulta agenda pelo MCP e responde sem chamar IA", async () => {
  const state = setup();
  let aiCalls = 0;
  const response = await handleRequest(request(), {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    now: () => state.now,
    runMCP: async (req) => {
      const body = await req.json();
      if (body.operation === "health") return Response.json({ status: "ready" });
      assertEquals(body.operation, "list_agenda");
      assertEquals(body.date, "2026-10-29");
      return Response.json({ agenda: [{ id: "a1", titulo: "Gravação Zéphones", data: "2026-10-29", hora_inicio: "14:00", hora_fim: "15:00", local: "Loja" }], total: 1, date: body.date });
    },
    runAI: async () => { aiCalls += 1; return Response.json({ content: "não deveria chamar", actions: [] }); },
    fetchImpl: async (input, init) => {
      if (String(input).endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-1" });
      }
      throw new Error("unexpected fetch");
    },
  });

  assertEquals(response.status, 200);
  assertEquals(aiCalls, 0);
  assertEquals(state.sent.length, 1);
  assert(String(state.sent[0].text).includes("Gravação Zéphones"));
  assertEquals(state.events[0].status_processamento, "processado");
});

Deno.test("agente WhatsApp nunca executa alteração antes de CONFIRMAR", async () => {
  const state = setup("mude a gravação para 16h");
  let mcpWrites = 0;
  const common = {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    now: () => state.now,
    runMCP: async (req: Request) => {
      const body = await req.json();
      if (body.operation === "health") return Response.json({ status: "ready" });
      mcpWrites += 1;
      return Response.json({ record: { id: "a1" } });
    },
    runAI: async () => Response.json({
      content: "Posso alterar a gravação para 16h.",
      actions: [{
        operation: "update",
        entity: "Agenda",
        id: "a1",
        data_json: JSON.stringify({ hora_inicio: "16:00" }),
        requires_confirmation: false,
        confirm_message: "",
      }],
    }),
    fetchImpl: async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-1" });
      }
      throw new Error("unexpected fetch");
    },
  };

  const first = await handleRequest(request(), common);
  assertEquals(first.status, 200);
  assertEquals(mcpWrites, 0);
  assertEquals(state.commands.length, 1);
  assertEquals(state.commands[0].status, "pending_confirmation");
  assert(String(state.sent[0].text).includes("CONFIRMAR"));
});

Deno.test("CONFIRMAR executa ação pendente pelo gateway MCP", async () => {
  const state = setup("CONFIRMAR");
  state.commands.push({
    id: "cmd-1",
    empresa_id: "empresa-1",
    usuario_acesso_id: "access-1",
    user_id: "user-1",
    connection_id: "wa-1",
    chat_phone: "5598988887777",
    command_id: "original-command",
    actions_json: JSON.stringify([{ operation: "update", entity: "Agenda", id: "a1", data: { hora_inicio: "16:00" } }]),
    prompt: "mude a gravação",
    status: "pending_confirmation",
    created_at: new Date(state.now.getTime() - 60_000).toISOString(),
    expires_at: new Date(state.now.getTime() + 9 * 60_000).toISOString(),
  });
  const writes: any[] = [];
  const response = await handleRequest(request(), {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    now: () => state.now,
    runMCP: async (req) => {
      const body = await req.json();
      if (body.operation === "health") return Response.json({ status: "ready" });
      writes.push(body);
      return Response.json({ record: { id: "a1", hora_inicio: "16:00" }, auditRecorded: true });
    },
    runAI: async () => Response.json({ content: "", actions: [] }),
    fetchImpl: async (input, init) => {
      if (String(input).endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-confirm" });
      }
      throw new Error("unexpected fetch");
    },
  });

  assertEquals(response.status, 200);
  assertEquals(writes.length, 1);
  assertEquals(writes[0].mode, "operational");
  assertEquals(writes[0].resource, "Agenda");
  assertEquals(state.commands[0].status, "executed");
  assert(String(state.sent[0].text).includes("Comando confirmado"));
});
