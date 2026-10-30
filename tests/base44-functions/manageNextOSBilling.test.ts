import { handleRequest } from "../../base44/functions/manageNextOSBilling/handler.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}
function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
  }
}

function request(operation: string) {
  return new Request("https://nextflowss.com/api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation }),
  });
}

function setup(options: {
  user?: any;
  role?: string;
  company?: any;
  subscriptions?: any[];
  stripeResponse?: any;
  stripeStatus?: number;
} = {}) {
  const company = options.company || { id: "empresa-1", nome: "Empresa Teste", plano: "business", is_plataforma: false };
  const subscriptions = options.subscriptions || [];
  const filterCalls: any[] = [];
  const fetchCalls: any[] = [];
  const user = options.user === null ? null : (options.user || { id: "user-1", email: "admin@test.com" });

  const client: any = {
    auth: { me: async () => user },
    asServiceRole: {
      entities: {
        AssinaturaSaaS: {
          filter: async (filter: any, sort: string, limit: number) => {
            filterCalls.push({ filter, sort, limit });
            return subscriptions.filter((item) => item.empresa_id === filter.empresa_id);
          },
        },
      },
    },
    cleanup() {},
  };

  const deps: any = {
    createClient: () => client,
    resolveAccess: async () => user ? ({
      allowed: true,
      company,
      rawProfile: { empresa_id: company.id, papel: options.role || "admin" },
    }) : ({ allowed: false }),
    envGet: (name: string) => name === "NEXTOS_PUBLIC_BASE_URL"
      ? "https://nextflowss.com"
      : name === "STRIPE_SECRET_KEY"
        ? "sk_test_mock"
        : undefined,
    fetchImpl: async (url: string, init: RequestInit) => {
      fetchCalls.push({ url, init });
      return new Response(JSON.stringify(options.stripeResponse || { url: "https://billing.stripe.com/p/session/test" }), {
        status: options.stripeStatus || 200,
        headers: { "content-type": "application/json" },
      });
    },
  };

  return { deps, filterCalls, fetchCalls };
}

async function body(response: Response) {
  return { status: response.status, body: await response.json() };
}

Deno.test("assinatura exige sessao autenticada", async () => {
  const state = setup({ user: null });
  const response = await body(await handleRequest(request("get_subscription"), state.deps));
  assertEquals(response.status, 401);
  assertEquals(response.body.code, "UNAUTHENTICATED");
});

Deno.test("somente admin da empresa administra assinatura", async () => {
  const state = setup({ role: "financeiro" });
  const response = await body(await handleRequest(request("get_subscription"), state.deps));
  assertEquals(response.status, 403);
  assertEquals(response.body.code, "BILLING_ADMIN_REQUIRED");
});

Deno.test("resumo consulta assinatura somente no tenant ativo e nao expoe ids Stripe", async () => {
  const state = setup({
    subscriptions: [
      {
        id: "sub-row-1",
        empresa_id: "empresa-1",
        plano: "business",
        status: "ativa",
        stripe_customer_id: "cus_123",
        stripe_subscription_id: "sub_secret",
        valor_mensal_centavos: 29700,
        current_period_end: "2026-11-30T00:00:00.000Z",
        cancel_at_period_end: false,
        arquivado: false,
      },
      { id: "other", empresa_id: "empresa-2", plano: "pro", status: "ativa", stripe_customer_id: "cus_other" },
    ],
  });
  const response = await body(await handleRequest(request("get_subscription"), state.deps));
  assertEquals(response.status, 200);
  assertEquals(state.filterCalls[0].filter, { empresa_id: "empresa-1" });
  assertEquals(response.body.subscription.plano, "business");
  assertEquals(response.body.subscription.valorMensalCentavos, 29700);
  assert(response.body.subscription.billingAvailable === true);
  assert(!("stripe_customer_id" in response.body.subscription));
  assert(!("stripe_subscription_id" in response.body.subscription));
});

Deno.test("workspace manual mostra plano sem inventar cobranca", async () => {
  const state = setup({ subscriptions: [] });
  const response = await body(await handleRequest(request("get_subscription"), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.subscription.plano, "business");
  assertEquals(response.body.subscription.status, "nao_vinculada");
  assertEquals(response.body.subscription.billingAvailable, false);
  assertEquals(response.body.subscription.billingSource, "manual");
});

Deno.test("portal Stripe usa customer do tenant e retorno para Minha Assinatura", async () => {
  const state = setup({
    subscriptions: [{
      empresa_id: "empresa-1",
      plano: "business",
      status: "ativa",
      stripe_customer_id: "cus_123ABC",
      arquivado: false,
    }],
  });
  const response = await body(await handleRequest(request("create_portal_session"), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.url, "https://billing.stripe.com/p/session/test");
  assertEquals(state.fetchCalls.length, 1);
  assertEquals(state.fetchCalls[0].url, "https://api.stripe.com/v1/billing_portal/sessions");
  const params = new URLSearchParams(String(state.fetchCalls[0].init.body));
  assertEquals(params.get("customer"), "cus_123ABC");
  assertEquals(params.get("return_url"), "https://nextflowss.com/os/config/assinatura");
});

Deno.test("portal nao abre para workspace sem assinatura Stripe", async () => {
  const state = setup({ subscriptions: [] });
  const response = await body(await handleRequest(request("create_portal_session"), state.deps));
  assertEquals(response.status, 409);
  assertEquals(response.body.code, "SUBSCRIPTION_NOT_LINKED");
});

Deno.test("erro Stripe e sanitizado e nao expoe payload externo", async () => {
  const state = setup({
    subscriptions: [{ empresa_id: "empresa-1", stripe_customer_id: "cus_123", arquivado: false }],
    stripeStatus: 500,
    stripeResponse: { error: { message: "segredo do provedor" } },
  });
  const response = await body(await handleRequest(request("create_portal_session"), state.deps));
  assertEquals(response.status, 502);
  assertEquals(response.body.code, "STRIPE_PORTAL_FAILED");
  assert(!JSON.stringify(response.body).includes("segredo do provedor"));
});
