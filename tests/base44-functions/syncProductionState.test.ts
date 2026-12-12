import { handleRequest, type SyncProductionStateDependencies } from "../../base44/functions/syncProductionState/handler.ts";
import { withAccessEntities } from "./access-fixtures.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEquals(actual: unknown, expected: unknown, message?: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message || `Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
  }
}

type Failure = { entity: string; method: string; id?: string; remaining: number };

function setup(options: { user?: any; accessRole?: "admin" | "producao" | "comercial" | "financeiro"; seed?: Record<string, any[]>; failures?: Failure[] } = {}) {
  const names = ["Tarefa", "PecaConteudo", "CicloMensal", "Agenda", "EventoSistema"];
  const stores: Record<string, Map<string, any>> = {};
  const log: string[] = [];
  const failures = options.failures || [];
  let nextId = 1;
  const shouldFail = (entity: string, method: string, id = "") => {
    const failure = failures.find((item) => item.remaining > 0 && item.entity === entity && item.method === method && (!item.id || item.id === id));
    if (!failure) return false;
    failure.remaining -= 1;
    return true;
  };
  const entities = Object.fromEntries(names.map((name) => {
    // A Function exige tenant explícito desde a validação de acesso.
    // Fixtures antigas sem empresa_id retornavam 404 antes de executar a regra.
    const store = new Map((options.seed?.[name] || []).map((record) =>
      [record.id, { empresa_id: "empresa-teste", ...record }]));
    stores[name] = store;
    return [name, {
      get: async (id: string) => {
        const record = store.get(id);
        if (!record) throw new Error("not found");
        return record;
      },
      filter: async (filter: Record<string, unknown>) => [...store.values()].filter((record) => Object.entries(filter).every(([key, value]) => record[key] === value)),
      update: async (id: string, patch: Record<string, unknown>) => {
        log.push(`update:${name}:${id}`);
        if (shouldFail(name, "update", id)) throw Object.assign(new Error("private-token"), { code: "MOCK_WRITE_FAILED" });
        const record = store.get(id);
        if (!record) throw new Error("not found");
        Object.assign(record, patch);
        return record;
      },
      create: async (payload: Record<string, unknown>) => {
        const id = `${name.toLowerCase()}-${nextId++}`;
        const record = { id, ...payload };
        store.set(id, record);
        log.push(`create:${name}:${id}`);
        return record;
      },
    }];
  }));
  const user = options.user === undefined ? { id: "admin-1", email: "admin@next.test", role: "admin" } : options.user;
  const accessRole = options.accessRole || (String(user?.role || "").toLowerCase() === "admin" ? "admin" : "producao");
  const client = {
    auth: { me: async () => user },
    asServiceRole: { entities: withAccessEntities(entities, user, accessRole) },
    cleanup: () => undefined,
  };
  let uuid = 1;
  const dependencies: SyncProductionStateDependencies = {
    createClient: () => client,
    now: () => new Date("2027-04-10T12:00:00.000Z"),
    uuid: () => `request-${uuid++}`,
    log: () => undefined,
  };
  return { stores, log, dependencies };
}

function seed(): Record<string, any[]> {
  return {
    CicloMensal: [{ id: "cycle-1", cliente_id: "client-1", created_by: "owner@next.test", status_do_ciclo: "planejamento", arquivado: false }],
    PecaConteudo: [{ id: "piece-1", ciclo_mensal_id: "cycle-1", cliente_id: "client-1", created_by: "owner@next.test", status_da_peca: "briefing", publicado: false, arquivado: false }],
    Tarefa: [],
    Agenda: [],
    EventoSistema: [],
  };
}

function request(operation: string, body: Record<string, unknown> = {}) {
  return new Request("http://next.test/syncProductionState", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation, ...body }),
  });
}

async function result(response: Response) {
  return { status: response.status, body: await response.json() as Record<string, any> };
}

