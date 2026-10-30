import { handleRequest } from "../../base44/functions/manageNextOSOnboarding/handler.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}
function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
  }
}

function request(operation: string) {
  return new Request("https://nextflowss.com/api/manageNextOSOnboarding", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation }),
  });
}

function setup(options: {
  authenticated?: boolean;
  role?: string;
  company?: any;
  rows?: Record<string, any[]>;
} = {}) {
  const company = {
    id: "empresa-1",
    nome: "Empresa Teste",
    plano: "business",
    status: "ativa",
    onboarding_status: "pendente",
    onboarding_iniciado_em: "2026-10-30T10:00:00.000Z",
    is_plataforma: false,
    arquivado: false,
    ...(options.company || {}),
  };
  const rows = options.rows || {};
  const updates: any[] = [];
  const events: any[] = [];
  const filterCalls: any[] = [];

  const entity = (name: string) => ({
    filter: async (query: Record<string, unknown>) => {
      filterCalls.push({ name, query });
      return (rows[name] || []).filter((row) =>
        Object.entries(query).every(([key, value]) => row[key] === value)
      );
    },
  });

  const entities: any = {
    AppConfig: entity("AppConfig"),
    Catalogo: entity("Catalogo"),
    UsuarioAcesso: entity("UsuarioAcesso"),
    GoogleConnection: entity("GoogleConnection"),
    WhatsAppConnection: entity("WhatsAppConnection"),
    SocialConnection: entity("SocialConnection"),
    Cliente: entity("Cliente"),
    Empresa: {
      update: async (id: string, patch: Record<string, unknown>) => {
        updates.push({ id, patch });
        Object.assign(company, patch);
        return company;
      },
    },
    EventoSistema: {
      create: async (data: any) => {
        events.push(data);
        return { id: `event-${events.length}`, ...data };
      },
    },
  };

  const deps: any = {
    createClient: () => ({
      auth: { me: async () => options.authenticated === false ? null : ({ id: "user-1", email: "admin@test.com" }) },
      asServiceRole: { entities },
      cleanup() {},
    }),
    resolveAccess: async () => options.authenticated === false ? ({ allowed: false }) : ({
      allowed: true,
      company,
      rawProfile: {
        id: "access-1",
        empresa_id: company.id,
        papel: options.role || "admin",
        status: "ativo",
      },
    }),
    now: () => new Date("2026-10-30T12:00:00.000Z"),
  };

  return { company, deps, updates, events, filterCalls };
}

async function body(response: Response) {
  return { status: response.status, body: await response.json() as any };
}

const completeRows = {
  AppConfig: [{
    id: "config-1",
    empresa_id: "empresa-1",
    config_key: "next_legal_contracting_party",
    razao_social: "Empresa Teste Ltda",
    cpf_cnpj: "12345678000199",
  }],
  Catalogo: [{ id: "cat-1", empresa_id: "empresa-1", arquivado: false }],
  UsuarioAcesso: [
    { id: "access-1", empresa_id: "empresa-1", status: "ativo", arquivado: false },
    { id: "access-2", empresa_id: "empresa-1", status: "convidado", arquivado: false },
  ],
  GoogleConnection: [{ id: "google-1", empresa_id: "empresa-1", status: "active", arquivado: false }],
  WhatsAppConnection: [{ id: "wa-1", empresa_id: "empresa-1", status: "connected", arquivado: false }],
  SocialConnection: [{ id: "meta-1", empresa_id: "empresa-1", provider: "meta", status: "active", arquivado: false }],
  Cliente: [{ id: "client-1", empresa_id: "empresa-1", arquivado: false }],
};

Deno.test("onboarding exige sessao autenticada", async () => {
  const state = setup({ authenticated: false });
  const response = await body(await handleRequest(request("get_status"), state.deps));
  assertEquals(response.status, 401);
  assertEquals(response.body.code, "UNAUTHENTICATED");
});

Deno.test("onboarding exige administrador da empresa", async () => {
  const state = setup({ role: "producao" });
  const response = await body(await handleRequest(request("get_status"), state.deps));
  assertEquals(response.status, 403);
  assertEquals(response.body.code, "ADMIN_REQUIRED");
});

