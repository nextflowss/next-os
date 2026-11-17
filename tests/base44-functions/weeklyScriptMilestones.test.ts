import {
  addOperationalBusinessDays, buildWeeklyScriptPlan, cycleVideoTotal,
} from "../../base44/shared/weekly-script-milestones.ts";
import { eventNotification, weeklyRoteiroReminder } from "../../base44/functions/processWhatsAppNotifications/handler.ts";
import { handleRequest } from "../../base44/functions/manageWeeklyScripts/handler.ts";

function assert(value: unknown, message = "assertion failed"): asserts value {
  if (!value) throw new Error(message);
}
function eq(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}
const cycle = {
  id: "cycle-1", empresa_id: "company-1", cliente_id: "client-1",
  produto_id: "catalog-1", status_do_ciclo: "em_andamento",
  periodo_inicio: "2026-11-03", periodo_fim: "2026-12-02", prazo_do_mes: "2026-12-02",
};
const product = { id: "catalog-1", empresa_id: "company-1", nome_produto: "Plano 4 Reels", qtd_videos: 4 };
const tasks = [
  { id: "brief-1", empresa_id: "company-1", ciclo_mensal_id: cycle.id, tipo: "briefing", ordem: 1, status: "pendente" },
  { id: "plan-1", empresa_id: "company-1", ciclo_mensal_id: cycle.id, tipo: "planejamento", ordem: 2, status: "pendente" },
  { id: "script-1", empresa_id: "company-1", ciclo_mensal_id: cycle.id, tipo: "roteiro", ordem: 3, status: "pendente", responsavel_id: "planner-1" },
  { id: "schedule-1", empresa_id: "company-1", ciclo_mensal_id: cycle.id, tipo: "gravacao", ordem: 4, status: "pendente", responsavel_id: "camera-1" },
  { id: "recording-1", empresa_id: "company-1", ciclo_mensal_id: cycle.id, tipo: "gravacao", ordem: 5, status: "pendente", responsavel_id: "camera-1" },
];
const baseInput = () => ({ cycle, product, tasks, pieces: [], generations: [], manual: [] });

Deno.test("briefing e pautas vencem 3 dias uteis depois da abertura", () => {
  const plan = buildWeeklyScriptPlan(baseInput());
  eq(plan.briefingDue, "2026-11-06");
  eq(plan.items[0].due, "2026-11-10");
  eq(plan.items[0].needsReplan, true);
  eq(plan.items.map((item) => item.week), [1, 2, 3, 4]);
  eq(plan.items[1].due, "2026-11-12");
  eq(addOperationalBusinessDays("2026-11-13", 3), "2026-11-18");
  eq(addOperationalBusinessDays("2026-11-18", 2, ["2026-11-19"]), "2026-11-24");
});

Deno.test("roteiros adiantados contam individualmente, mesmo sem PDF e com aprovacao parcial", () => {
  const input = baseInput();
  input.generations = [{
    id: "gen-4", empresa_id: "company-1", ciclo_mensal_id: "cycle-1", cliente_id: "client-1",
    quantidade_roteiros: 4, gerado_em: "2026-11-05T13:00:00Z", aprovacao_cliente_status: "aguardando_cliente",
  }];
  input.manual = [1, 2].map((index) => ({
    id: `manual-${index}`, empresa_id: "company-1", ciclo_mensal_id: "cycle-1",
    indice_video: index, status: "liberado",
  }));
  const plan = buildWeeklyScriptPlan(input);
  eq(plan.total, 4);
  eq(plan.generatedCount, 4);
  eq(plan.releasedCount, 2);
  eq(plan.pendingCount, 2);
  eq(plan.ready, false);
  eq(plan.items.filter((item) => !item.released).map((item) => item.index), [3, 4]);
  eq(plan.items.filter((item) => !item.released).map((item) => item.state), ["gerado", "gerado"]);
  // A producao antecipada deve permanecer pronta na virada das semanas.
  assert(plan.items[0].released && plan.items[1].released);
});