Deno.test("produção pode recalcular tarefa do workspace mesmo quando outro responsável executa a etapa", async () => {
  const data = seed();
  data.CicloMensal[0].responsavel_id = "outro-responsavel";
  data.CicloMensal[0].responsaveis_ids = ["outro-responsavel"];
  data.Tarefa = [{
    id: "edit",
    ciclo_mensal_id: "cycle-1",
    cliente_id: "client-1",
    tipo: "edicao",
    status: "concluida",
    responsavel_id: "outro-responsavel",
    responsaveis_ids: ["outro-responsavel"],
    created_by: "service@next.test",
    arquivado: false,
  }];
  const state = setup({ user: { id: "prod-user", email: "producao@next.test", role: "user" }, seed: data });
  const response = await result(await handleRequest(request("recalculate_from_task", { taskId: "edit" }), state.dependencies));
  assertEquals(response.status, 200);
  assertEquals(response.body.ok, true);
});

Deno.test("peça sem tarefas normaliza fase legada para produção e replay não cria nova escrita", async () => {
  const state = setup({ seed: seed() });
  const first = await result(await handleRequest(request("recalculate_piece", { pieceId: "piece-1" }), state.dependencies));
  const updatesAfterFirst = state.log.filter((item) => item.startsWith("update:")).length;
  const second = await result(await handleRequest(request("recalculate_piece", { pieceId: "piece-1" }), state.dependencies));
  assertEquals(first.status, 200);
  assertEquals(second.status, 200);
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_da_peca, "producao");
  assertEquals(state.log.filter((item) => item.startsWith("update:")).length, updatesAfterFirst);
});

Deno.test("arquivo final no Drive avança peça sem tarefas para Aguardando cliente e é idempotente", async () => {
  const data = seed();
  data.PecaConteudo[0] = {
    ...data.PecaConteudo[0],
    status_da_peca: "producao",
    link_do_arquivo: "https://drive.google.com/file/d/reel03/view",
    status_override_ativo: false,
  };
  const state = setup({ seed: data });
  const response = await result(await handleRequest(request("recalculate_piece", { pieceId: "piece-1" }), state.dependencies));
  assertEquals(response.status, 200);
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_da_peca, "aguardando_aprovacao");
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_automatico_calculado, "aguardando_aprovacao");
  const count = state.log.filter((entry) => entry === "update:PecaConteudo:piece-1").length;
  await handleRequest(request("recalculate_piece", { pieceId: "piece-1" }), state.dependencies);
  assertEquals(state.log.filter((entry) => entry === "update:PecaConteudo:piece-1").length, count);
});

Deno.test("arquivo bruto ou PDF de roteiro não dispara aprovação do vídeo", async () => {
  const data = seed();
  data.PecaConteudo[0] = {
    ...data.PecaConteudo[0],
    status_da_peca: "producao",
    link_brutos: "https://drive.google.com/file/d/raw/view",
    roteiro_drive_url: "https://drive.google.com/file/d/pdf-roteiro/view",
  };
  const state = setup({ seed: data });
  await handleRequest(request("recalculate_piece", { pieceId: "piece-1" }), state.dependencies);
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_da_peca, "producao");
});

Deno.test("aprovação humana é preservada mesmo com arquivo final", async () => {
  const data = seed();
  data.PecaConteudo[0] = {
    ...data.PecaConteudo[0],
    status_da_peca: "aprovado",
    status_override_ativo: false,
    link_do_arquivo: "https://drive.google.com/file/d/final/view",
  };
  const state = setup({ seed: data });
  await handleRequest(request("recalculate_piece", { pieceId: "piece-1" }), state.dependencies);
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_da_peca, "aprovado");
});