Deno.test("status calcula progresso real e somente do tenant atual", async () => {
  const rows = Object.fromEntries(Object.entries(completeRows).map(([name, items]) => [
    name,
    [...items, { ...items[0], id: `other-${name}`, empresa_id: "empresa-2" }],
  ]));
  const state = setup({ rows });
  const response = await body(await handleRequest(request("get_status"), state.deps));

  assertEquals(response.status, 200);
  assertEquals(response.body.onboarding.status, "pendente");
  assertEquals(response.body.onboarding.summary.completed, 7);
  assertEquals(response.body.onboarding.summary.requiredCompleted, 3);
  assertEquals(response.body.onboarding.summary.canComplete, true);
  assertEquals(response.body.onboarding.summary.percent, 100);
  assert(response.body.onboarding.steps.every((step: any) => step.completed === true));
  assert(state.filterCalls.every((call) => call.query.empresa_id === "empresa-1"));
});

Deno.test("nao conclui enquanto faltar etapa essencial", async () => {
  const state = setup({ rows: { ...completeRows, Cliente: [] } });
  const response = await body(await handleRequest(request("complete"), state.deps));

  assertEquals(response.status, 409);
  assertEquals(response.body.code, "ONBOARDING_CORE_INCOMPLETE");
  assertEquals(response.body.details.missingSteps, ["cliente"]);
  assertEquals(state.updates.length, 0);
});

Deno.test("conclusao grava somente a empresa atual e registra auditoria", async () => {
  const state = setup({ rows: completeRows });
  const response = await body(await handleRequest(request("complete"), state.deps));

  assertEquals(response.status, 200);
  assertEquals(response.body.onboarding.status, "concluido");
  assertEquals(state.updates.length, 1);
  assertEquals(state.updates[0].id, "empresa-1");
  assertEquals(state.updates[0].patch.onboarding_status, "concluido");
  assertEquals(state.updates[0].patch.onboarding_concluido_em, "2026-10-30T12:00:00.000Z");
  assert(state.events.some((event) => event.acao === "saas_onboarding_completed"));
});

Deno.test("pular onboarding nao exige integrações nem cliente", async () => {
  const state = setup({ rows: {} });
  const response = await body(await handleRequest(request("skip"), state.deps));

  assertEquals(response.status, 200);
  assertEquals(response.body.onboarding.status, "ignorado");
  assertEquals(state.updates[0].patch.onboarding_status, "ignorado");
  assert(state.events.some((event) => event.acao === "saas_onboarding_skipped"));
});

Deno.test("conclusao repetida preserva timestamp e nao duplica auditoria", async () => {
  const original = "2026-10-29T15:00:00.000Z";
  const state = setup({
    company: { onboarding_status: "concluido", onboarding_concluido_em: original },
    rows: completeRows,
  });
  const response = await body(await handleRequest(request("complete"), state.deps));

  assertEquals(response.status, 200);
  assertEquals(response.body.onboarding.completedAt, original);
  assertEquals(state.updates.length, 0);
  assertEquals(state.events.length, 0);
});

Deno.test("skip repetido preserva timestamp e nao duplica auditoria", async () => {
  const original = "2026-10-29T16:00:00.000Z";
  const state = setup({
    company: { onboarding_status: "ignorado", onboarding_ignorado_em: original },
    rows: {},
  });
  const response = await body(await handleRequest(request("skip"), state.deps));

  assertEquals(response.status, 200);
  assertEquals(response.body.onboarding.skippedAt, original);
  assertEquals(state.updates.length, 0);
  assertEquals(state.events.length, 0);
});

Deno.test("skip nunca rebaixa onboarding ja concluido", async () => {
  const original = "2026-10-29T15:00:00.000Z";
  const state = setup({
    company: { onboarding_status: "concluido", onboarding_concluido_em: original },
    rows: completeRows,
  });
  const response = await body(await handleRequest(request("skip"), state.deps));

  assertEquals(response.status, 200);
  assertEquals(response.body.onboarding.status, "concluido");
  assertEquals(response.body.onboarding.completedAt, original);
  assertEquals(state.updates.length, 0);
  assertEquals(state.events.length, 0);
});

Deno.test("workspace legado pode consultar checklist mas nao e alterado pelo fluxo automatico", async () => {
  const state = setup({ company: { onboarding_status: undefined }, rows: completeRows });
  const status = await body(await handleRequest(request("get_status"), state.deps));
  const skip = await body(await handleRequest(request("skip"), state.deps));

  assertEquals(status.status, 200);
  assertEquals(status.body.onboarding.status, "legado");
  assertEquals(status.body.onboarding.tracked, false);
  assertEquals(skip.status, 409);
  assertEquals(skip.body.code, "ONBOARDING_NOT_TRACKED");
  assertEquals(state.updates.length, 0);
});
