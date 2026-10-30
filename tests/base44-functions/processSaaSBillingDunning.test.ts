import {
  canReactivateWorkspaceAfterPayment,
  dunningStageFor,
  processSubscriptionDunning,
  recoveryPatch,
  sendBillingWhatsApp,
} from "../../base44/shared/saas-billing-dunning.ts";
import { handleRequest } from "../../base44/functions/processSaaSBillingDunning/handler.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}
function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
  }
}

const BASE = new Date("2026-10-01T12:00:00.000Z");

function record(overrides: Record<string, unknown> = {}) {
  return {
    id: "sub-1",
    empresa_id: "empresa-1",
    plano: "business",
    status: "inadimplente",
    admin_email: "admin@test.com",
    admin_nome: "Admin",
    empresa_nome: "Empresa Teste",
    valor_mensal_centavos: 29700,
    stripe_hosted_invoice_url: "https://invoice.stripe.com/i/test",
    inadimplencia_desde: BASE.toISOString(),
    cobranca_recuperacao_etapa: "nenhuma",
    arquivado: false,
    ...overrides,
  };
}

function setup(options: {
  now?: Date;
  record?: any;
  role?: string;
  authenticated?: boolean;
  emailFails?: boolean;
  whatsappResult?: any;
} = {}) {
  const subscription = options.record || record();
  const company: any = {
    id: "empresa-1",
    nome: "Empresa Teste",
    status: "ativa",
    plano: "business",
    is_plataforma: false,
    arquivado: false,
  };
  const profile = {
    id: "access-1",
    empresa_id: "empresa-1",
    email_normalizado: "admin@test.com",
    papel: "admin",
    status: "ativo",
    whatsapp_numero_autorizado: "5598999999999",
    whatsapp_notificacoes_habilitadas: true,
    arquivado: false,
  };
  const subscriptionUpdates: any[] = [];
  const companyUpdates: any[] = [];
  const events: any[] = [];
  const emails: any[] = [];
  const whatsapps: any[] = [];

  const entities: any = {
    Empresa: {
      get: async (id: string) => id === company.id ? company : null,
      update: async (id: string, patch: any) => {
        companyUpdates.push({ id, patch });
        Object.assign(company, patch);
        return company;
      },
    },
    UsuarioAcesso: {
      filter: async (query: any) => query.empresa_id === profile.empresa_id && query.email_normalizado === profile.email_normalizado ? [profile] : [],
    },
    AssinaturaSaaS: {
      filter: async (query: any) => query.status === "inadimplente" && subscription.status === "inadimplente" ? [subscription] : [],
      update: async (id: string, patch: any) => {
        subscriptionUpdates.push({ id, patch });
        Object.assign(subscription, patch);
        return subscription;
      },
    },
    EventoSistema: {
      create: async (data: any) => {
        events.push(data);
        return { id: `event-${events.length}`, ...data };
      },
    },
  };

  const base44: any = {
    auth: {
      me: async () => options.authenticated === false
        ? null
        : ({ id: "platform-admin", role: options.role || "admin", email: "platform@test.com" }),
    },
    asServiceRole: {
      entities,
      integrations: {
        Core: {
          SendEmail: async (payload: any) => {
            if (options.emailFails) throw new Error("mail failed");
            emails.push(payload);
            return { ok: true };
          },
        },
      },
    },
    cleanup() {},
  };

  const deps: any = {
    createClient: () => base44,
    now: options.now || BASE,
    envGet: (name: string) => name === "NEXTOS_PUBLIC_ORIGIN" ? "https://nextflowss.com" : undefined,
    sendEmail: async (payload: any) => {
      if (options.emailFails) throw new Error("mail failed");
      emails.push(payload);
      return { ok: true };
    },
    sendWhatsApp: async (payload: any) => {
      whatsapps.push(payload);
      return options.whatsappResult || { sent: 1, skipped: 0 };
    },
  };

  return { subscription, company, profile, entities, base44, deps, subscriptionUpdates, companyUpdates, events, emails, whatsapps };
}

