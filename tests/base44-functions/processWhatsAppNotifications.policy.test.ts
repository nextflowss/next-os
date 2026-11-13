import {
  approvalReminderStage,
  canReceiveInternalItem,
  internalFinanceReminderStage,
  internalTaskReminderStage,
  portalRecordingReminderStage,
} from "../../base44/functions/processWhatsAppNotifications/handler.ts";

function eq(actual: unknown, expected: unknown, message = "") {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message || `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function profile(id: string, papel: string, supervisor = false) {
  return { id, user_id: `user-${id}`, papel, whatsapp_supervisor_geral: supervisor };
}

function at(dateTime: string) {
  return new Date(dateTime);
}

Deno.test("Admin técnico não recebe geral; supervisor explícito recebe", () => {
  eq(canReceiveInternalItem(profile("admin-tech", "admin"), "admin", { ownerIds: [] }), false);
  eq(canReceiveInternalItem(profile("gestor", "admin", true), "admin", { ownerIds: [] }), true);
  eq(canReceiveInternalItem(profile("admin-owner", "admin"), "admin", { ownerIds: ["admin-owner"] }), false);
});

Deno.test("Produção só recebe item operacional quando está atribuída", () => {
  const prod = profile("prod-1", "producao");
  eq(canReceiveInternalItem(prod, "producao", { ownerIds: ["prod-1"] }), true);
  eq(canReceiveInternalItem(prod, "producao", { ownerIds: ["prod-2"] }), false);
  eq(canReceiveInternalItem(prod, "producao", { ownerIds: [] }), false);
});

Deno.test("Comercial e financeiro recebem fallback apenas do próprio papel", () => {
  const comercial = profile("com-1", "comercial");
  const financeiro = profile("fin-1", "financeiro");
  const producao = profile("prod-1", "producao");

  eq(canReceiveInternalItem(comercial, "comercial", { ownerIds: [], fallbackRole: "comercial" }), true);
  eq(canReceiveInternalItem(financeiro, "financeiro", { ownerIds: [], fallbackRole: "financeiro" }), true);
  eq(canReceiveInternalItem(producao, "producao", { ownerIds: [], fallbackRole: "comercial" }), false);
  eq(canReceiveInternalItem(producao, "producao", { ownerIds: [], fallbackRole: "financeiro" }), false);
});

Deno.test("Atribuição explícita vence fallback de papel", () => {
  const comercial = profile("com-1", "comercial");
  const outroComercial = profile("com-2", "comercial");
  eq(canReceiveInternalItem(comercial, "comercial", { ownerIds: ["com-1"], fallbackRole: "comercial" }), true);
  eq(canReceiveInternalItem(outroComercial, "comercial", { ownerIds: ["com-1"], fallbackRole: "comercial" }), false);
});

Deno.test("Tarefa interna usa estágios sem repetir a cada execução", () => {
  eq(internalTaskReminderStage("2026-11-01", at("2026-11-01T12:00:00-03:00"))?.key, "due0");
  eq(internalTaskReminderStage("2026-11-01", at("2026-11-02T12:00:00-03:00"))?.key, "late1");
  eq(internalTaskReminderStage("2026-11-01", at("2026-11-03T12:00:00-03:00"))?.key, "late1");
  eq(internalTaskReminderStage("2026-11-01", at("2026-11-04T12:00:00-03:00"))?.key, "late3");
  eq(internalTaskReminderStage("2026-11-01", at("2026-11-08T12:00:00-03:00"))?.key, "late7");
  eq(internalTaskReminderStage("2026-11-01", at("2026-11-15T12:00:00-03:00"))?.key, "late14");
});

Deno.test("Cobrança interna avisa no vencimento e depois em 1, 3, 7, 15 e 30 dias", () => {
  eq(internalFinanceReminderStage("2026-11-01", at("2026-11-01T12:00:00-03:00"))?.key, "due0");
  eq(internalFinanceReminderStage("2026-11-01", at("2026-11-02T12:00:00-03:00"))?.key, "late1");
  eq(internalFinanceReminderStage("2026-11-01", at("2026-11-04T12:00:00-03:00"))?.key, "late3");
  eq(internalFinanceReminderStage("2026-11-01", at("2026-11-08T12:00:00-03:00"))?.key, "late7");
  eq(internalFinanceReminderStage("2026-11-01", at("2026-11-16T12:00:00-03:00"))?.key, "late15");
  eq(internalFinanceReminderStage("2026-11-01", at("2026-12-01T12:00:00-03:00"))?.key, "late30");
});

Deno.test("Gravação usa um dia antes no interno e duas horas antes no interno e cliente", () => {
  const knownAt = "2026-11-01T09:00:00-03:00";
  eq(
    portalRecordingReminderStage("2026-11-10", "14:00", knownAt, at("2026-11-09T14:00:00-03:00"), "internal")?.key,
    "day_before",
  );
  eq(
    portalRecordingReminderStage("2026-11-10", "14:00", knownAt, at("2026-11-09T14:00:00-03:00"), "portal"),
    null,
  );
  eq(
    portalRecordingReminderStage("2026-11-10", "14:00", knownAt, at("2026-11-10T12:30:00-03:00"), "internal")?.key,
    "two_hours",
  );
  eq(
    portalRecordingReminderStage("2026-11-10", "14:00", knownAt, at("2026-11-10T12:30:00-03:00"), "portal")?.key,
    "two_hours",
  );
});

Deno.test("Gravação criada muito perto do horário não gera lembrete duplicado", () => {
  eq(
    portalRecordingReminderStage(
      "2026-11-10",
      "14:00",
      "2026-11-10T13:30:00-03:00",
      at("2026-11-10T13:35:00-03:00"),
    ),
    null,
  );
});

Deno.test("Aprovação pendente cobra na entrada, 1, 3, 7 dias e depois semanalmente", () => {
  const started = "2026-11-01T12:00:00-03:00";
  eq(approvalReminderStage(started, at("2026-11-01T13:00:00-03:00")).key, "initial");
  eq(approvalReminderStage(started, at("2026-11-02T12:00:00-03:00")).key, "day1");
  eq(approvalReminderStage(started, at("2026-11-03T12:00:00-03:00")).key, "day1");
  eq(approvalReminderStage(started, at("2026-11-04T12:00:00-03:00")).key, "day3");
  eq(approvalReminderStage(started, at("2026-11-08T12:00:00-03:00")).key, "day7");
  eq(approvalReminderStage(started, at("2026-11-15T12:00:00-03:00")).key, "day14");
});
