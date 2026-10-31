import { handleRequest } from "../../base44/functions/publicSite/handler.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
  }
}

function request(body: Record<string, unknown>) {
  return new Request("http://next.test/publicSite", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function setup(options: { emailFailure?: boolean } = {}) {
  const emails: Array<Record<string, unknown>> = [];
  let cleaned = false;
  const deps = {
    createClient: () => ({
      asServiceRole: {
        entities: {
          Empresa: {
            filter: async () => [{ id: "empresa-plataforma", is_plataforma: true, status: "ativa", arquivado: false }],
          },
          Catalogo: {
            filter: async (query: Record<string, unknown>) => [
              {
                id: "visible",
                empresa_id: "empresa-plataforma",
                nome_produto: "Plano Authority",
                visivel_no_site: true,
                status: "ativo",
                ordem_exibicao_site: 2,
                preco: 1500,
                internal_secret: "private",
              },
              { id: "hidden", empresa_id: "empresa-plataforma", nome_produto: "Interno", visivel_no_site: false, status: "ativo" },
            ].filter((item) => !query.empresa_id || item.empresa_id === query.empresa_id),
          },
          AppConfig: {
            filter: async (query: Record<string, unknown>) => [{
              empresa_id: "empresa-plataforma",
              config_key: "next_legal_contracting_party",
              email: "next@example.com",
            }].filter((item) => !query.empresa_id || item.empresa_id === query.empresa_id),
          },
        },
      },
      integrations: {
        Core: {
          SendEmail: async (payload: Record<string, unknown>) => {
            if (options.emailFailure) throw new Error("provider-private-error");
            emails.push(payload);
            return { ok: true };
          },
        },
      },
      cleanup: () => { cleaned = true; },
    }),
  };
  return { deps, emails, wasCleaned: () => cleaned };
}

async function result(response: Response) {
  return { status: response.status, body: await response.json() as Record<string, any> };
}

Deno.test("catálogo público retorna apenas produtos visíveis e campos permitidos", async () => {
  const state = setup();
  const response = await result(await handleRequest(request({ operation: "catalog" }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.products.length, 1);
  assertEquals(response.body.products[0].nome_produto, "Plano Authority");
  assert(!("internal_secret" in response.body.products[0]));
  assert(state.wasCleaned());
});

Deno.test("contato envia notificação e confirmação com conteúdo escapado", async () => {
  const state = setup();
  const response = await result(await handleRequest(request({
    operation: "contact",
    nome: "Jacob <script>",
    email: "jacob@example.com",
    mensagem: "Quero conversar sobre um projeto.",
    website: "",
  }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.sent, true);
  assertEquals(response.body.confirmationSent, true);
  assertEquals(state.emails.length, 2);
  assertEquals(state.emails[0].to, "next@example.com");
  assertEquals(state.emails[1].to, "jacob@example.com");
  assert(!String(state.emails[0].body).includes("<script>"));
  assert(state.wasCleaned());
});

Deno.test("contato inválido não envia e-mail", async () => {
  const state = setup();
  const response = await result(await handleRequest(request({
    operation: "contact",
    nome: "J",
    email: "email-invalido",
    mensagem: "oi",
  }), state.deps));
  assertEquals(response.status, 400);
  assertEquals(response.body.code, "INVALID_CONTACT_FORM");
  assertEquals(state.emails.length, 0);
  assert(state.wasCleaned());
});

Deno.test("falha do provedor de e-mail não gera confirmação falsa nem vaza detalhes", async () => {
  const state = setup({ emailFailure: true });
  const response = await result(await handleRequest(request({
    operation: "contact",
    nome: "Jacob Moraes",
    email: "jacob@example.com",
    mensagem: "Mensagem válida para o atendimento.",
  }), state.deps));
  assertEquals(response.status, 503);
  assertEquals(response.body.code, "PUBLIC_SITE_UNAVAILABLE");
  assert(!JSON.stringify(response.body).includes("provider-private-error"));
  assert(state.wasCleaned());
});
