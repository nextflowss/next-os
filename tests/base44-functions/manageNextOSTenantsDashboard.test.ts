import { handleRequest } from "../../base44/functions/manageNextOSTenants/handler.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}
function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error("Expected " + JSON.stringify(expected) + ", received " + JSON.stringify(actual));
  }
}

function request(month = "2026-10") {
  return new Request("https://nextflowss.com/api/manageNextOSTenants", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation: "platform_dashboard", month }),
  });
}

function setup(options: {
  nativeRole?: string;
  platform?: boolean;
  failCompanyList?: boolean;
} = {}) {
  const platformCompany = {
    id: "platform-1",
    nome: "Next",
    slug: "next",
    status: "ativa",
    plano: "interno",
    is_plataforma: options.platform !== false,
    arquivado: false,
  };
  const profile = {
    id: "access-platform",
    empresa_id: "platform-1",
    user_id: "native-admin",
    email_normalizado: "admin@next.test",
    nome: "Admin Next",
    status: "ativo",
    papel: "admin",
    modulos_habilitados: ["configuracoes", "usuarios", "visao_geral"],
    categorias_responsabilidade: [],
    arquivado: false,
  };

  const companies = [
    platformCompany,
    {
      id: "empresa-1", nome: "Agência Alfa", slug: "agencia-alfa", status: "ativa", plano: "business",
      is_plataforma: false, onboarding_status: "concluido", criado_em: "2026-10-10T12:00:00.000Z", arquivado: false,
    },
    {
      id: "empresa-2", nome: "Loja Beta", slug: "loja-beta", status: "suspensa", plano: "start",
      is_plataforma: false, onboarding_status: "pendente", suspensao_motivo: "inadimplencia_saas",
      criado_em: "2026-09-05T12:00:00.000Z", arquivado: false,
    },
    {
      id: "empresa-3", nome: "Studio Pro", slug: "studio-pro", status: "ativa", plano: "pro",
      is_plataforma: false, onboarding_status: "ignorado", criado_em: "2026-08-05T12:00:00.000Z", arquivado: false,
    },
  ];

  const subscriptions = [
    {
      id: "sub-1", empresa_id: "empresa-1", empresa_nome: "Agência Alfa", plano: "business", status: "ativa",
      valor_mensal_centavos: 29700, valor_implantacao_centavos: 129000,
      provisionado_em: "2026-10-10T12:00:00.000Z", cobranca_recuperada_em: "2026-10-20T12:00:00.000Z",
      stripe_customer_id: "cus_secret_1", stripe_subscription_id: "sub_secret_1", arquivado: false,
    },
    {
      id: "sub-2", empresa_id: "empresa-2", empresa_nome: "Loja Beta", plano: "start", status: "inadimplente",
      valor_mensal_centavos: 12700, valor_implantacao_centavos: 69000,
      provisionado_em: "2026-09-05T12:00:00.000Z", inadimplencia_desde: "2026-10-25T12:00:00.000Z",
      cobranca_recuperacao_etapa: "d3", stripe_customer_id: "cus_secret_2", arquivado: false,
    },
    {
      id: "sub-3", empresa_id: "empresa-1", empresa_nome: "Agência Alfa", plano: "business", status: "cancelada",
      valor_mensal_centavos: 29700, valor_implantacao_centavos: 129000,
      provisionado_em: "2026-04-10T12:00:00.000Z", ultimo_evento_em: "2026-10-15T12:00:00.000Z",
      stripe_customer_id: "cus_old_secret", arquivado: false,
    },
    {
      id: "sub-4", empresa_id: "empresa-3", empresa_nome: "Studio Pro", plano: "pro", status: "ativa",
      valor_mensal_centavos: 60000, valor_implantacao_centavos: 0,
      provisionado_em: "2026-08-05T12:00:00.000Z", stripe_subscription_id: "sub_secret_4", arquivado: false,
    },
  ];

  const entities: any = {
    UsuarioAcesso: {
      filter: async (query: any) => {
        if (query.user_id === "native-admin" || query.email_normalizado === "admin@next.test") return [profile];
        return [];
      },
      update: async (_id: string, patch: any) => ({ ...profile, ...patch }),
    },
    Empresa: {
      get: async (id: string) => id === platformCompany.id ? platformCompany : companies.find((item) => item.id === id) || null,
      list: async () => {
        if (options.failCompanyList) throw new Error("database unavailable");
        return companies;
      },
    },
    AssinaturaSaaS: {
      list: async () => subscriptions,
    },
  };

  const base44: any = {
    auth: {
      me: async () => ({
        id: "native-admin",
        email: "admin@next.test",
        role: options.nativeRole || "admin",
      }),
    },
    asServiceRole: { entities },
    cleanup() {},
  };

  return {
    dependencies: {
      createClient: () => base44,
      now: () => new Date("2026-10-30T14:30:00.000Z"),
    },
  };
}