Deno.test("roteiros aprovados em lotes marcam os indices corretos e ignoram revisao posterior", () => {
  const input = baseInput();
  input.generations = [
    { id: "g1", empresa_id: "company-1", ciclo_mensal_id: "cycle-1", quantidade_roteiros: 2,
      gerado_em: "2026-11-04", aprovacao_cliente_status: "aprovado", aprovacao_cliente_em: "2026-11-05" },
    { id: "g2", empresa_id: "company-1", ciclo_mensal_id: "cycle-1", quantidade_roteiros: 2,
      gerado_em: "2026-11-06", aprovacao_cliente_status: "aguardando_cliente" },
  ];
  const plan = buildWeeklyScriptPlan(input);
  eq(plan.releasedCount, 2);
  eq(plan.items.filter((item) => item.generationId === "g1").map((item) => item.index), [1, 2]);
  input.generations[0].ultima_revisao_em = "2026-11-07";
  eq(buildWeeklyScriptPlan(input).releasedCount, 0);
});

function entity<T extends Record<string, any>>(rows: T[]) {
  return {
    async get(id: string) { return rows.find((row) => row.id === id) || null; },
    async filter(filter: Record<string, unknown>) {
      return rows.filter((row) => Object.entries(filter).every(([key, value]) => row[key] === value));
    },
    async create(patch: T) { const row = { id: `created-${rows.length + 1}`, ...patch } as T; rows.push(row); return row; },
    async update(id: string, patch: Partial<T>) {
      const row = rows.find((item) => item.id === id);
      if (!row) throw new Error("not found");
      Object.assign(row, patch);
      return row;
    },
  };
}
function backend(role = "producao", actorId = "planner-1") {
  const manual: any[] = [];
  const events: any[] = [];
  const taskRows = tasks.map((item) => ({ ...item }));
  const entities = {
    CicloMensal: entity([{ ...cycle }]),
    Catalogo: entity([{ ...product }]),
    Empresa: entity([{ id: "company-1", status: "ativa" }]),
    Tarefa: entity(taskRows),
    PecaConteudo: entity([] as any[]),
    RoteiroGeracao: entity([] as any[]),
    RoteiroControle: entity(manual),
    EventoSistema: entity(events),
  };
  const dependencies = {
    createClient: () => ({
      auth: { me: async () => ({ id: "session-1" }) },
      asServiceRole: { entities },
      cleanup() {},
    }),
    resolveProfile: async () => ({
      allowed: true,
      rawProfile: { id: actorId, user_id: actorId, papel: role, empresa_id: "company-1",
        status: "ativo", empresa_plano: "business", modulos_habilitados: ["tarefas", "roteiros_ia"] },
    }),
    now: () => new Date("2026-11-06T10:00:00-03:00"),
  } as any;
  async function call(operation: string, index = 0, cycleId = "cycle-1") {
    return handleRequest(new Request("https://nextos.test/manageWeeklyScripts", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation, index, cycleId }),
    }), dependencies);
  }
  return { call, manual, events, taskRows, entities };
}

Deno.test("falha parcial no evento pode ser retomada sem duplicar liberacao ou aviso", async () => {
  const b = backend();
  await b.call("confirm_generated", 1);
  const originalCreate = b.entities.EventoSistema.create;
  let failOnce = true;
  b.entities.EventoSistema.create = async (payload: any) => {
    if (failOnce) { failOnce = false; throw new Error("falha temporaria no evento"); }
    return originalCreate(payload);
  };
  const initial = await b.call("release", 1);
  eq(initial.status, 200);
  eq((await initial.json()).notificationQueued, false);
  eq(b.manual.length, 1);
  eq(b.events.length, 0);
  const beforeRetry = await b.call("list");
  eq((await beforeRetry.json()).items[0].handoffEventPending, true);
  const retry = await b.call("release", 1);
  eq(retry.status, 200);
  eq((await retry.json()).notificationQueued, true);
  eq(b.manual.length, 1);
  eq(b.events.length, 1);
  const afterRetry = await b.call("list");
  eq((await afterRetry.json()).items[0].handoffEventPending, false);
  const again = await b.call("release", 1);
  eq((await again.json()).idempotent, true);
  eq(b.events.length, 1);
});

