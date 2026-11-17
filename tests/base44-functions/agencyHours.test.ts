import {
  DEFAULT_AGENCY_HOURS, normalizeAgencyHours, validateAgencyHours,
} from "../../base44/shared/agency-hours.ts";
import {
  isAgencyBusinessWindow, isBillingBusinessWindow, canSendInternalNotificationNow,
  internalNotificationEventSince,
} from "../../base44/functions/processWhatsAppNotifications/handler.ts";
import { handleRequest as handleAgencyHours } from "../../base44/functions/manageAgencyHours/handler.ts";

function eq(a: unknown, b: unknown) {
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    throw new Error(`Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`);
  }
}
function expect(value: unknown, message: string) {
  if (!value) throw new Error(message);
}
function when(date: string, hour: string) {
  return new Date(`${date}T${hour}:00-03:00`);
}
function customHours() {
  return {
    days: DEFAULT_AGENCY_HOURS.days.map((day, index) => ({
      ...day,
      ...(index === 1 ? { start: "10:00", end: "16:00" } : {}),
      ...(index === 6 ? { enabled: true, start: "09:00", end: "12:00" } : {}),
    })),
  };
}

Deno.test("sem configuracao conserva o expediente antigo de segunda a sexta, 8h as 18h", () => {
  const defaults = normalizeAgencyHours(null);
  eq(defaults.days.length, 7);
  eq(isAgencyBusinessWindow(when("2026-11-16", "08:00")), true);
  eq(isAgencyBusinessWindow(when("2026-11-16", "17:59")), true);
  eq(isAgencyBusinessWindow(when("2026-11-16", "18:00")), false);
  eq(isAgencyBusinessWindow(when("2026-11-15", "10:00")), false);
});

Deno.test("expediente individual por empresa aceita segunda 10h-16h e sabado aberto", () => {
  const hours = customHours();
  eq(isAgencyBusinessWindow(when("2026-11-16", "09:59"), [], hours), false);
  eq(isAgencyBusinessWindow(when("2026-11-16", "10:00"), [], hours), true);
  eq(isAgencyBusinessWindow(when("2026-11-16", "16:00"), [], hours), false);
  eq(isAgencyBusinessWindow(when("2026-11-21", "10:00"), [], hours), true);
  eq(isAgencyBusinessWindow(when("2026-11-22", "10:00"), [], hours), false);
  eq(canSendInternalNotificationNow({ type: "tarefa" }, when("2026-11-21", "10:00"), [], JSON.stringify(hours)), true);
  eq(canSendInternalNotificationNow({ type: "tarefa" }, when("2026-11-21", "13:00"), [], JSON.stringify(hours)), false);
});

Deno.test("feriados da empresa e nacionais suspendem operacao", () => {
  const hours = customHours();
  eq(isAgencyBusinessWindow(when("2026-11-17", "12:00"), ["2026-11-17"], hours), false);
  eq(isAgencyBusinessWindow(when("2026-11-20", "10:00"), [], hours), false);
});

Deno.test("regra rigida de cobranca nao depende do horario escolhido pela agencia", () => {
  const hours = customHours();
  eq(isAgencyBusinessWindow(when("2026-11-16", "09:00"), [], hours), false);
  eq(isBillingBusinessWindow(when("2026-11-16", "09:00")), true);
  eq(isAgencyBusinessWindow(when("2026-11-21", "10:00"), [], hours), true);
  eq(isBillingBusinessWindow(when("2026-11-21", "10:00")), false);
});

Deno.test("eventos de fim de semana aguardam fechamento configurado do ultimo expediente", () => {
  const hours = customHours();
  eq(internalNotificationEventSince(when("2026-11-23", "10:05"), [], hours),
    new Date("2026-11-21T12:00:00-03:00").toISOString());
});

Deno.test("validador impede horas iguais, invertidas e horario ilegivel", () => {
  const invalid = customHours();
  invalid.days[1].start = "17:00";
  let rejected = false;
  try { validateAgencyHours(invalid); } catch { rejected = true; }
  expect(rejected, "intervalo invertido nao pode ser salvo");
  invalid.days[1].start = "10:00";
  invalid.days[1].end = "10:00";
  rejected = false;
  try { validateAgencyHours(invalid); } catch { rejected = true; }
  expect(rejected, "intervalo zero nao pode ser salvo");
  invalid.days[1].end = "30:00";
  rejected = false;
  try { validateAgencyHours(invalid); } catch { rejected = true; }
  expect(rejected, "hora invalida nao pode ser salva");
  eq(normalizeAgencyHours("{json-invalido").days, DEFAULT_AGENCY_HOURS.days);
});

function testBackend(papel = "admin", empresaId = "tenant-a") {
  const company = { id: empresaId, status: "ativa", arquivado: false, horarios_funcionamento: "" };
  const calls: any[] = [];
  const entities = {
    Empresa: {
      async get(id: string) { return id === empresaId ? company : null; },
      async update(id: string, patch: any) {
        expect(id === empresaId, "tentativa de gravar fora do tenant");
        calls.push({ id, patch });
        Object.assign(company, patch);
        return company;
      },
    },
  };
  const dependencies = {
    createClient: () => ({
      auth: { me: async () => ({ id: "user-a", role: "user" }) },
      asServiceRole: { entities },
      cleanup() {},
    }),
    resolveProfile: async () => ({
      allowed: true,
      rawProfile: { empresa_id: empresaId, papel },
    }),
  } as any;
  const invoke = (operation: string, hours?: unknown) => handleAgencyHours(
    new Request("https://nextos.test/manageAgencyHours", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation, hours }),
    }), dependencies);
  return { invoke, company, calls };
}

Deno.test("administrador salva e le horarios persistidos e atualizacao identica e idempotente", async () => {
  const s = testBackend();
  const initial = await s.invoke("get");
  eq(initial.status, 200);
  eq((await initial.json()).hours.days[0].enabled, false);
  const saved = await s.invoke("save", customHours());
  eq(saved.status, 200);
  eq(s.calls.length, 1);
  const reloaded = await s.invoke("get");
  eq((await reloaded.json()).hours.days[6].enabled, true);
  const same = await s.invoke("save", customHours());
  eq(same.status, 200);
  eq(s.calls.length, 1);
});

Deno.test("perfil nao administrador nao pode ler ou gravar configuracoes de outra empresa", async () => {
  const s = testBackend("producao");
  eq((await s.invoke("get")).status, 403);
  eq((await s.invoke("save", customHours())).status, 403);
  eq(s.calls.length, 0);
});

Deno.test("configuracao invalida nao altera registro existente", async () => {
  const s = testBackend();
  const hours = customHours();
  hours.days[0].end = "01:00";
  hours.days[0].start = "04:00";
  eq((await s.invoke("save", hours)).status, 400);
  eq(s.calls.length, 0);
});