Deno.test("override manual conserva Produção até Retomar automático mesmo com arquivo final", async () => {
  const data = seed();
  data.PecaConteudo[0] = {
    ...data.PecaConteudo[0],
    status_da_peca: "producao",
    status_override_ativo: true,
    status_source: "manual",
    link_do_arquivo: "https://drive.google.com/file/d/final/view",
  };
  const state = setup({ seed: data });
  await handleRequest(request("recalculate_piece", { pieceId: "piece-1" }), state.dependencies);
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_da_peca, "producao");
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_automatico_calculado, "aguardando_aprovacao");
  await handleRequest(request("resume_automatic_status", { entity: "piece", id: "piece-1" }), state.dependencies);
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_da_peca, "aguardando_aprovacao");
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_override_ativo, false);
});

Deno.test("tarefas pendentes, iniciadas e produÃ§Ã£o concluÃ­da projetam as etapas da peÃ§a", async () => {
  const data = seed();
  data.Tarefa = [
    { id: "plan", ciclo_mensal_id: "cycle-1", peca_conteudo_id: "piece-1", cliente_id: "client-1", tipo: "roteiro", status: "pendente", arquivado: false },
    { id: "edit", ciclo_mensal_id: "cycle-1", peca_conteudo_id: "piece-1", cliente_id: "client-1", tipo: "edicao", status: "pendente", arquivado: false },
  ];
  const state = setup({ seed: data });
  await handleRequest(request("recalculate_piece", { pieceId: "piece-1" }), state.dependencies);
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_da_peca, "producao");
  state.stores.Tarefa.get("edit").status = "em_andamento";
  await handleRequest(request("recalculate_piece", { pieceId: "piece-1" }), state.dependencies);
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_da_peca, "producao");
  state.stores.Tarefa.get("plan").status = "concluida";
  state.stores.Tarefa.get("edit").status = "concluida";
  await handleRequest(request("recalculate_piece", { pieceId: "piece-1" }), state.dependencies);
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_da_peca, "aguardando_aprovacao");
});

Deno.test("replay apÃ³s mudanÃ§a automÃ¡tica de status tambÃ©m nÃ£o reescreve", async () => {
  const data = seed();
  data.Tarefa = [{ id: "prod", ciclo_mensal_id: "cycle-1", peca_conteudo_id: "piece-1", cliente_id: "client-1", tipo: "producao", status: "em_andamento", arquivado: false }];
  const state = setup({ seed: data });
  await handleRequest(request("recalculate_piece", { pieceId: "piece-1" }), state.dependencies);
  const updates = state.log.filter((item) => item.startsWith("update:")).length;
  await handleRequest(request("recalculate_piece", { pieceId: "piece-1" }), state.dependencies);
  assertEquals(state.log.filter((item) => item.startsWith("update:")).length, updates);
});

Deno.test("revisÃ£o concluÃ­da aguarda aprovaÃ§Ã£o sem aprovar automaticamente", async () => {
  const data = seed();
  data.Tarefa = [
    { id: "prod", ciclo_mensal_id: "cycle-1", peca_conteudo_id: "piece-1", cliente_id: "client-1", tipo: "producao", status: "concluida", arquivado: false },
    { id: "review", ciclo_mensal_id: "cycle-1", peca_conteudo_id: "piece-1", cliente_id: "client-1", tipo: "revisao", status: "concluida", arquivado: false },
    { id: "approval", ciclo_mensal_id: "cycle-1", peca_conteudo_id: "piece-1", cliente_id: "client-1", tipo: "aprovacao", status: "concluida", arquivado: false },
  ];
  const state = setup({ seed: data });
  await handleRequest(request("recalculate_piece", { pieceId: "piece-1" }), state.dependencies);
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_da_peca, "aguardando_aprovacao");
});

