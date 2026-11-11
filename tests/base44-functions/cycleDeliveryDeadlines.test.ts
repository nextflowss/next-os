import { buildWeeklyDeliverySchedule, initialTaskDeadline } from "../../base44/shared/cycle-delivery-deadlines.ts";

function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Esperado ${JSON.stringify(expected)}; recebido ${JSON.stringify(actual)}`);
}

const cycle = { periodo_inicio: "2026-11-01", periodo_fim: "2026-11-30", prazo_do_mes: "2026-11-30" };

Deno.test("4 entregaveis viram 1 por semana dentro do ciclo de 30 dias", () => {
  const rows = buildWeeklyDeliverySchedule(cycle, 4);
  equal(rows.map((x) => [x.week, x.recordingDue, x.editingDue, x.deliveryDue]), [
    [1, "2026-11-03", "2026-11-05", "2026-11-07"],
    [2, "2026-11-10", "2026-11-12", "2026-11-14"],
    [3, "2026-11-17", "2026-11-19", "2026-11-21"],
    [4, "2026-11-24", "2026-11-26", "2026-11-28"],
  ]);
});

Deno.test("8 entregaveis viram 2 por semana", () => {
  const rows = buildWeeklyDeliverySchedule(cycle, 8);
  equal(rows.map((x) => x.week), [1,1,2,2,3,3,4,4]);
  equal(rows.filter((x) => x.week === 4).map((x) => x.deliveryDue), ["2026-11-28","2026-11-28"]);
});

Deno.test("6 entregaveis ficam equilibrados 2 2 1 1", () => {
  const rows = buildWeeklyDeliverySchedule(cycle, 6);
  equal([1,2,3,4].map((week) => rows.filter((x) => x.week === week).length), [2,2,1,1]);
});

Deno.test("tarefas principais usam o primeiro marco operacional e nao o fim do ciclo", () => {
  equal([
    initialTaskDeadline(cycle, 1, 4),
    initialTaskDeadline(cycle, 2, 4),
    initialTaskDeadline(cycle, 3, 4),
    initialTaskDeadline(cycle, 4, 4),
    initialTaskDeadline(cycle, 5, 4),
    initialTaskDeadline(cycle, 6, 4),
    initialTaskDeadline(cycle, 7, 4),
  ], [
    "2026-11-01",
    "2026-11-02",
    "2026-11-02",
    "2026-11-02",
    "2026-11-03",
    "2026-11-05",
    "2026-11-07",
  ]);
});
