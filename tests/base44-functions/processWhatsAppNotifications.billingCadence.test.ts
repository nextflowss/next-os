import { portalFinanceReminderStage } from "../../base44/functions/processWhatsAppNotifications/handler.ts";

function eq(actual: unknown, expected: unknown, message = "") {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message || `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function at(date: string) {
  return new Date(`${date}T12:00:00-03:00`);
}

Deno.test("régua de cobrança não notifica antes nem no dia do vencimento", () => {
  eq(portalFinanceReminderStage("2026-11-05", at("2026-11-04")), null);
  eq(portalFinanceReminderStage("2026-11-05", at("2026-11-05")), null);
});

Deno.test("régua mantém a mesma chave durante a janela para impedir spam a cada 5 minutos", () => {
  eq(portalFinanceReminderStage("2026-11-05", at("2026-11-06"))?.key, "late1");
  eq(portalFinanceReminderStage("2026-11-05", at("2026-11-07"))?.key, "late1");
  eq(portalFinanceReminderStage("2026-11-05", at("2026-11-09"))?.key, "late1");
});

Deno.test("régua libera novos lembretes apenas nos estágios 5, 10, 20 e 30 dias", () => {
  eq(portalFinanceReminderStage("2026-11-05", at("2026-11-10"))?.key, "late5");
  eq(portalFinanceReminderStage("2026-11-05", at("2026-11-15"))?.key, "late10");
  eq(portalFinanceReminderStage("2026-11-05", at("2026-11-25"))?.key, "late20");
  eq(portalFinanceReminderStage("2026-11-05", at("2026-12-05"))?.key, "late30");
});

Deno.test("depois de 30 dias a régua repete no máximo a cada 15 dias", () => {
  eq(portalFinanceReminderStage("2026-10-01", at("2026-11-14"))?.key, "late30");
  eq(portalFinanceReminderStage("2026-10-01", at("2026-11-15"))?.key, "late45");
  eq(portalFinanceReminderStage("2026-10-01", at("2026-11-29"))?.key, "late45");
  eq(portalFinanceReminderStage("2026-10-01", at("2026-11-30"))?.key, "late60");
});
