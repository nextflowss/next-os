import { handleRequest } from "../../base44/functions/manageWhatsAppConnection/handler.ts";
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

function setup(options: { platform?: boolean; legacy?: boolean } = {}) {
  const company = {
    id: options.platform === false ? "tenant-b" : "empresa-next",
    nome: options.platform === false ? "Empresa B" : "Next",
    status: "ativa",
    plano: "business",
    is_plataforma: options.platform !== false,
    arquivado: false,
  };
  const rows: any[] = [];
  const entities = withAccessEntities({
    Empresa: {
      get: async (id: string) => id === company.id ? company : null,
      filter: async (query: Record<string, unknown>) => query.is_plataforma === true && company.is_plataforma ? [company] : [],
      list: async () => [company],
    },
    WhatsAppConnection: {
      filter: async (query: Record<string, unknown>) => rows.filter((row) => Object.entries(query).every(([key, value]) => row[key] === value)),
      create: async (data: Record<string, unknown>) => {
        const row = { id: `wa-${rows.length + 1}`, ...data };
        rows.push(row);
        return row;
      },
      update: async (id: string, patch: Record<string, unknown>) => {
        const row = rows.find((item) => item.id === id);
        Object.assign(row, patch);
        return row;
      },
    },
  }, user, "admin", { empresa_id: company.id });

  const envGet = (name: string) => {
    if (name === "NEXTOS_UAZAPI_BASE_URL") return "https://next-os.uazapi.com";
    if (name === "NEXTOS_WHATSAPP_TOKEN_KEY") return "encryption-secret-for-tests";
    if (name === "NEXTOS_UAZAPI_ADMIN_TOKEN") return "admin-secret";
    if (name === "NEXTOS_UAZAPI_INSTANCE_TOKEN" && options.legacy) return "legacy-instance-token";
    return undefined;
  };

  return {
    company,
    rows,
    entities,
    deps: {
      createClient: () => ({
        auth: { me: async () => user },
        asServiceRole: { entities },
        cleanup: () => undefined,
      }) as any,
      envGet,
      now: () => new Date("2026-10-28T18:00:00.000Z"),
    },
  };
}

function request(operation: string, extra: Record<string, unknown> = {}) {
  return new Request("https://next.test/api/apps/app/functions/manageWhatsAppConnection", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation, ...extra }),
  });
}

async function json(response: Response) {
  return { status: response.status, body: await response.json() as Record<string, any> };
}

Deno.test("migra a instância legada da Next para conexão multi-tenant criptografada", async () => {
  const state = setup({ platform: true, legacy: true });
  const response = await json(await handleRequest(request("status"), {
    ...state.deps,
    fetchImpl: async (input, init) => {
      assertEquals(String(input), "https://next-os.uazapi.com/instance/status");
      assertEquals(new Headers(init?.headers).get("token"), "legacy-instance-token");
      return Response.json({ owner: "5598999912345", instance: { name: "nextos-next", status: "connected" } });
    },
  }));
  assertEquals(response.status, 200);
  assertEquals(response.body.connection.connected, true);
  assertEquals(response.body.connection.instanceName, "nextos-next");
  assertEquals(response.body.connection.numberLast4, "2345");
  assertEquals(state.rows.length, 1);
  assert(state.rows[0].token_ciphertext && state.rows[0].token_ciphertext !== "legacy-instance-token");
  assert(state.rows[0].token_iv);
  assert(!JSON.stringify(response.body).includes("legacy-instance-token"));
});

Deno.test("provisiona uma instância nova para o tenant e configura webhook global fixo", async () => {
  const state = setup({ platform: false });
  const calls: Array<{ url: string; headers: Headers; body: any }> = [];
  const response = await json(await handleRequest(request("provision"), {
    ...state.deps,
    fetchImpl: async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      calls.push({ url, headers, body });
      if (url.endsWith("/instance/create")) {
        return Response.json({ token: "tenant-instance-token", id: "instance-b", name: "nextos-tenantb" });
      }
      if (url.endsWith("/globalwebhook")) return Response.json({ ok: true });
      throw new Error(`unexpected URL ${url}`);
    },
  }));
  assertEquals(response.status, 200);
  assertEquals(response.body.connection.instanceName, "nextos-tenantb");
  assertEquals(state.rows.length, 1);
  assert(state.rows[0].token_ciphertext !== "tenant-instance-token");
  const createCall = calls.find((item) => item.url.endsWith("/instance/create"));
  assertEquals(createCall?.headers.get("admintoken"), "admin-secret");
  const webhookCall = calls.find((item) => item.url.endsWith("/globalwebhook"));
  assertEquals(webhookCall?.headers.get("admintoken"), "admin-secret");
  assertEquals(webhookCall?.body.events, ["messages", "messages_update", "connection"]);
  assertEquals(webhookCall?.body.excludeMessages, ["wasSentByApi", "isGroupYes"]);
  assert(String(webhookCall?.body.url).endsWith("/sendNextOSWhatsApp"));
  assert(!JSON.stringify(response.body).includes("tenant-instance-token"));
});