Deno.test("nao libera para gravacao sem um videomaker responsavel", async () => {
  const b = backend();
  for (const task of b.taskRows) if (task.tipo === "gravacao") {
    task.responsavel_id = "";
  }
  await b.call("confirm_generated", 1);
  eq((await b.call("release", 1)).status, 409);
  eq(b.events.length, 0);
});

Deno.test("confirmar fora do sistema sem PDF nao dispara aviso e liberar envia uma unica vez", async () => {
  const b = backend();
  const first = await b.call("release", 1);
  eq(first.status, 409);
  const confirm = await b.call("confirm_generated", 1);
  eq(confirm.status, 200);
  eq(b.events.length, 0);
  const release = await b.call("release", 1);
  eq(release.status, 200);
  const result = await release.json();
  eq(result.releasedCount, 1);
  eq(result.generatedCount, 1);
  eq(result.notificationQueued, true);
  eq(b.events.length, 1);
  eq(b.events[0].comando, "roteiro_individual_liberado");
  const payload = JSON.parse(b.events[0].dados_posteriores);
  eq(payload.responsaveis_gravacao_ids, ["camera-1"]);
  eq(payload.indice_video, 1);
  eq(payload.prazo_gravacao, "2026-11-05");
  const duplicate = await b.call("release", 1);
  eq((await duplicate.json()).idempotent, true);
  eq(b.events.length, 1);
  eq(b.manual.length, 1);
});

Deno.test("apenas administrador ou responsavel da pauta pode liberar, nunca outro tenant", async () => {
  const other = backend("edicao", "editor-2");
  eq((await other.call("confirm_generated", 1)).status, 403);
  eq(other.manual.length, 0);
  const wrong = backend();
  eq((await wrong.call("list", 0, "cycle-outra-empresa")).status, 404);
  eq(wrong.events.length, 0);
});

Deno.test("notificacao de roteiro liberado vai ao videomaker com prazo individual e sem periodo", () => {
  const lookups: any = {
    clients: new Map([["client-1", { nome_fantasia: "Dgustar" }]]),
    cycles: new Map([["cycle-1", cycle]]), projects: new Map(),
    pieces: new Map(), tasks: new Map(), scripts: new Map(), contracts: new Map(),
    taskList: tasks,
  };
  const event = {
    id: "event-1", entidade: "RoteiroControle", comando: "roteiro_individual_liberado",
    registro_id: "manual-1", correlation_id: "script-ready:company-1:cycle-1:1",
    data_evento: "2026-11-06T13:00:00Z",
    dados_posteriores: JSON.stringify({
      ciclo_mensal_id: "cycle-1", cliente_id: "client-1", indice_video: 1,
      titulo: "Vídeo 1", prazo_gravacao: "2026-11-12", responsaveis_gravacao_ids: ["camera-1"],
      tarefa_gravacao_id: "schedule-1",
    }),
  };
  const notification = eventNotification(event, lookups);
  eq(notification.ownerIds, ["camera-1"]);
  assert(notification.message.includes("Cliente: Dgustar"));
  assert(notification.message.includes("Prazo da gravação: 12/11"));
  assert(notification.message.includes("entrar em contato"));
  assert(!notification.message.includes("Período"));
});

Deno.test("roteiros das semanas seguintes so cobram quando o prazo chegar e param apos liberacao", () => {
  const plan = buildWeeklyScriptPlan(baseInput());
  const lookups: any = { clients: new Map(), cycles: new Map([["cycle-1", cycle]]) };
  const before = new Date("2026-11-05T08:10:00-03:00");
  eq(weeklyRoteiroReminder(plan.items[3], cycle.id, ["planner-1"], before, lookups), null);
  const due = new Date("2026-11-25T08:10:00-03:00");
  const item = weeklyRoteiroReminder(plan.items[3], cycle.id, ["planner-1"], due, lookups);
  assert(item);
  assert(item.message.includes("Vídeo 4"));
  assert(!item.message.includes("Período"));
  eq(weeklyRoteiroReminder({ ...plan.items[3], released: true }, cycle.id, ["planner-1"], due, lookups), null);
});