Deno.test("WhatsApp de cobranca nunca envia para o proprio numero conectado", async () => {
  let fetched = false;
  const result = await sendBillingWhatsApp({
    entities: {
      WhatsAppNotificationDelivery: {
        filter: async () => [],
        create: async () => { throw new Error("nao deveria registrar envio"); },
      },
      WhatsAppConnection: {
        filter: async () => [{
          id: "wa-1",
          empresa_id: "empresa-1",
          status: "connected",
          numero_conectado: "5598999999999",
          notificacoes_habilitadas: true,
          primary: true,
          arquivado: false,
        }],
      },
    },
    empresaId: "empresa-1",
    recipientId: "access-1",
    phone: "(98) 99999-9999",
    notificationKey: "billing:test:self",
    title: "Pagamento pendente",
    message: "Mensagem de teste",
    url: "https://invoice.stripe.com/i/test",
    envGet: () => "",
    fetchImpl: async () => {
      fetched = true;
      return new Response("{}", { status: 200 });
    },
    now: BASE,
  });
  assertEquals(result.selfRecipient, true);
  assertEquals(result.sent, 0);
  assertEquals(fetched, false);
});

Deno.test("pagamento reativa apenas suspensao causada pela inadimplencia", () => {
  assertEquals(canReactivateWorkspaceAfterPayment({ status: "ativa", suspensao_motivo: "" }), true);
  assertEquals(canReactivateWorkspaceAfterPayment({ status: "suspensa", suspensao_motivo: "inadimplencia_saas" }), true);
  assertEquals(canReactivateWorkspaceAfterPayment({ status: "suspensa", suspensao_motivo: "" }), true);
  assertEquals(canReactivateWorkspaceAfterPayment({ status: "suspensa", suspensao_motivo: "administrativa" }), false);
  assertEquals(canReactivateWorkspaceAfterPayment({ status: "suspensa", suspensao_motivo: "assinatura_encerrada" }), false);
});

Deno.test("regua calcula D0, D3, D5 e D7 por horas corridas", () => {
  const source = record();
  assertEquals(dunningStageFor(source, new Date(BASE.getTime() + 1 * 3600000)), "d0");
  assertEquals(dunningStageFor(source, new Date(BASE.getTime() + 72 * 3600000)), "d3");
  assertEquals(dunningStageFor(source, new Date(BASE.getTime() + 120 * 3600000)), "d5");
  assertEquals(dunningStageFor(source, new Date(BASE.getTime() + 168 * 3600000)), "d7");
});

Deno.test("D0 envia aviso e nao suspende workspace", async () => {
  const state = setup({ now: BASE });
  const result = await processSubscriptionDunning(state.base44, state.entities, state.subscription, state.deps);
  assertEquals(result.processed, true);
  assertEquals(result.stage, "d0");
  assertEquals(state.subscription.cobranca_recuperacao_etapa, "d0");
  assertEquals(state.company.status, "ativa");
  assertEquals(state.emails.length, 1);
  assertEquals(state.whatsapps.length, 1);
  assert(String(state.emails[0].body).includes("Regularizar pagamento"));
  assertEquals(state.whatsapps[0].linkLabel, "Regularizar pagamento");
});

Deno.test("D3 e D5 avancam uma vez sem suspender", async () => {
  const d3 = setup({
    now: new Date(BASE.getTime() + 72 * 3600000),
    record: record({ cobranca_recuperacao_etapa: "d0" }),
  });
  const result3 = await processSubscriptionDunning(d3.base44, d3.entities, d3.subscription, d3.deps);
  assertEquals(result3.stage, "d3");
  assertEquals(d3.company.status, "ativa");

  const d5 = setup({
    now: new Date(BASE.getTime() + 120 * 3600000),
    record: record({ cobranca_recuperacao_etapa: "d3" }),
  });
  const result5 = await processSubscriptionDunning(d5.base44, d5.entities, d5.subscription, d5.deps);
  assertEquals(result5.stage, "d5");
  assertEquals(d5.company.status, "ativa");
  assert(String(d5.emails[0].subject).includes("suspensão"));
});

