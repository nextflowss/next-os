import { handleRequest } from "../../base44/functions/capturePublicLead/handler.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition { if (!condition) throw new Error(message); }
function assertEquals(actual: unknown, expected: unknown) { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`); }

function setup(options: { fail?: boolean; auditFail?: boolean } = {}) {
  const clients: any[] = [];
  const events: any[] = [];
  const emails: any[] = [];
  const deps = {
    createClient: () => ({
      asServiceRole: {
        entities: {
          Cliente: { create: async (data: any) => { if (options.fail) throw new Error("secret-database-error"); const row = { id: "client-1", ...data }; clients.push(row); return row; } },
          EventoSistema: { create: async (data: any) => { if (options.auditFail) throw new Error("audit-private-error"); events.push(data); return data; } },
          Empresa: { filter: async () => [{ id: "empresa-1", is_plataforma: true, status: "ativa" }] },
          AppConfig: { filter: async () => [{ config_key: "next_legal_contracting_party", email: "next@example.com" }] },
        },
        integrations: { Core: { SendEmail: async (data: any) => { emails.push(data); return { ok: true }; } } },
      },
      cleanup: () => undefined,
    }),
    now: () => new Date("2027-01-01T00:00:00Z"),
    uuid: () => "public-correlation",
    log: () => undefined,
  };
  return { clients, events, emails, deps };
}

function request(body: Record<string, unknown>) {
  return new Request("http://nextos.test/capturePublicLead", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}
async function result(response: Response) { return { status: response.status, body: await response.json() as Record<string, any> }; }
const valid = { necessidade_principal: "Marketing digital e tráfego pago", nome: "Lead", email: "Lead@Example.com", telefone_whatsapp: "11999999999", instagram: "@lead", site: "https://example.com", investe_em_marketing: "sim", faturamento_mensal: "10k" };

Deno.test("captura publica aceita apenas payload minimo e fixa metadados internos", async () => {
  const state = setup();
  const response = await result(await handleRequest(request(valid), state.deps));
  assertEquals(response.status, 201);
  assertEquals(state.clients[0].email, "lead@example.com");
  assertEquals(state.clients[0].origem, "quiz_site_next");
  assertEquals(state.clients[0].status, "lead");
  assert(!Object.prototype.hasOwnProperty.call(state.clients[0], "arquivado"), "não deve enviar campo inexistente ao CRM");
  const serializedEvent = JSON.stringify(state.events[0]);
  assert(!serializedEvent.includes("lead@example.com"));
  assert(!serializedEvent.includes("11999999999"));
});

Deno.test("formulário de contato envia e-mail real e confirmação", async () => {
  const state = setup();
  const response = await result(await handleRequest(request({
    operation: "contact",
    nome: "Jacob Moraes",
    email: "jacob@example.com",
    mensagem: "Quero conversar sobre um projeto.",
    website: "",
  }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.sent, true);
  assertEquals(state.emails.length, 2);
  assertEquals(state.emails[0].to, "next@example.com");
  assertEquals(state.emails[1].to, "jacob@example.com");
});

Deno.test("captura publica rejeita campo interno e nao grava", async () => {
  const state = setup();
  const response = await result(await handleRequest(request({ ...valid, status: "cliente" }), state.deps));
  assertEquals(response.status, 400);
  assertEquals(response.body.code, "PUBLIC_FIELD_NOT_ALLOWED");
  assertEquals(state.clients.length, 0);
});

Deno.test("captura publica valida obrigatorios e limites", async () => {
  const state = setup();
  const invalidEmail = await result(await handleRequest(request({ ...valid, email: "invalido" }), state.deps));
  const longName = await result(await handleRequest(request({ ...valid, nome: "x".repeat(161) }), state.deps));
  assertEquals(invalidEmail.status, 400);
  assertEquals(longName.status, 400);
});

Deno.test("erro interno da captura publica e sanitizado", async () => {
  const state = setup({ fail: true });
  const response = await result(await handleRequest(request(valid), state.deps));
  assertEquals(response.status, 503);
  assertEquals(response.body.code, "PUBLIC_LEAD_UNAVAILABLE");
  assert(!JSON.stringify(response.body).includes("secret-database-error"));
});

Deno.test("falha de auditoria nao transforma lead ja criado em erro repetivel", async () => {
  const state = setup({ auditFail: true });
  const response = await result(await handleRequest(request(valid), state.deps));
  assertEquals(response.status, 201);
  assertEquals(response.body.auditRecorded, false);
  assertEquals(state.clients.length, 1);
});
