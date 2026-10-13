import { handleRequest } from "../../base44/functions/cycleShare/handler.ts";
import { hashPortalPin } from "../../base44/shared/client-portal-security.ts";
import { withAccessEntities } from "./access-fixtures.ts";

function assert(value: unknown, message = "Assert failed"): asserts value {
  if (!value) throw new Error(message);
}
function equal(actual: unknown, expected: unknown, message = "") {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message || "Expected " + JSON.stringify(expected) + ", got " + JSON.stringify(actual));
  }
}

const companyId = "empresa-teste";
const clientId = "client-1";
const secret = "portal-test-key-only";
const fixturePin = "2468";

async function setup({ role = "admin", existingTenant = companyId, authenticated = true } = {}) {
  Deno.env.set("NEXTOS_PORTAL_PIN_KEY", secret);
  const user = authenticated
    ? { id: "admin-1", email: "admin@next.test", role: role === "admin" ? "admin" : "user" }
    : null;
  const record = {
    id: "credential-1", empresa_id: companyId, cliente_id: clientId,
    pin_hash: await hashPortalPin(fixturePin, clientId, secret),
    pin_updated_at: "2026-10-01T12:00:00.000Z",
    failed_attempts: 2, locked_until: "", last_failed_at: "",
    share_failed_attempts: 0, share_locked_until: "",
  };
  const events: string[] = [];
  const entities = withAccessEntities({
    Cliente: {
      get: async (id: string) => id === clientId
        ? { id, empresa_id: existingTenant, nome: "Cliente Teste" }
        : null,
    },
    ClientPortalCredential: {
      filter: async (query: Record<string, unknown>) =>
        query.cliente_id === clientId && query.empresa_id === companyId ? [record] : [],
      update: async (id: string, patch: Record<string, any>) => {
        equal(id, record.id);
        events.push("credential-update:" + Object.keys(patch).sort().join(","));
        Object.assign(record, patch);
        return { ...record };
      },
      create: async () => { throw new Error("PIN não deve ser substituído na validação"); },
    },
  }, user, role as "admin" | "financeiro");
  const createClient = () => ({
    auth: { me: async () => user },
    asServiceRole: { entities },
    cleanup: () => undefined,
  });
  const invoke = async (pin: string) => {
    const req = new Request("https://nextos.test/api/functions/cycleShare", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation: "verify_share_pin", clientId, pin }),
    });
    const response = await handleRequest(req, createClient);
    return { status: response.status, result: await response.json() };
  };
  return { record, events, invoke };
}

Deno.test("PIN existente válido autoriza compartilhar sem redefinir credencial nem login do cliente", async () => {
  const { record, events, invoke } = await setup();
  const oldHash = record.pin_hash;
  const response = await invoke(fixturePin);
  equal(response, { status: 200, result: { ok: true, valid: true } });
  equal(record.pin_hash, oldHash);
  equal(record.pin_updated_at, "2026-10-01T12:00:00.000Z");
  equal(record.failed_attempts, 2);
  equal(events, []);
});

Deno.test("PIN errado não retorna 401 no fluxo de compartilhamento e não afeta login do cliente", async () => {
  const { record, events, invoke } = await setup();
  const hash = record.pin_hash;
  const response = await invoke("1000");
  equal(response, { status: 200, result: { ok: true, valid: false } });
  equal(record.pin_hash, hash);
  equal(record.failed_attempts, 2);
  equal(record.share_failed_attempts, 1);
  assert(events.every(item => !item.includes("pin_hash")));
});

Deno.test("cinco erros limitam temporariamente verificações administrativas sem bloquear acesso do cliente", async () => {
  const { record, invoke } = await setup();
  for (let i = 0; i < 5; i++) {
    equal((await invoke("9999")).status, 200);
  }
  const blocked = await invoke(fixturePin);
  equal(blocked.status, 429);
  equal(blocked.result.code, "PORTAL_SHARE_PIN_LOCKED");
  equal(record.failed_attempts, 2);
  equal(record.locked_until, "");
  assert(Date.parse(record.share_locked_until) > Date.now());
});

Deno.test("não permite validação de PIN de cliente de outra empresa", async () => {
  const { invoke } = await setup({ existingTenant: "outra-empresa" });
  const response = await invoke(fixturePin);
  equal(response.status, 404);
  equal(response.result.code, "PORTAL_CLIENT_NOT_FOUND");
});

Deno.test("requer login administrativo autorizado antes de conferir o PIN", async () => {
  const { invoke } = await setup({ authenticated: false });
  const response = await invoke(fixturePin);
  equal(response.status, 401);
});

Deno.test("nega perfil sem acesso ao módulo Ciclos", async () => {
  const { invoke } = await setup({ role: "financeiro" });
  const response = await invoke(fixturePin);
  equal(response.status, 403);
});