Deno.test("gate de aprovaÃ§Ã£o e publicaÃ§Ã£o exige evento humano do command corrente", async () => {
  const data = seed();
  data.Tarefa = [{ id: "approval", ciclo_mensal_id: "cycle-1", peca_conteudo_id: "piece-1", cliente_id: "client-1", tipo: "aprovacao", status: "concluida", arquivado: false }];
  data.EventoSistema = [{ id: "event-1", entidade: "Tarefa", registro_id: "approval", comando: "ConcluirTarefa", origem: "usuario", correlation_id: "correlation-1" }];
  const state = setup({ seed: data });
  await handleRequest(request("recalculate_from_task", { taskId: "approval", correlationId: "correlation-1" }), state.dependencies);
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_da_peca, "aprovado");

  state.stores.Tarefa.set("publication", { id: "publication", empresa_id: "empresa-teste", ciclo_mensal_id: "cycle-1", peca_conteudo_id: "piece-1", cliente_id: "client-1", tipo: "publicacao", status: "concluida", arquivado: false });
  state.stores.EventoSistema.set("event-2", { id: "event-2", empresa_id: "empresa-teste", entidade: "Tarefa", registro_id: "publication", comando: "ConcluirTarefa", origem: "usuario", correlation_id: "correlation-2", data_evento: "2027-04-10T12:01:00.000Z" });
  await handleRequest(request("recalculate_from_task", { taskId: "publication", correlationId: "correlation-2" }), state.dependencies);
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_da_peca, "publicado");
  assertEquals(state.stores.PecaConteudo.get("piece-1").publicado, true);
});

Deno.test("evento da Central IA nÃ£o atravessa gate humano", async () => {
  const data = seed();
  data.Tarefa = [{ id: "approval", ciclo_mensal_id: "cycle-1", peca_conteudo_id: "piece-1", cliente_id: "client-1", tipo: "aprovacao", status: "concluida", arquivado: false }];
  data.EventoSistema = [
    { id: "event-0", entidade: "Tarefa", registro_id: "approval", comando: "ConcluirTarefa", origem: "usuario", correlation_id: "old-human-correlation", data_evento: "2027-04-10T10:00:00.000Z" },
    { id: "event-1", entidade: "Tarefa", registro_id: "approval", comando: "ConcluirTarefa", origem: "central_ia", correlation_id: "correlation-1", data_evento: "2027-04-10T11:00:00.000Z" },
  ];
  const state = setup({ seed: data });
  await handleRequest(request("recalculate_from_task", { taskId: "approval", correlationId: "old-human-correlation" }), state.dependencies);
  assert(state.stores.PecaConteudo.get("piece-1").status_da_peca !== "aprovado");
});

Deno.test("override preserva status manual, registra sugestÃ£o e resume automaÃ§Ã£o", async () => {
  const data = seed();
  data.PecaConteudo[0] = { ...data.PecaConteudo[0], status_da_peca: "roteiro", status_override_ativo: true, status_source: "manual" };
  data.Tarefa = [{ id: "prod", ciclo_mensal_id: "cycle-1", peca_conteudo_id: "piece-1", cliente_id: "client-1", tipo: "producao", status: "em_andamento", arquivado: false }];
  const state = setup({ seed: data });
  await handleRequest(request("recalculate_piece", { pieceId: "piece-1" }), state.dependencies);
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_da_peca, "roteiro");
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_automatico_calculado, "producao");
  await handleRequest(request("resume_automatic_status", { entity: "piece", id: "piece-1" }), state.dependencies);
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_da_peca, "producao");
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_override_ativo, false);
});

Deno.test("ciclo considera tarefas independentes, canceladas e peÃ§as encerradas", async () => {
  const data = seed();
  data.Tarefa = [{ id: "independent", ciclo_mensal_id: "cycle-1", cliente_id: "client-1", tipo: "outro", status: "concluida", arquivado: false }];
  data.PecaConteudo[0].status_da_peca = "publicado";
  const state = setup({ seed: data });
  await handleRequest(request("recalculate_cycle", { cycleId: "cycle-1" }), state.dependencies);
  assertEquals(state.stores.CicloMensal.get("cycle-1").status_do_ciclo, "concluido");
  state.stores.Tarefa.get("independent").status = "cancelada";
  state.stores.CicloMensal.get("cycle-1").status_do_ciclo = "planejamento";
  await handleRequest(request("recalculate_cycle", { cycleId: "cycle-1" }), state.dependencies);
  assertEquals(state.stores.CicloMensal.get("cycle-1").status_do_ciclo, "em_andamento");
});

