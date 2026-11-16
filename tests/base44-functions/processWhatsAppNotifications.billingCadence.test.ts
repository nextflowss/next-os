import {
  canSendInternalNotificationNow,
  internalNotificationEventSince,
  isBillingBusinessWindow,
  portalFinanceReminderStage,
} from "../../base44/functions/processWhatsAppNotifications/handler.ts";

function eq(actual: unknown, expected: unknown, message = "") {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message || `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function at(date: string) {
  return new Date(`${date}T12:00:00-03:00`);
}

function atTime(date: string, time: string) {
  return new Date(`${date}T${time}:00-03:00`);
}

Deno.test("régua de cobrança não notifica antes nem no dia do vencimento", () => {
  eq(portalFinanceReminderStage("2026-11-05", at("2026-11-04")), null);
  eq(portalFinanceReminderStage("2026-11-05", at("2026-11-05")), null);
});

Deno.test("régua mantém a mesma chave durante a janela e pausa no fim de semana", () => {
  eq(portalFinanceReminderStage("2026-11-05", at("2026-11-06"))?.key, "late1");
  eq(portalFinanceReminderStage("2026-11-05", at("2026-11-07")), null);
  eq(portalFinanceReminderStage("2026-11-05", at("2026-11-09"))?.key, "late1");
});

Deno.test("régua libera novos lembretes apenas nos estágios 5, 10, 20 e 30 dias, respeitando próximo dia útil", () => {
  eq(portalFinanceReminderStage("2026-11-05", at("2026-11-10"))?.key, "late5");
  eq(portalFinanceReminderStage("2026-11-05", at("2026-11-16"))?.key, "late10");
  eq(portalFinanceReminderStage("2026-11-05", at("2026-11-25"))?.key, "late20");
  eq(portalFinanceReminderStage("2026-11-05", at("2026-12-07"))?.key, "late30");
});

Deno.test("depois de 30 dias a régua repete no máximo a cada 15 dias", () => {
  eq(portalFinanceReminderStage("2026-10-01", at("2026-11-13"))?.key, "late30");
  eq(portalFinanceReminderStage("2026-10-01", at("2026-11-16"))?.key, "late45");
  eq(portalFinanceReminderStage("2026-10-01", at("2026-11-27"))?.key, "late45");
  eq(portalFinanceReminderStage("2026-10-01", at("2026-12-01"))?.key, "late60");
});

Deno.test("cobrança ao cliente só pode sair entre 08:00 e 18:00", () => {
  eq(isBillingBusinessWindow(atTime("2026-11-06", "07:59")), false);
  eq(isBillingBusinessWindow(atTime("2026-11-06", "08:00")), true);
  eq(isBillingBusinessWindow(atTime("2026-11-06", "17:59")), true);
  eq(isBillingBusinessWindow(atTime("2026-11-06", "18:00")), false);
  eq(portalFinanceReminderStage("2026-11-01", atTime("2026-11-06", "00:01")), null);
});

Deno.test("cobrança não sai sábado nem domingo", () => {
  eq(isBillingBusinessWindow(atTime("2026-11-07", "10:00")), false);
  eq(isBillingBusinessWindow(atTime("2026-11-08", "10:00")), false);
  eq(portalFinanceReminderStage("2026-11-01", atTime("2026-11-07", "10:00")), null);
});

Deno.test("cobrança não sai em feriado nacional", () => {
  eq(isBillingBusinessWindow(atTime("2026-11-20", "10:00")), false);
  eq(isBillingBusinessWindow(atTime("2026-12-25", "10:00")), false);
  eq(portalFinanceReminderStage("2026-11-01", atTime("2026-11-20", "10:00")), null);
});

Deno.test("empresa pode acrescentar feriados estaduais e municipais", () => {
  const local = ["2026-11-06"];
  eq(isBillingBusinessWindow(atTime("2026-11-06", "10:00"), local), false);
  eq(portalFinanceReminderStage("2026-11-01", atTime("2026-11-06", "10:00"), local), null);
});

Deno.test("notificações internas automáticas respeitam a mesma janela comercial", () => {
  const finance = { type: "financeiro", title: "Cobrança continua em atraso" };
  const task = { type: "tarefa", title: "Tarefa continua atrasada" };
  const approval = { type: "entregavel_aprovacao_pendente", title: "Cliente ainda não aprovou o vídeo" };

  eq(canSendInternalNotificationNow(finance, atTime("2026-11-08", "00:00")), false);
  eq(canSendInternalNotificationNow(task, atTime("2026-11-08", "10:00")), false);
  eq(canSendInternalNotificationNow(approval, atTime("2026-11-09", "07:59")), false);
  eq(canSendInternalNotificationNow(finance, atTime("2026-11-09", "08:00")), true);
  eq(canSendInternalNotificationNow(task, atTime("2026-11-09", "17:59")), true);
  eq(canSendInternalNotificationNow(approval, atTime("2026-11-09", "18:00")), false);
});

Deno.test("agenda interna nunca rompe o silencio comercial, mesmo com compromisso proximo", () => {
  const twoHourRecording = { type: "agenda_gravacao", title: "Gravação em 2 horas" };
  const dayBeforeRecording = { type: "agenda_gravacao", title: "Gravação amanhã" };
  const meetingSoon = { type: "agenda", title: "Reunião em breve" };

  eq(canSendInternalNotificationNow(twoHourRecording, atTime("2026-11-08", "07:00")), false);
  eq(canSendInternalNotificationNow(meetingSoon, atTime("2026-11-08", "07:00")), false);
  eq(canSendInternalNotificationNow(dayBeforeRecording, atTime("2026-11-08", "07:00")), false);
});

Deno.test("eventos criados no silêncio sobrevivem até o próximo dia útil", () => {
  eq(
    internalNotificationEventSince(atTime("2026-11-08", "12:00")),
    "2026-11-06T21:00:00.000Z",
  );
  eq(
    internalNotificationEventSince(atTime("2026-11-09", "08:00")),
    "2026-11-06T21:00:00.000Z",
  );
  eq(
    internalNotificationEventSince(atTime("2026-11-10", "08:00")),
    "2026-11-09T21:00:00.000Z",
  );
});