Deno.test("D7 suspende mesmo se canais de aviso falharem", async () => {
  const state = setup({
    now: new Date(BASE.getTime() + 168 * 3600000),
    record: record({ cobranca_recuperacao_etapa: "d5" }),
    emailFails: true,
    whatsappResult: { sent: 0, skipped: 1 },
  });
  const result = await processSubscriptionDunning(state.base44, state.entities, state.subscription, state.deps);
  assertEquals(result.processed, true);
  assertEquals(result.stage, "d7");
  assertEquals(result.suspended, true);
  assertEquals(state.company.status, "suspensa");
  assertEquals(state.company.suspensao_motivo, "inadimplencia_saas");
  assertEquals(state.subscription.cobranca_recuperacao_etapa, "d7");
  assert(state.events.some((item) => item.acao === "saas_billing_workspace_suspended"));
});

Deno.test("mesma etapa e idempotente e nao duplica aviso", async () => {
  const state = setup({
    now: new Date(BASE.getTime() + 80 * 3600000),
    record: record({ cobranca_recuperacao_etapa: "d3" }),
  });
  const result = await processSubscriptionDunning(state.base44, state.entities, state.subscription, state.deps);
  assertEquals(result.processed, false);
  assertEquals(result.reason, "stage_already_processed");
  assertEquals(state.emails.length, 0);
  assertEquals(state.whatsapps.length, 0);
  assertEquals(state.subscriptionUpdates.length, 0);
});

Deno.test("falha de entrega antes do D7 fica pendente para retry", async () => {
  const state = setup({
    now: new Date(BASE.getTime() + 72 * 3600000),
    record: record({ cobranca_recuperacao_etapa: "d0" }),
    emailFails: true,
    whatsappResult: { sent: 0, skipped: 1 },
  });
  const result = await processSubscriptionDunning(state.base44, state.entities, state.subscription, state.deps);
  assertEquals(result.processed, false);
  assertEquals(result.reason, "delivery_failed");
  assertEquals(state.subscription.cobranca_recuperacao_etapa, "d0");
  assertEquals(state.company.status, "ativa");
});

Deno.test("recuperacao limpa a regua e marca pagamento recuperado", () => {
  const timestamp = "2026-10-08T12:01:00.000Z";
  const result = recoveryPatch(record({
    cobranca_recuperacao_etapa: "d7",
    cobranca_suspensa_em: "2026-10-08T12:00:00.000Z",
  }), timestamp);
  assertEquals(result.hadDelinquency, true);
  assertEquals(result.patch.cobranca_recuperacao_etapa, "nenhuma");
  assertEquals(result.patch.inadimplencia_desde, "");
  assertEquals(result.patch.cobranca_suspensa_em, "");
  assertEquals(result.patch.cobranca_recuperada_em, timestamp);
});

function request(mode = "scheduled_saas_billing_dunning") {
  return new Request("https://nextflowss.com/api/processSaaSBillingDunning", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode }),
  });
}

Deno.test("job agendado exige admin", async () => {
  const unauthenticated = setup({ authenticated: false });
  const first = await handleRequest(request(), unauthenticated.deps);
  assertEquals(first.status, 401);

  const nonAdmin = setup({ role: "user" });
  const second = await handleRequest(request(), nonAdmin.deps);
  assertEquals(second.status, 403);
});

Deno.test("job agendado processa apenas assinaturas inadimplentes", async () => {
  const state = setup({
    now: new Date(BASE.getTime() + 120 * 3600000),
    record: record({ cobranca_recuperacao_etapa: "d3" }),
  });
  const response = await handleRequest(request(), state.deps);
  const payload = await response.json() as any;
  assertEquals(response.status, 200);
  assertEquals(payload.checked, 1);
  assertEquals(payload.processed, 1);
  assertEquals(state.subscription.cobranca_recuperacao_etapa, "d5");
});