Deno.test("saÃºde do ciclo Ã© derivada como bloqueada ou atrasada sem virar status", async () => {
  const data = seed();
  data.Tarefa = [
    { id: "blocker", ciclo_mensal_id: "cycle-1", status: "pendente", prazo: "2027-04-01", arquivado: false },
    { id: "blocked", ciclo_mensal_id: "cycle-1", status: "pendente", dependencias: ["blocker"], prazo: "2027-04-20", arquivado: false },
  ];
  const state = setup({ seed: data });
  const blocked = await result(await handleRequest(request("recalculate_cycle", { cycleId: "cycle-1" }), state.dependencies));
  assertEquals(blocked.body.cycle.health, "bloqueado");
  assert(state.stores.CicloMensal.get("cycle-1").status_do_ciclo !== "atrasado");
  state.stores.Tarefa.get("blocked").dependencias = [];
  const overdue = await result(await handleRequest(request("recalculate_cycle", { cycleId: "cycle-1" }), state.dependencies));
  assertEquals(overdue.body.cycle.health, "atrasado");
});

Deno.test("ciclo cancelado e registros arquivados nÃ£o sÃ£o reabertos", async () => {
  const data = seed();
  data.CicloMensal[0].status_do_ciclo = "cancelado";
  const state = setup({ seed: data });
  await handleRequest(request("recalculate_cycle", { cycleId: "cycle-1" }), state.dependencies);
  assertEquals(state.stores.CicloMensal.get("cycle-1").status_do_ciclo, "cancelado");
  state.stores.CicloMensal.get("cycle-1").arquivado = true;
  const updates = state.log.filter((item) => item === "update:CicloMensal:cycle-1").length;
  await handleRequest(request("recalculate_cycle", { cycleId: "cycle-1" }), state.dependencies);
  assertEquals(state.log.filter((item) => item === "update:CicloMensal:cycle-1").length, updates);
});

Deno.test("autorizaÃ§Ã£o e limite de leitura falham fechados", async () => {
  const forbidden = setup({ seed: seed(), user: { id: "user-1", email: "other@next.test", role: "user" }, accessRole: "comercial" });
  const forbiddenResult = await result(await handleRequest(request("recalculate_piece", { pieceId: "piece-1" }), forbidden.dependencies));
  assertEquals(forbiddenResult.status, 403);

  const data = seed();
  data.Tarefa = Array.from({ length: 500 }, (_, index) => ({ id: `task-${index}`, peca_conteudo_id: "piece-1", ciclo_mensal_id: "cycle-1", status: "pendente", arquivado: false }));
  const limited = setup({ seed: data });
  const limitedResult = await result(await handleRequest(request("recalculate_piece", { pieceId: "piece-1" }), limited.dependencies));
  assertEquals(limitedResult.status, 409);
  assertEquals(limitedResult.body.code, "PRODUCTION_SCOPE_LIMIT");
});

Deno.test("service role não atravessa o isolamento de tenant nos pais da cascata", async () => {
  const data = seed();
  data.PecaConteudo[0].empresa_id = "empresa-outra";
  data.Tarefa = [{
    id: "owned-task",
    created_by: "operator@next.test",
    ciclo_mensal_id: "cycle-1",
    peca_conteudo_id: "piece-1",
    cliente_id: "client-1",
    tipo: "producao",
    status: "em_andamento",
    arquivado: false,
  }];
  const state = setup({ seed: data, user: { id: "operator-1", email: "operator@next.test", role: "user" } });
  const response = await result(await handleRequest(request("recalculate_from_task", { taskId: "owned-task" }), state.dependencies));
  assertEquals(response.status, 404);
  assertEquals(state.log.filter((item) => item.startsWith("update:")).length, 0);
});