Deno.test("hook da conexão conectada ressincroniza webhook sem filtrar fromMe", async () => {
  const state = setup({ platform: false });
  const calls: Array<{ url: string; headers: Headers; body: any }> = [];
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    calls.push({ url, headers, body });
    if (url.endsWith("/instance/create")) {
      return Response.json({ token: "tenant-instance-token", id: "instance-b", name: "nextos-tenantb" });
    }
    if (url.endsWith("/globalwebhook")) return Response.json({ ok: true });
    if (url.endsWith("/webhook")) return Response.json({ ok: true });
    throw new Error(`unexpected URL ${url}`);
  };

  const provisioned = await json(await handleRequest(request("provision"), { ...state.deps, fetchImpl }));
  assertEquals(provisioned.status, 200);
  state.rows[0].status = "connected";
  state.rows[0].numero_conectado = "559891733625";

  calls.length = 0;
  const automationRequest = new Request("https://next.test/api/apps/app/functions/manageWhatsAppConnection", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      event: {
        type: "update",
        entity_name: "WhatsAppConnection",
        entity_id: state.rows[0].id,
      },
      data: state.rows[0],
      old_data: { ...state.rows[0], status: "connecting" },
      payload_too_large: false,
    }),
  });
  const synced = await json(await handleRequest(automationRequest, { ...state.deps, fetchImpl }));

  assertEquals(synced.status, 200);
  assertEquals(synced.body.synced, true);
  assertEquals(synced.body.scope, "global");

  const globalCall = calls.find((item) => item.url.endsWith("/globalwebhook"));
  assert(globalCall);
  assertEquals(globalCall.headers.get("admintoken"), "admin-secret");
  assertEquals(globalCall.body.events, ["messages", "messages_update", "connection"]);
  assertEquals(globalCall.body.excludeMessages, ["wasSentByApi", "isGroupYes"]);
  assert(!globalCall.body.excludeMessages.includes("fromMeYes"));
  assert(String(globalCall.body.url).endsWith("/sendNextOSWhatsApp"));

  const instanceCall = calls.find((item) => item.url.endsWith("/webhook"));
  assert(instanceCall);
  assertEquals(instanceCall.headers.get("token"), "tenant-instance-token");
  assertEquals(instanceCall.body.enabled, false);
  assertEquals(instanceCall.body.excludeMessages, ["wasSentByApi", "isGroupYes"]);
});

Deno.test("recupera QR Code gerado depois pelo status da instância", async () => {
  const state = setup({ platform: false });
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/instance/create")) {
      return Response.json({ token: "tenant-instance-token", id: "instance-b", name: "nextos-tenantb" });
    }
    if (url.endsWith("/globalwebhook")) return Response.json({ ok: true });
    if (url.endsWith("/instance/connect")) {
      return Response.json({ request_id: "req-qr", status: "connecting" });
    }
    if (url.endsWith("/instance/status")) {
      assertEquals(new Headers(init?.headers).get("token"), "tenant-instance-token");
      return Response.json({
        status: { connected: false, loggedIn: false, jid: null },
        instance: {
          name: "nextos-tenantb",
          status: "connecting",
          qrcode: { base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" },
        },
      });
    }
    throw new Error(`unexpected URL ${url}`);
  };

  const provisioned = await json(await handleRequest(request("provision"), { ...state.deps, fetchImpl }));
  assertEquals(provisioned.status, 200);
  const started = await json(await handleRequest(request("start_connect", { mode: "qr" }), { ...state.deps, fetchImpl }));
  assertEquals(started.status, 200);
  assertEquals(started.body.pairing.qrCode, "");

  const refreshed = await json(await handleRequest(request("refresh_status"), { ...state.deps, fetchImpl }));
  assertEquals(refreshed.status, 200);
  assertEquals(refreshed.body.connection.status, "connecting");
  assertEquals(refreshed.body.pairing.qrCode, "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB");
});

Deno.test("desconecta a instância e exige novo pareamento para voltar", async () => {
  const state = setup({ platform: false });
  let disconnectToken = "";
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    if (url.endsWith("/instance/create")) {
      return Response.json({ token: "tenant-instance-token", id: "instance-b", name: "nextos-tenantb" });
    }
    if (url.endsWith("/globalwebhook")) return Response.json({ ok: true });
    if (url.endsWith("/instance/disconnect")) {
      disconnectToken = headers.get("token") || "";
      return Response.json({ response: "Disconnected", instance: { status: "disconnected" } });
    }
    throw new Error(`unexpected URL ${url}`);
  };

  const provisioned = await json(await handleRequest(request("provision"), { ...state.deps, fetchImpl }));
  assertEquals(provisioned.status, 200);
  state.rows[0].status = "connected";

  const disconnected = await json(await handleRequest(request("disconnect"), { ...state.deps, fetchImpl }));
  assertEquals(disconnected.status, 200);
  assertEquals(disconnected.body.disconnected, true);
  assertEquals(disconnected.body.connection.status, "disconnected");
  assertEquals(disconnectToken, "tenant-instance-token");
  assertEquals(state.rows[0].status, "disconnected");
});

Deno.test("gera código de pareamento usando o token criptografado da instância do tenant", async () => {
  const state = setup({ platform: false });
  let connectToken = "";
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    if (url.endsWith("/instance/create")) {
      return Response.json({ token: "tenant-instance-token", id: "instance-b", name: "nextos-tenantb" });
    }
    if (url.endsWith("/globalwebhook")) return Response.json({ ok: true });
    if (url.endsWith("/instance/connect")) {
      connectToken = headers.get("token") || "";
      const body = JSON.parse(String(init?.body || "{}"));
      assertEquals(body.phone, "5598988887777");
      return Response.json({
        status: { connected: false, loggedIn: false, jid: null },
        instance: { status: "connecting", paircode: "ABCD-1234" },
        request_id: "req-1",
      });
    }
    throw new Error(`unexpected URL ${url}`);
  };

  const provisioned = await json(await handleRequest(request("provision"), { ...state.deps, fetchImpl }));
  assertEquals(provisioned.status, 200);
  const paired = await json(await handleRequest(request("start_connect", { mode: "pairing", phone: "(98) 98888-7777" }), { ...state.deps, fetchImpl }));
  assertEquals(paired.status, 200);
  assertEquals(paired.body.pairing.pairingCode, "ABCD-1234");
  assertEquals(connectToken, "tenant-instance-token");
  assertEquals(state.rows[0].status, "connecting");
});
