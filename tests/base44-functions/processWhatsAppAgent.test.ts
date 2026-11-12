import { handleRequest, splitWhatsAppReply } from "../../base44/functions/processWhatsAppAgent/handler.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}
function assertEquals(actual: unknown, expected: unknown, message?: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message || `Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
}

function setup(message = "Nex, qual minha agenda amanhã?") {
  const now = new Date("2026-10-28T18:00:00.000Z");
  const profile = {
    id: "access-1",
    user_id: "user-1",
    email_normalizado: "admin@next.test",
    nome: "Admin",
    empresa_id: "empresa-1",
    empresa_plano: "pro",
    status: "ativo",
    papel: "admin",
    whatsapp_numero_autorizado: "5598988887777",
    whatsapp_agente_habilitado: true,
    arquivado: false,
  };
  const company = {
    id: "empresa-1",
    nome: "Empresa 1",
    status: "ativa",
    plano: "pro",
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
      message_text: message,
    }),
  }];
  const commands: any[] = [];
  const sent: any[] = [];
  const entities: any = {
    Empresa: {
      get: async (id: string) => id === company.id ? company : null,
    },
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

  return { now, company, profile, connection, events, commands, sent, entities, createClient, envGet };
}

function request(mode = "manual_whatsapp_agent") {
  return new Request("https://next.test/processWhatsAppAgent", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode }),
  });
}

Deno.test("Business não executa agente de IA no WhatsApp", async () => {
  const state = setup();
  state.company.plano = "business";
  let mcpCalls = 0;
  let aiCalls = 0;
  const response = await handleRequest(request(), {
    createClient: state.createClient,
    envGet: state.envGet,
    now: () => state.now,
    runMCP: async () => { mcpCalls += 1; return Response.json({}); },
    runAI: async () => { aiCalls += 1; return Response.json({ content: "não deveria responder" }); },
  });
  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.results[0].status, "plan_not_available");
  assertEquals(mcpCalls, 0);
  assertEquals(aiCalls, 0);
  assertEquals(state.events[0].status_processamento, "ignorado");
});

Deno.test("mensagem pessoal sem Nex e ignorada antes de MCP IA ou digitando", async () => {
  const state = setup("oi, você vai estar na loja mais tarde?");
  let mcpCalls = 0;
  let aiCalls = 0;
  let fetchCalls = 0;

  const response = await handleRequest(request(), {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    now: () => state.now,
    runMCP: async () => {
      mcpCalls += 1;
      throw new Error("MCP não deve ser chamado sem Nex");
    },
    runAI: async () => {
      aiCalls += 1;
      throw new Error("IA não deve ser chamada sem Nex");
    },
    fetchImpl: async () => {
      fetchCalls += 1;
      throw new Error("Uazapi não deve receber presença/resposta sem Nex");
    },
  });

  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.results[0].status, "wake_word_missing");
  assertEquals(mcpCalls, 0);
  assertEquals(aiCalls, 0);
  assertEquals(fetchCalls, 0);
  assertEquals(state.sent.length, 0);
  assertEquals(state.events[0].status_processamento, "ignorado");
  assertEquals(state.events[0].processado_pelo_agente, false);
});

Deno.test("mencao de Nex no meio da conversa nao ativa o agente", async () => {
  const state = setup("eu gostei do Nex que a gente fez");
  let calls = 0;
  const response = await handleRequest(request(), {
    createClient: state.createClient,
    envGet: state.envGet,
    now: () => state.now,
    runMCP: async () => {
      calls += 1;
      return Response.json({ status: "ready" });
    },
    runAI: async () => {
      calls += 1;
      return Response.json({ content: "não deveria responder", actions: [] });
    },
  });

  assertEquals(response.status, 200);
  assertEquals(calls, 0);
  assertEquals(state.sent.length, 0);
  assertEquals(state.events[0].status_processamento, "ignorado");
});

Deno.test("audio sem Nex paga apenas transcricao e nao chama MCP IA nem responde", async () => {
  const state = setup("");
  const snapshot = JSON.parse(state.events[0].dados_posteriores);
  Object.assign(snapshot, {
    message_id: "wamid-audio-personal",
    message_type: "AudioMessage",
    media_type: "audio",
    media_mimetype: "audio/ogg",
    has_media: true,
    message_text: "",
  });
  state.events[0].dados_posteriores = JSON.stringify(snapshot);
  let transcriptions = 0;
  let mcpCalls = 0;
  let aiCalls = 0;

  const response = await handleRequest(request(), {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    transcribeAudio: async () => {
      transcriptions += 1;
      return "Jacob, você consegue me ligar mais tarde?";
    },
    now: () => state.now,
    runMCP: async () => {
      mcpCalls += 1;
      throw new Error("MCP não deve ser chamado");
    },
    runAI: async () => {
      aiCalls += 1;
      throw new Error("IA não deve ser chamada");
    },
    fetchImpl: async (input, init) => {
      const url = String(input);
      if (url.endsWith("/message/download")) {
        return Response.json({ fileURL: "https://cdn.test/pessoal.mp3", mimetype: "audio/mpeg" });
      }
      if (url === "https://cdn.test/pessoal.mp3") {
        return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "audio/mpeg" } });
      }
      throw new Error(`unexpected fetch ${url}`);
    },
  });

  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.results[0].status, "wake_word_missing");
  assertEquals(transcriptions, 1);
  assertEquals(mcpCalls, 0);
  assertEquals(aiCalls, 0);
  assertEquals(state.sent.length, 0);
  assertEquals(state.events[0].status_processamento, "ignorado");
});

Deno.test("hook de EventoSistema processa fila imediatamente", async () => {
  const state = setup();
  const hookRequest = new Request("https://next.test/processWhatsAppAgent", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      event: { type: "create", entity_name: "EventoSistema", entity_id: "event-1" },
      data: state.events[0],
      payload_too_large: false,
    }),
  });

  const response = await handleRequest(hookRequest, {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    now: () => state.now,
    runMCP: async (req) => {
      const body = await req.json();
      if (body.operation === "health") return Response.json({ status: "ready" });
      assertEquals(body.operation, "list_agenda");
      return Response.json({
        agenda: [{ id: "a1", titulo: "Gravação Zéphones", data: "2026-10-29", hora_inicio: "14:00", hora_fim: "15:00", local: "Loja" }],
        total: 1,
        date: body.date,
      });
    },
    runAI: async () => Response.json({ content: "não deveria chamar", actions: [] }),
    fetchImpl: async (input, init) => {
      if (String(input).endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-hook" });
      }
      throw new Error("unexpected fetch");
    },
  });

  assertEquals(response.status, 200);
  assertEquals(state.events[0].status_processamento, "processado");
  assertEquals(state.sent.length, 1);
});

Deno.test("modo manual sem admin continua bloqueado", async () => {
  const state = setup();
  const createClientWithoutSession = () => ({
    auth: { me: async () => null },
    asServiceRole: { entities: state.entities },
    cleanup: () => undefined,
  }) as any;

  const response = await handleRequest(request("manual_whatsapp_agent"), {
    createClient: createClientWithoutSession,
    envGet: state.envGet,
    now: () => state.now,
  });

  assertEquals(response.status, 403);
  assertEquals(state.events[0].status_processamento, "pendente");
});

Deno.test("worker aceita o mesmo celular brasileiro com ou sem nono digito", async () => {
  const state = setup();
  state.profile.whatsapp_numero_autorizado = "5598988153492";
  const snapshot = JSON.parse(state.events[0].dados_posteriores);
  snapshot.chat_phone = "559888153492";
  snapshot.sender_last4 = "3492";
  state.events[0].dados_posteriores = JSON.stringify(snapshot);

  const response = await handleRequest(request(), {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    now: () => state.now,
    runMCP: async (req) => {
      const body = await req.json();
      if (body.operation === "health") return Response.json({ status: "ready" });
      assertEquals(body.operation, "list_agenda");
      return Response.json({
        agenda: [{ id: "a1", titulo: "Gravacao", data: "2026-10-29", hora_inicio: "14:00" }],
        total: 1,
        date: body.date,
      });
    },
    runAI: async () => Response.json({ content: "nao deveria chamar", actions: [] }),
    fetchImpl: async (input, init) => {
      if (String(input).endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-br-ninth-digit" });
      }
      throw new Error("unexpected fetch");
    },
  });

  assertEquals(response.status, 200);
  assertEquals(state.events[0].status_processamento, "processado");
  assertEquals(state.events[0].processado_pelo_agente, true);
  assertEquals(state.sent.length, 1);
  assertEquals(state.sent[0].number, "559888153492");
});

Deno.test("Nex explica o que faz de forma objetiva sem gastar MCP ou IA", async () => {
  const state = setup("Nex, pra que você serve e como funciona?");
  let mcpCalls = 0;
  let aiCalls = 0;

  const response = await handleRequest(request(), {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    now: () => state.now,
    runMCP: async () => {
      mcpCalls += 1;
      throw new Error("MCP não deve ser chamado para apresentação");
    },
    runAI: async () => {
      aiCalls += 1;
      throw new Error("IA não deve ser chamada para apresentação");
    },
    fetchImpl: async (input, init) => {
      if (String(input).endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-introduction" });
      }
      throw new Error("unexpected fetch");
    },
  });

  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.results[0].status, "introduction");
  assertEquals(mcpCalls, 0);
  assertEquals(aiCalls, 0);
  assertEquals(state.sent.length, 1);
  const text = String(state.sent[0].text || "");
  assert(text.includes("Sou o Nex"));
  assert(text.includes("Consulto e opero o Next OS"));
  assert(text.includes("financeiro e contratos"));
  assert(text.includes("ações sensíveis"));
  assert(!text.includes("O que você quer ver primeiro?"));
});

Deno.test("apresentacao do Nex respeita o papel de producao", async () => {
  const state = setup("Nex, como funciona?");
  state.profile.papel = "producao";
  let aiCalls = 0;

  const response = await handleRequest(request(), {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    now: () => state.now,
    runMCP: async () => { throw new Error("MCP não deve ser chamado"); },
    runAI: async () => { aiCalls += 1; throw new Error("IA não deve ser chamada"); },
    fetchImpl: async (input, init) => {
      if (String(input).endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-introduction-production" });
      }
      throw new Error("unexpected fetch");
    },
  });

  assertEquals(response.status, 200);
  assertEquals(aiCalls, 0);
  const text = String(state.sent[0]?.text || "");
  assert(text.includes("tarefas, entregáveis, ciclos e agenda"));
  assert(!text.includes("financeiro e contratos"));
});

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
  const state = setup("Nex, mude a gravação para 16h");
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
      if (String(input).endsWith("/send/menu")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-menu-1" });
      }
      throw new Error("unexpected fetch");
    },
  };

  const first = await handleRequest(request(), common);
  assertEquals(first.status, 200);
  assertEquals(mcpWrites, 0);
  assertEquals(state.commands.length, 1);
  assertEquals(state.commands[0].status, "pending_confirmation");
  assertEquals(state.sent[0].type, "button");
  assertEquals(state.sent[0].choices, ["Confirmar|CONFIRMAR", "Cancelar|CANCELAR"]);
  assert(String(state.sent[0].text).includes("Posso alterar a gravação"));
});


Deno.test("admin pode ensinar aprendizado permanente ao Nex pelo WhatsApp, mas nada grava antes de CONFIRMAR", async () => {
  const state = setup("Nex, aprenda que nossas respostas devem ser curtas, simples e próximas.");
  let manageCalls = 0;
  const response = await handleRequest(request(), {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    now: () => state.now,
    runMCP: async (req: Request) => {
      const body = await req.json();
      if (body.operation === "health") return Response.json({ status: "ready" });
      throw new Error("aprendizado do Nex não deve passar pelo MCP");
    },
    runAI: async (req: Request) => {
      const body = await req.json();
      if (body.operation === "manage_nex_instruction") {
        manageCalls += 1;
        return Response.json({ ok: true, record: { id: "memory-1" } });
      }
      assertEquals(body.operation, "central_operacional");
      assertEquals(body.channel, "whatsapp");
      return Response.json({
        content: "Posso guardar isso como orientação permanente.",
        actions: [{
          operation: "create",
          entity: "NexInstrucao",
          id: "",
          data_json: JSON.stringify({
            titulo: "Tom de atendimento",
            instrucao: "Nossas respostas devem ser curtas, simples e próximas.",
            categoria: "tom",
          }),
          requires_confirmation: true,
          confirm_message: "",
        }],
      });
    },
    fetchImpl: async (input, init) => {
      if (String(input).endsWith("/send/menu")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-learning-menu" });
      }
      throw new Error("unexpected fetch");
    },
  });

  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.results[0].status, "awaiting_confirmation");
  assertEquals(manageCalls, 0);
  assertEquals(state.commands.length, 1);
  const actions = JSON.parse(state.commands[0].actions_json);
  assertEquals(actions[0].entity, "NexInstrucao");
  assertEquals(actions[0].operation, "create");
  assertEquals(state.commands[0].status, "pending_confirmation");
  assertEquals(state.sent[0].choices, ["Confirmar|CONFIRMAR", "Cancelar|CANCELAR"]);
  assert(String(state.sent[0].text).includes("aprendizado permanente do Nex"));
});


Deno.test("WhatsApp não cria aprendizado permanente quando o perfil não é admin", async () => {
  const state = setup("Nex, aprenda que eu posso mudar seu jeito de responder.");
  state.profile.papel = "producao";
  const response = await handleRequest(request(), {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    now: () => state.now,
    runMCP: async (req: Request) => {
      const body = await req.json();
      if (body.operation === "health") return Response.json({ status: "ready" });
      throw new Error("não deveria executar escrita");
    },
    runAI: async () => Response.json({
      content: "Somente administradores podem alterar meu aprendizado permanente.",
      actions: [{
        operation: "create",
        entity: "NexInstrucao",
        data_json: JSON.stringify({
          titulo: "Regra indevida",
          instrucao: "Alterar resposta.",
          categoria: "tom",
        }),
        requires_confirmation: true,
        confirm_message: "Salvar?",
      }],
    }),
    fetchImpl: async (input, init) => {
      if (String(input).endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-non-admin-learning" });
      }
      throw new Error("unexpected fetch");
    },
  });

  assertEquals(response.status, 200);
  assertEquals(state.commands.length, 0);
  assertEquals(state.sent.length, 1);
  assert(String(state.sent[0].text).includes("Somente administradores"));
});

Deno.test("CONFIRMAR no WhatsApp salva aprendizado pelo backend protegido do Nex e não pelo MCP", async () => {
  const state = setup("CONFIRMAR");
  state.commands.push({
    id: "cmd-learning-1",
    empresa_id: "empresa-1",
    usuario_acesso_id: "access-1",
    user_id: "user-1",
    connection_id: "wa-1",
    chat_phone: "5598988887777",
    command_id: "original-learning-command",
    actions_json: JSON.stringify([{
      operation: "create",
      entity: "NexInstrucao",
      id: "",
      data: {
        titulo: "Tom de atendimento",
        instrucao: "Nossas respostas devem ser curtas, simples e próximas.",
        categoria: "tom",
      },
    }]),
    prompt: "aprenda que nossas respostas devem ser curtas",
    status: "pending_confirmation",
    created_at: new Date(state.now.getTime() - 60_000).toISOString(),
    expires_at: new Date(state.now.getTime() + 9 * 60_000).toISOString(),
  });

  const managePayloads: any[] = [];
  let mcpWrites = 0;
  const response = await handleRequest(request(), {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    now: () => state.now,
    runMCP: async (req: Request) => {
      const body = await req.json();
      if (body.operation === "health") return Response.json({ status: "ready" });
      mcpWrites += 1;
      return Response.json({});
    },
    runAI: async (req: Request) => {
      const body = await req.json();
      if (body.operation !== "manage_nex_instruction") {
        throw new Error("CONFIRMAR aprendizado não deve chamar geração de resposta da IA");
      }
      managePayloads.push(body);
      return Response.json({
        ok: true,
        action: "create",
        record: {
          id: "memory-1",
          titulo: "Tom de atendimento",
          instrucao: "Nossas respostas devem ser curtas, simples e próximas.",
          categoria: "tom",
          status: "ativa",
        },
      });
    },
    fetchImpl: async (input, init) => {
      if (String(input).endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-learning-confirm" });
      }
      throw new Error("unexpected fetch");
    },
  });

  assertEquals(response.status, 200);
  assertEquals(mcpWrites, 0);
  assertEquals(managePayloads.length, 1);
  assertEquals(managePayloads[0].operation, "manage_nex_instruction");
  assertEquals(managePayloads[0].action, "create");
  assertEquals(managePayloads[0].data.instrucao, "Nossas respostas devem ser curtas, simples e próximas.");
  assert(String(managePayloads[0].commandId).startsWith("whatsapp-original-learning-command"));
  assertEquals(state.commands[0].status, "executed");
  assert(String(state.sent[0].text).includes("Nex aprendeu esta orientação"));
});

Deno.test("confirmação interativa faz fallback para texto se botão não estiver disponível", async () => {
  const state = setup("Nex, mude a gravação para 16h");
  let menuCalls = 0;
  const response = await handleRequest(request(), {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    now: () => state.now,
    runMCP: async (req: Request) => {
      const body = await req.json();
      if (body.operation === "health") return Response.json({ status: "ready" });
      throw new Error("não deve executar antes de confirmar");
    },
    runAI: async () => Response.json({
      content: "Posso alterar a gravação para 16h.",
      actions: [{
        operation: "update",
        entity: "Agenda",
        id: "a1",
        data_json: JSON.stringify({ hora_inicio: "16:00" }),
        requires_confirmation: true,
        confirm_message: "Confirma alterar a gravação para 16h?",
      }],
    }),
    fetchImpl: async (input, init) => {
      const url = String(input);
      if (url.endsWith("/send/menu")) {
        menuCalls += 1;
        return Response.json({ error: "interactive unavailable" }, { status: 503 });
      }
      if (url.endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-fallback" });
      }
      throw new Error("unexpected fetch");
    },
  });

  assertEquals(response.status, 200);
  assertEquals(state.commands.length, 1);
  assertEquals(menuCalls, 1);
  assertEquals(state.sent.length, 1);
  assert(String(state.sent[0].text).includes("CONFIRMAR"));
  assert(String(state.sent[0].text).includes("CANCELAR"));
});

Deno.test("WhatsApp preserva repeat e pede confirmação antes de criar recorrência", async () => {
  const state = setup("Nex, repete a tarefa toda segunda até dezembro");
  let mcpWrites = 0;
  const response = await handleRequest(request(), {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    now: () => state.now,
    runMCP: async (req: Request) => {
      const body = await req.json();
      if (body.operation === "health") return Response.json({ status: "ready" });
      mcpWrites += 1;
      return Response.json({});
    },
    runAI: async () => Response.json({
      content: "Preparei a recorrência semanal.",
      actions: [{
        operation: "repeat",
        entity: "Tarefa",
        id: "task-source-1",
        data_json: JSON.stringify({
          frequency: "weekly",
          interval: 1,
          weekdays: [1],
          start_date: "2026-11-02",
          end_date: "2026-12-28",
        }),
        requires_confirmation: true,
        confirm_message: "Confirma repetir esta tarefa toda segunda até 28/12/2026?",
      }],
    }),
    fetchImpl: async (input, init) => {
      if (String(input).endsWith("/send/menu")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-repeat-menu" });
      }
      throw new Error("unexpected fetch");
    },
  });

  assertEquals(response.status, 200);
  assertEquals(mcpWrites, 0);
  assertEquals(state.commands.length, 1);
  const actions = JSON.parse(state.commands[0].actions_json);
  assertEquals(actions[0].operation, "repeat");
  assertEquals(actions[0].entity, "Tarefa");
  assertEquals(actions[0].id, "task-source-1");
  assertEquals(state.commands[0].status, "pending_confirmation");
  assert(String(state.sent[0].text).includes("Confirma repetir"));
});

Deno.test("CONFIRMAR recorrência envia repeat sensível pelo mesmo gateway MCP", async () => {
  const state = setup("CONFIRMAR");
  state.commands.push({
    id: "cmd-repeat-1",
    empresa_id: "empresa-1",
    usuario_acesso_id: "access-1",
    user_id: "user-1",
    connection_id: "wa-1",
    chat_phone: "5598988887777",
    command_id: "original-repeat-command",
    actions_json: JSON.stringify([{
      operation: "repeat",
      entity: "Tarefa",
      id: "task-source-1",
      data: {
        frequency: "weekly",
        interval: 1,
        weekdays: [1],
        start_date: "2026-11-02",
        end_date: "2026-12-28",
      },
    }]),
    prompt: "repete a tarefa toda segunda",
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
      return Response.json({ records: [{ id: "task-2" }], summary: { created: 1 }, auditRecorded: true });
    },
    runAI: async () => Response.json({ content: "", actions: [] }),
    fetchImpl: async (input, init) => {
      if (String(input).endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-repeat-confirm" });
      }
      throw new Error("unexpected fetch");
    },
  });

  assertEquals(response.status, 200);
  assertEquals(writes.length, 1);
  assertEquals(writes[0].mode, "sensitive");
  assertEquals(writes[0].resource, "Tarefa");
  assertEquals(writes[0].action, "repeat");
  assertEquals(writes[0].confirmed, true);
  assertEquals(state.commands[0].status, "executed");
  assert(String(state.sent[0].text).includes("repetido em série"));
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

Deno.test("audio do WhatsApp e transcrito e segue o mesmo MCP de texto", async () => {
  const state = setup("");
  const snapshot = JSON.parse(state.events[0].dados_posteriores);
  Object.assign(snapshot, {
    message_id: "wamid-audio",
    message_type: "AudioMessage",
    media_type: "audio",
    media_mimetype: "audio/ogg",
    has_media: true,
    message_text: "",
  });
  state.events[0].dados_posteriores = JSON.stringify(snapshot);

  const response = await handleRequest(request(), {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    transcribeAudio: async () => "Nex, qual minha agenda amanhã?",
    now: () => state.now,
    runMCP: async (req) => {
      const body = await req.json();
      if (body.operation === "health") return Response.json({ status: "ready" });
      assertEquals(body.operation, "list_agenda");
      assertEquals(body.date, "2026-10-29");
      return Response.json({
        agenda: [{ id: "a1", titulo: "Reunião", data: "2026-10-29", hora_inicio: "09:00" }],
        total: 1,
        date: body.date,
      });
    },
    fetchImpl: async (input, init) => {
      const url = String(input);
      if (url.endsWith("/message/download")) {
        const body = JSON.parse(String(init?.body || "{}"));
        assertEquals(body.id, "wamid-audio");
        return Response.json({ fileURL: "https://cdn.test/audio.mp3", mimetype: "audio/mpeg" });
      }
      if (url === "https://cdn.test/audio.mp3") return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "audio/mpeg" } });
      if (url.endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-audio" });
      }
      throw new Error(`unexpected fetch ${url}`);
    },
  });

  assertEquals(response.status, 200);
  assertEquals(state.events[0].status_processamento, "processado");
  assertEquals(state.sent.length, 1);
  assert(String(state.sent[0].text).includes("Reunião"));
});

Deno.test("foto de conta gera proposta Financeiro privada e nunca escreve antes de CONFIRMAR", async () => {
  const state = setup("Nex, lança como conta a pagar");
  const snapshot = JSON.parse(state.events[0].dados_posteriores);
  Object.assign(snapshot, {
    message_id: "wamid-image",
    message_type: "ImageMessage",
    media_type: "image",
    media_mimetype: "image/jpeg",
    media_filename: "energia.jpg",
    has_media: true,
  });
  state.events[0].dados_posteriores = JSON.stringify(snapshot);
  let mcpWrites = 0;

  const response = await handleRequest(request(), {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    uploadPrivateFile: async (file) => {
      assertEquals(file.name, "energia.jpg");
      return { file_uri: "private/empresa-1/energia.jpg" };
    },
    createSignedFileUrl: async (uri, expires) => {
      assertEquals(uri, "private/empresa-1/energia.jpg");
      assertEquals(expires, 900);
      return { signed_url: "https://signed.test/energia" };
    },
    extractUploadedFile: async (url) => {
      assertEquals(url, "https://signed.test/energia");
      return {
        document_type: "bill",
        vendor_name: "Companhia de Energia",
        amount: 350.5,
        document_date: "2026-10-25",
        due_date: "2026-11-05",
        payment_date: "",
        payment_method: "boleto",
        is_paid: false,
        description: "Conta de energia",
        category: "Energia",
        reference_number: "12345",
        confidence: 0.97,
      };
    },
    now: () => state.now,
    runMCP: async (req) => {
      const body = await req.json();
      if (body.operation === "health") return Response.json({ status: "ready" });
      mcpWrites += 1;
      return Response.json({ record: { id: "should-not-happen" } });
    },
    fetchImpl: async (input, init) => {
      const url = String(input);
      if (url.endsWith("/message/download")) return Response.json({ fileURL: "https://cdn.test/energia.jpg", mimetype: "image/jpeg" });
      if (url === "https://cdn.test/energia.jpg") return new Response(new Uint8Array([9, 8, 7]), { status: 200 });
      if (url.endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-doc" });
      }
      throw new Error(`unexpected fetch ${url}`);
    },
  });

  assertEquals(response.status, 200);
  assertEquals(mcpWrites, 0);
  assertEquals(state.commands.length, 1);
  const actions = JSON.parse(state.commands[0].actions_json);
  assertEquals(actions[0].entity, "Financeiro");
  assertEquals(actions[0].operation, "create");
  assertEquals(actions[0].data.natureza, "conta_pagar");
  assertEquals(actions[0].data.status_pagamento, "pendente");
  assertEquals(actions[0].data.total_previsto, 350.5);
  assertEquals(actions[0].data.comprovante_url, "base44-private:private/empresa-1/energia.jpg");
  assert(String(state.sent[0].text).includes("CONFIRMAR"));
});

Deno.test("comprovante Pix recebido da Top Fit propõe baixa parcial em contas a receber", async () => {
  const state = setup("Nex, dar baixa nesse recebimento da Top Fit Academia");
  const snapshot = JSON.parse(state.events[0].dados_posteriores);
  Object.assign(snapshot, {
    message_id: "wamid-receipt-topfit",
    message_type: "DocumentMessage",
    media_type: "document",
    media_mimetype: "application/pdf",
    media_filename: "pix-topfit.pdf",
    has_media: true,
  });
  state.events[0].dados_posteriores = JSON.stringify(snapshot);
  const mcpCalls: any[] = [];

  const response = await handleRequest(request(), {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    uploadPrivateFile: async () => ({ file_uri: "private/empresa-1/pix-topfit.pdf" }),
    createSignedFileUrl: async () => ({ signed_url: "https://signed.test/topfit" }),
    extractUploadedFile: async () => ({
      document_type: "payment_proof",
      vendor_name: "",
      counterparty_name: "Top Fit Academia",
      transaction_direction: "received",
      amount: 195,
      document_date: "2026-10-28",
      due_date: "",
      payment_date: "2026-10-28",
      payment_method: "pix",
      is_paid: true,
      description: "Pix recebido",
      category: "Recebimento",
      reference_number: "PIX-TOPFIT-001",
      confidence: 0.99,
    }),
    now: () => state.now,
    runMCP: async (req) => {
      const body = await req.json();
      mcpCalls.push(body);
      if (body.operation === "health") return Response.json({ status: "ready" });
      if (body.operation === "find_open_financial") {
        assertEquals(body.direction, "receber");
        assertEquals(body.client_query, "Top Fit Academia");
        assertEquals(body.amount, 195);
        return Response.json({
          candidates: [{
            id: "fin-topfit-390",
            cliente_id: "cliente-topfit",
            cliente_nome: "Top Fit Academia",
            registro_financeiro: "Mensalidade Top Fit",
            natureza: "conta_receber",
            status_pagamento: "pendente",
            data_vencimento: "2026-10-30",
            total_previsto: 390,
            total_baixado: 0,
            saldo_aberto: 390,
            amount_match: false,
          }],
          total: 1,
        });
      }
      throw new Error("nenhuma baixa pode ocorrer antes de CONFIRMAR");
    },
    fetchImpl: async (input, init) => {
      const url = String(input);
      if (url.endsWith("/message/download")) return Response.json({ fileURL: "https://cdn.test/pix-topfit.pdf", mimetype: "application/pdf" });
      if (url === "https://cdn.test/pix-topfit.pdf") return new Response(new Uint8Array([1, 1, 2, 3]), { status: 200 });
      if (url.endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-topfit" });
      }
      throw new Error(`unexpected fetch ${url}`);
    },
  });

  assertEquals(response.status, 200);
  assertEquals(state.commands.length, 1);
  const actions = JSON.parse(state.commands[0].actions_json);
  assertEquals(actions[0].operation, "settle");
  assertEquals(actions[0].entity, "Financeiro");
  assertEquals(actions[0].id, "fin-topfit-390");
  assertEquals(actions[0].data.valor, 195);
  assertEquals(actions[0].data.metodo_pagamento, "pix");
  assertEquals(actions[0].data.comprovante_url, "base44-private:private/empresa-1/pix-topfit.pdf");
  assert(String(state.sent[0].text).includes("Saldo atual R$"));
  assert(String(state.sent[0].text).includes("195,00"));
  assert(String(state.sent[0].text).includes("CONFIRMAR"));
  assertEquals(mcpCalls.filter((call) => call.mode).length, 0);
});

Deno.test("comprovante Pix ambiguo lembra o arquivo e opcao 1 resolve a conta sem relançar mídia", async () => {
  const state = setup("Nex, recebi esse Pix da Top Fit");
  const snapshot = JSON.parse(state.events[0].dados_posteriores);
  Object.assign(snapshot, {
    message_id: "wamid-receipt-ambiguous",
    message_type: "ImageMessage",
    media_type: "image",
    media_mimetype: "image/jpeg",
    media_filename: "pix.jpg",
    has_media: true,
  });
  state.events[0].dados_posteriores = JSON.stringify(snapshot);
  let writes = 0;

  const deps = {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    uploadPrivateFile: async () => ({ file_uri: "private/empresa-1/pix.jpg" }),
    createSignedFileUrl: async () => ({ signed_url: "https://signed.test/pix" }),
    extractUploadedFile: async () => ({
      document_type: "payment_proof",
      vendor_name: "",
      counterparty_name: "Top Fit Academia",
      transaction_direction: "received",
      amount: 195,
      document_date: "2026-10-28",
      due_date: "",
      payment_date: "2026-10-28",
      payment_method: "pix",
      is_paid: true,
      description: "Pix recebido",
      category: "Recebimento",
      reference_number: "PIX-AMB",
      confidence: 0.99,
    }),
    now: () => state.now,
    runMCP: async (req: Request) => {
      const body = await req.json();
      if (body.operation === "health") return Response.json({ status: "ready" });
      if (body.operation === "find_open_financial") {
        return Response.json({
          candidates: [
            { id: "fin-a", cliente_nome: "Top Fit Academia", data_vencimento: "2026-10-30", saldo_aberto: 390, total_previsto: 390, amount_match: false },
            { id: "fin-b", cliente_nome: "Top Fit Academia", data_vencimento: "2026-11-15", saldo_aberto: 390, total_previsto: 390, amount_match: false },
          ],
          total: 2,
        });
      }
      writes += 1;
      throw new Error("não deve escrever antes de CONFIRMAR");
    },
    fetchImpl: async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/message/download")) return Response.json({ fileURL: "https://cdn.test/pix.jpg", mimetype: "image/jpeg" });
      if (url === "https://cdn.test/pix.jpg") return new Response(new Uint8Array([1, 2]), { status: 200 });
      if (url.endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-amb" });
      }
      throw new Error(`unexpected fetch ${url}`);
    },
  };

  const first = await handleRequest(request(), deps);
  assertEquals(first.status, 200);
  assertEquals(state.commands.length, 1);
  const clarification = JSON.parse(state.commands[0].actions_json)[0];
  assertEquals(clarification.kind, "financial_clarification");
  assertEquals(clarification.file_uri, "private/empresa-1/pix.jpg");
  assertEquals(clarification.candidates.length, 2);
  assert(String(state.sent[0].text).includes("mais de uma conta aberta"));
  assert(String(state.sent[0].text).includes("30/10/2026"));
  assert(String(state.sent[0].text).includes("15/11/2026"));

  state.events.push({
    id: "event-2",
    empresa_id: "empresa-1",
    entidade: "WhatsAppWebhook",
    status_processamento: "pendente",
    correlation_id: "wamid-choice-1",
    data_evento: state.now.toISOString(),
    dados_posteriores: JSON.stringify({
      authorized_profile_id: state.profile.id,
      authorized_user_id: state.profile.user_id,
      connection_id: state.connection.id,
      chat_phone: "5598988887777",
      sender_last4: "7777",
      message_type: "text",
      message_text: "1",
      has_media: false,
    }),
  });

  const second = await handleRequest(request(), deps);
  assertEquals(second.status, 200);
  const actions = JSON.parse(state.commands[0].actions_json);
  assertEquals(actions[0].operation, "settle");
  assertEquals(actions[0].id, "fin-a");
  assertEquals(actions[0].data.valor, 195);
  assertEquals(actions[0].data.comprovante_url, "base44-private:private/empresa-1/pix.jpg");
  assert(String(state.sent[1].text).includes("CONFIRMAR"));
  assertEquals(writes, 0);
});

Deno.test("comprovante sem direção pergunta e resposta identifica recebimento sem reenviar arquivo", async () => {
  const state = setup("Nex, dá baixa nesse Pix");
  const snapshot = JSON.parse(state.events[0].dados_posteriores);
  Object.assign(snapshot, {
    message_id: "wamid-direction",
    message_type: "ImageMessage",
    media_type: "image",
    media_mimetype: "image/jpeg",
    media_filename: "pix-direction.jpg",
    has_media: true,
  });
  state.events[0].dados_posteriores = JSON.stringify(snapshot);

  const deps = {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    uploadPrivateFile: async () => ({ file_uri: "private/empresa-1/pix-direction.jpg" }),
    createSignedFileUrl: async () => ({ signed_url: "https://signed.test/pix-direction" }),
    extractUploadedFile: async () => ({
      document_type: "payment_proof",
      vendor_name: "",
      counterparty_name: "Top Fit Academia",
      transaction_direction: "unknown",
      amount: 195,
      document_date: "2026-10-28",
      due_date: "",
      payment_date: "2026-10-28",
      payment_method: "pix",
      is_paid: true,
      description: "Comprovante Pix",
      category: "",
      reference_number: "PIX-DIR",
      confidence: 0.92,
    }),
    now: () => state.now,
    runMCP: async (req: Request) => {
      const body = await req.json();
      if (body.operation === "health") return Response.json({ status: "ready" });
      if (body.operation === "find_open_financial") {
        assertEquals(body.direction, "receber");
        return Response.json({
          candidates: [{
            id: "fin-topfit-direction",
            cliente_nome: "Top Fit Academia",
            data_vencimento: "2026-10-30",
            saldo_aberto: 390,
            total_previsto: 390,
            amount_match: false,
          }],
          total: 1,
        });
      }
      throw new Error("não deve escrever antes de CONFIRMAR");
    },
    fetchImpl: async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/message/download")) return Response.json({ fileURL: "https://cdn.test/pix-direction.jpg", mimetype: "image/jpeg" });
      if (url === "https://cdn.test/pix-direction.jpg") return new Response(new Uint8Array([4, 5]), { status: 200 });
      if (url.endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-direction" });
      }
      throw new Error(`unexpected fetch ${url}`);
    },
  };

  const first = await handleRequest(request(), deps);
  assertEquals(first.status, 200);
  assertEquals(state.commands.length, 1);
  assertEquals(JSON.parse(state.commands[0].actions_json)[0].kind, "financial_clarification");
  assert(String(state.sent[0].text).includes("dinheiro recebido"));

  state.events.push({
    id: "event-direction-2",
    empresa_id: "empresa-1",
    entidade: "WhatsAppWebhook",
    status_processamento: "pendente",
    correlation_id: "wamid-direction-answer",
    data_evento: state.now.toISOString(),
    dados_posteriores: JSON.stringify({
      authorized_profile_id: state.profile.id,
      authorized_user_id: state.profile.user_id,
      connection_id: state.connection.id,
      chat_phone: "5598988887777",
      sender_last4: "7777",
      message_type: "text",
      message_text: "é recebimento da Top Fit Academia",
      has_media: false,
    }),
  });

  const second = await handleRequest(request(), deps);
  assertEquals(second.status, 200);
  const actions = JSON.parse(state.commands[0].actions_json);
  assertEquals(actions[0].operation, "settle");
  assertEquals(actions[0].id, "fin-topfit-direction");
  assertEquals(actions[0].data.valor, 195);
  assertEquals(actions[0].data.comprovante_url, "base44-private:private/empresa-1/pix-direction.jpg");
  assert(String(state.sent[1].text).includes("CONFIRMAR"));
});

Deno.test("CONFIRMAR de lançamento financeiro usa MCP sensível com confirmação explícita", async () => {
  const state = setup("CONFIRMAR");
  state.commands.push({
    id: "cmd-finance",
    empresa_id: "empresa-1",
    usuario_acesso_id: "access-1",
    user_id: "user-1",
    connection_id: "wa-1",
    chat_phone: "5598988887777",
    command_id: "finance-command",
    actions_json: JSON.stringify([{
      operation: "create",
      entity: "Financeiro",
      id: "",
      data: {
        registro_financeiro: "Conta a pagar | Fornecedor",
        tipo_movimento: "saida",
        natureza: "conta_pagar",
        origem_lancamento: "manual",
        categoria: "Despesa",
        favorecido: "Fornecedor",
        descricao: "Material",
        data_vencimento: "2026-11-05",
        status_pagamento: "pendente",
        total_previsto: 250,
        saldo_aberto: 250,
        comprovante_url: "base44-private:private/empresa-1/doc.pdf",
        chave_idempotencia: "whatsapp:document:wamid-finance",
      },
    }]),
    prompt: "lance a conta",
    status: "pending_confirmation",
    created_at: new Date(state.now.getTime() - 30_000).toISOString(),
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
      return Response.json({ record: { id: "fin-created" }, auditRecorded: true });
    },
    runAI: async () => Response.json({ content: "", actions: [] }),
    fetchImpl: async (input, init) => {
      if (String(input).endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-finance" });
      }
      throw new Error("unexpected fetch");
    },
  });

  assertEquals(response.status, 200);
  assertEquals(writes.length, 1);
  assertEquals(writes[0].mode, "sensitive");
  assertEquals(writes[0].resource, "Financeiro");
  assertEquals(writes[0].action, "create");
  assertEquals(writes[0].confirmed, true);
  assertEquals(state.commands[0].status, "executed");
});

Deno.test("audio pode propor baixa de recebimento em conta existente", async () => {
  const state = setup("");
  const snapshot = JSON.parse(state.events[0].dados_posteriores);
  Object.assign(snapshot, {
    message_id: "wamid-audio-receipt",
    message_type: "AudioMessage",
    media_type: "audio",
    media_mimetype: "audio/ogg",
    has_media: true,
    message_text: "",
  });
  state.events[0].dados_posteriores = JSON.stringify(snapshot);

  const response = await handleRequest(request(), {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    transcribeAudio: async () => "Nex, recebi 195 reais da Top Fit Academia via Pix. Dá baixa na conta a receber.",
    now: () => state.now,
    runMCP: async (req) => {
      const body = await req.json();
      if (body.operation === "health") return Response.json({ status: "ready" });
      throw new Error("a baixa não deve executar antes de CONFIRMAR");
    },
    runAI: async () => Response.json({
      content: "Encontrei a conta da Top Fit com saldo de R$ 390,00.",
      actions: [{
        operation: "settle",
        entity: "Financeiro",
        id: "fin-topfit-390",
        data_json: JSON.stringify({
          valor: 195,
          data_pagamento: "2026-10-28",
          metodo_pagamento: "pix",
          comprovante_url: "",
        }),
        requires_confirmation: true,
        confirm_message: "Confirma dar baixa de R$ 195,00 da Top Fit? O saldo ficará em R$ 195,00.",
      }],
    }),
    fetchImpl: async (input, init) => {
      const url = String(input);
      if (url.endsWith("/message/download")) return Response.json({ fileURL: "https://cdn.test/audio-receipt.mp3", mimetype: "audio/mpeg" });
      if (url === "https://cdn.test/audio-receipt.mp3") return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
      if (url.endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-audio-receipt" });
      }
      throw new Error(`unexpected fetch ${url}`);
    },
  });

  assertEquals(response.status, 200);
  assertEquals(state.commands.length, 1);
  const actions = JSON.parse(state.commands[0].actions_json);
  assertEquals(actions[0].operation, "settle");
  assertEquals(actions[0].entity, "Financeiro");
  assertEquals(actions[0].id, "fin-topfit-390");
  assertEquals(actions[0].data.valor, 195);
  assert(String(state.sent[0].text).includes("CONFIRMAR"));
});

Deno.test("CONFIRMAR de baixa financeira usa MCP sensível settle", async () => {
  const state = setup("CONFIRMAR");
  state.commands.push({
    id: "cmd-settle",
    empresa_id: "empresa-1",
    usuario_acesso_id: "access-1",
    user_id: "user-1",
    connection_id: "wa-1",
    chat_phone: "5598988887777",
    command_id: "settle-topfit",
    actions_json: JSON.stringify([{
      operation: "settle",
      entity: "Financeiro",
      id: "fin-topfit-390",
      data: {
        valor: 195,
        data_pagamento: "2026-10-28",
        metodo_pagamento: "pix",
        comprovante_url: "base44-private:private/empresa-1/pix-topfit.pdf",
      },
    }]),
    prompt: "dar baixa Top Fit",
    status: "pending_confirmation",
    created_at: new Date(state.now.getTime() - 30_000).toISOString(),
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
      return Response.json({
        record: { id: "fin-topfit-390", status_pagamento: "parcial", saldo_aberto: 195 },
        settlement: { id: "cash-entry", natureza: "entrada_avulsa", total_previsto: 195 },
        auditRecorded: true,
      });
    },
    runAI: async () => Response.json({ content: "", actions: [] }),
    fetchImpl: async (input, init) => {
      if (String(input).endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-settle" });
      }
      throw new Error("unexpected fetch");
    },
  });

  assertEquals(response.status, 200);
  assertEquals(writes.length, 1);
  assertEquals(writes[0].mode, "sensitive");
  assertEquals(writes[0].resource, "Financeiro");
  assertEquals(writes[0].action, "settle");
  assertEquals(writes[0].id, "fin-topfit-390");
  assertEquals(writes[0].data.valor, 195);
  assertEquals(writes[0].confirmed, true);
  assertEquals(state.commands[0].status, "executed");
  assert(String(state.sent[0].text).includes("baixado"));
});

Deno.test("resposta para WhatsApp converte Markdown em leitura mobile e envia digitando", async () => {
  const state = setup("Nex, traz pra mim o relatorio de tarefas pendentes");
  const presences: any[] = [];

  const response = await handleRequest(request(), {
    createClient: state.createClient,
    envGet: state.envGet,
    decryptToken: async () => "instance-token",
    now: () => state.now,
    runMCP: async (req) => {
      const body = await req.json();
      if (body.operation === "health") return Response.json({ status: "ready" });
      throw new Error("consulta específica deve ser feita pelo agente central neste teste");
    },
    runAI: async (req) => {
      const payload = await req.json();
      const prompt = String(payload?.messages?.[0]?.content || "");
      assert(prompt.includes("título principal com 1 emoji + *negrito*"));
      assert(prompt.includes("Não coloque emoji em cada bullet"));
      assert(prompt.includes("Separe as seções com uma linha em branco"));
      return Response.json({
      content: [
        "## Relatório de tarefas",
        "",
        "Todas vencem em **31/10/2026**.",
        "",
        "| Cliente | Tarefa | Status | Prioridade | Responsável | Prazo |",
        "|---|---|---|---|---|---|",
        "| Gilielton Sousa Silva | Ajustar Câmera do iPhone | Pendente | Alta | João Franco | 31/10/2026 |",
        "| Dágilla Lopes | Agendar publicações | Em andamento | Alta | Jacob Moraes | 31/10/2026 |",
        "",
        "## Resumo rápido",
        "",
        "| Indicador | Total |",
        "|---|---:|",
        "| Tarefas pendentes/em andamento | 2 |",
        "| Prioridade alta | 2 |",
      ].join("\n"),
      actions: [],
    });
    },
    fetchImpl: async (input, init) => {
      const url = String(input);
      if (url.endsWith("/message/presence")) {
        presences.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ ok: true });
      }
      if (url.endsWith("/send/text")) {
        state.sent.push(JSON.parse(String(init?.body || "{}")));
        return Response.json({ messageid: "reply-formatted" });
      }
      throw new Error(`unexpected fetch ${url}`);
    },
  });

  assertEquals(response.status, 200);
  await Promise.resolve();
  assert(presences.length >= 1);
  assertEquals(presences[0].presence, "composing");
  assertEquals(presences[0].delay, 6500);
  assert(state.sent.length >= 1 && state.sent.length <= 4);
  for (const sent of state.sent) {
    assert(Number(sent.delay) >= 450);
    assert(Number(sent.delay) <= 1200);
    assert(String(sent.text).length <= 1200);
  }
  const combined = state.sent.map((item) => String(item.text || "")).join("\n");
  assert(!combined.includes("##"));
  assert(!combined.includes("**"));
  assert(!combined.includes("|---"));
  assert(!combined.includes("| Cliente |"));
  assert(combined.includes("*Relatório de tarefas*"));
  assert(combined.includes("*1. Gilielton Sousa Silva — Ajustar Câmera do iPhone*"));
  assert(combined.includes("• Status: Pendente"));
  assert(combined.includes("• *Tarefas pendentes/em andamento:* 2"));
});

Deno.test("Nex divide resposta longa em no máximo quatro mensagens legíveis", () => {
  const long = [
    "📌 *Prioridades*",
    ...Array.from({ length: 24 }, (_, index) => `• Item ${index + 1} com detalhes operacionais suficientes para ocupar espaço na mensagem.`),
  ].join("\n");
  const parts = splitWhatsAppReply(long, 500, 4);
  assert(parts.length >= 2 && parts.length <= 4);
  for (const part of parts) assert(part.length <= 500);
  assert(parts[0].includes("*Prioridades*"));
});