async function responseBody(response: Response) {
  return { status: response.status, body: await response.json() as any };
}

Deno.test("dashboard SaaS exige Super Admin da plataforma", async () => {
  const nonNative = setup({ nativeRole: "user" });
  const nativeResponse = await responseBody(await handleRequest(request(), nonNative.dependencies));
  assertEquals(nativeResponse.status, 403);
  assertEquals(nativeResponse.body.code, "NATIVE_ADMIN_REQUIRED");

  const tenantAdmin = setup({ platform: false });
  const tenantResponse = await responseBody(await handleRequest(request(), tenantAdmin.dependencies));
  assertEquals(tenantResponse.status, 403);
  assertEquals(tenantResponse.body.code, "PLATFORM_ADMIN_REQUIRED");
});

Deno.test("dashboard SaaS calcula MRR, churn, onboarding e fila de atencao", async () => {
  const state = setup();
  const response = await responseBody(await handleRequest(request("2026-10"), state.dependencies));
  assertEquals(response.status, 200);

  const dashboard = response.body.dashboard;
  assertEquals(dashboard.month, "2026-10");
  assertEquals(dashboard.generatedAt, "2026-10-30T14:30:00.000Z");
  assertEquals(dashboard.financial.mrrActiveCents, 89700);
  assertEquals(dashboard.financial.arrProjectedCents, 1076400);
  assertEquals(dashboard.financial.mrrAtRiskCents, 12700);
  assertEquals(dashboard.financial.contractedMrrCents, 102400);
  assertEquals(dashboard.financial.setupProvisionedCents, 129000);
  assertEquals(dashboard.financial.lostMrrThisMonthCents, 29700);
  assertEquals(dashboard.financial.recoveredMrrCents, 29700);

  assertEquals(dashboard.subscriptions.active, 2);
  assertEquals(dashboard.subscriptions.delinquent, 1);
  assertEquals(dashboard.subscriptions.newThisMonth, 1);
  assertEquals(dashboard.subscriptions.canceledThisMonth, 1);
  assertEquals(dashboard.subscriptions.recoveredThisMonth, 1);
  assertEquals(dashboard.subscriptions.churnRatePercent, 25);

  assertEquals(dashboard.workspaces.total, 3);
  assertEquals(dashboard.workspaces.active, 2);
  assertEquals(dashboard.workspaces.suspended, 1);
  assertEquals(dashboard.workspaces.suspendedBilling, 1);
  assertEquals(dashboard.onboarding.completed, 1);
  assertEquals(dashboard.onboarding.pending, 1);
  assertEquals(dashboard.onboarding.skipped, 1);
  assertEquals(dashboard.dunning.d3, 1);

  const beta = dashboard.attention.find((item: any) => item.companyId === "empresa-2");
  assert(beta, "Loja Beta deveria aparecer na fila de atenção.");
  assert(beta.reasons.includes("Pagamento pendente"));
  assert(beta.reasons.includes("Workspace suspenso por inadimplência"));
  assert(beta.reasons.includes("Onboarding pendente"));
  assertEquals(beta.recoveryStage, "d3");
  assertEquals(beta.monthlyCents, 12700);

  const serialized = JSON.stringify(response.body);
  assert(!serialized.includes("cus_secret"));
  assert(!serialized.includes("sub_secret"));
});

Deno.test("falha de leitura nao vira dashboard zerado", async () => {
  const state = setup({ failCompanyList: true });
  const response = await responseBody(await handleRequest(request(), state.dependencies));
  assertEquals(response.status, 500);
  assertEquals(response.body.code, "TENANT_MANAGEMENT_FAILED");
});

Deno.test("dashboard SaaS não divulga totais de uma leitura truncada, mesmo com registros arquivados",async()=>{
  const state=setup();
  const e=state.dependencies.createClient().asServiceRole.entities;
  e.AssinaturaSaaS.list=async()=>Array.from({length:500},(_,i)=>({id:"s-"+i,arquivado:i!==0,status:"ativa",valor_mensal_centavos:100}));
  const res=await handleRequest(request(),state.dependencies);
  const body=await res.json();
  assertEquals(res.status,409);assertEquals(body.code,"SAAS_SCOPE_INCOMPLETE");assertEquals(body.dashboard,undefined);
});