Deno.test("falha do ciclo apÃ³s escrita da peÃ§a retorna parcial sem dados sensÃ­veis", async () => {
  const data = seed();
  data.Tarefa = [{ id: "prod", ciclo_mensal_id: "cycle-1", peca_conteudo_id: "piece-1", cliente_id: "client-1", tipo: "producao", status: "em_andamento", arquivado: false }];
  const state = setup({ seed: data, failures: [{ entity: "CicloMensal", method: "update", id: "cycle-1", remaining: 1 }] });
  const response = await result(await handleRequest(request("recalculate_piece", { pieceId: "piece-1" }), state.dependencies));
  assertEquals(response.status, 409);
  assertEquals(response.body.partial, true);
  assertEquals(response.body.code, "PRODUCTION_PARTIAL_FAILURE");
  assert(!JSON.stringify(response.body).includes("private-token"));
  const failureEvent = [...state.stores.EventoSistema.values()].find((event) => event.comando === "production_status_recalculation_failed");
  assert(failureEvent);
  assert(!failureEvent.dados_posteriores.includes("private-token"));
});

Deno.test("conclusão manual conta no progresso mas não aprova mídia sem arquivo ou realiza agenda", async () => {
  const data=seed();
  data.PecaConteudo[0].status_da_peca="producao";
  data.Tarefa=[
    {id:"manual",ciclo_mensal_id:"cycle-1",cliente_id:"client-1",peca_conteudo_id:"piece-1",tipo:"edicao",status:"concluida",status_manual_ativo:true},
    {id:"cancelled",ciclo_mensal_id:"cycle-1",cliente_id:"client-1",tipo:"briefing",status:"cancelada"},
  ];
  data.Agenda=[{id:"event",tarefa_id:"manual",ciclo_mensal_id:"cycle-1",cliente_id:"client-1",tipo:"gravacao",status:"agendado",data:"2027-04-01"}];
  const state=setup({seed:data});
  const out=await result(await handleRequest(request("recalculate_from_task",{taskId:"manual"}),state.dependencies));
  assertEquals(out.status,200);
  const cycle=state.stores.CicloMensal.get("cycle-1");
  assertEquals(cycle.total_tarefas,1);
  assertEquals(cycle.tarefas_concluidas,1);
  assertEquals(cycle.percentual_do_ciclo,100);
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_da_peca,"producao");
  assertEquals(state.stores.Agenda.get("event").status,"agendado");
});

Deno.test("álbum de 7/15 não avança por ter link ou tarefa de edição concluída; 15/15 avança", async () => {
  const data = seed();
  Object.assign(data.PecaConteudo[0], { tipo_de_peca: "foto", quantidade_total: 15, quantidade_concluida: 7,
    link_do_arquivo: "https://drive.google.com/drive/folders/photos", status_da_peca: "producao" });
  data.Tarefa = [{ id: "edit-photo", peca_conteudo_id: "piece-1", ciclo_mensal_id: "cycle-1", cliente_id: "client-1",
    tipo: "edicao", status: "concluida", arquivado: false }];
  const state = setup({ seed: data });
  const pending = await result(await handleRequest(request("recalculate_piece", { pieceId: "piece-1" }), state.dependencies));
  assertEquals(pending.status, 200);
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_da_peca, "producao");
  state.stores.PecaConteudo.get("piece-1").quantidade_concluida = 15;
  const complete = await result(await handleRequest(request("recalculate_piece", { pieceId: "piece-1" }), state.dependencies));
  assertEquals(complete.status, 200);
  assertEquals(state.stores.PecaConteudo.get("piece-1").status_da_peca, "aguardando_aprovacao");
});
