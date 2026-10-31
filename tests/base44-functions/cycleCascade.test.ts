import {
  handleRequest,
  type CycleCascadeDependencies,
} from "../../base44/functions/cycleCascade/handler.ts";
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

function setup(options: {
  user?: Record<string, unknown> | null;
  seed?: Record<string, any[]>;
  failures?: Failure[];
  accessRole?: "admin" | "producao" | "comercial" | "financeiro";
} = {}) {
  const seed = options.seed || {};
  const stores: Record<string, Map<string, any>> = {};
  const log: string[] = [];
  let nextId = 1;
  const failures = options.failures || [];
  const names = [
    "CicloMensal", "Contrato", "Tarefa", "PecaConteudo", "Agenda", "Financeiro", "ConversaIA",
    "MensagemIA", "RegistroIA", "EventoSistema",
  ];

  const shouldFail = (entity: string, method: string, id = "") => {
    const failure = failures.find((item) => item.remaining > 0 && item.entity === entity
      && item.method === method && (!item.id || item.id === id));
    if (!failure) return false;
    failure.remaining -= 1;
    return true;
  };

  const entities = Object.fromEntries(names.map((name) => {
    const records = seed[name] || [];
    const store = new Map(records.map((record) => [record.id, { empresa_id: "empresa-teste", ...record }]));
    stores[name] = store;
    return [name, {
      get: async (id: string) => {
        const record = store.get(id);
        if (!record) throw new Error("not found");
        return record;
      },
      filter: async (filter: Record<string, unknown>) => [...store.values()].filter((record) => (
        Object.entries(filter).every(([key, value]) => record[key] === value)
      )),
      update: async (id: string, patch: Record<string, unknown>) => {
        log.push(`update:${name}:${id}`);
        if (shouldFail(name, "update", id)) throw Object.assign(new Error("internal-token"), { code: "MOCK_WRITE_FAILED" });
        const record = store.get(id);
        if (!record) throw new Error("not found");
        Object.assign(record, patch);
        return record;
      },
      delete: async (id: string) => {
        log.push(`delete:${name}:${id}`);
        if (shouldFail(name, "delete", id)) throw Object.assign(new Error("internal-token"), { code: "MOCK_DELETE_FAILED" });
        if (!store.delete(id)) throw new Error("not found");
        return { id };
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

  const user = options.user === undefined
    ? { id: "admin-1", email: "admin@next.test", role: "admin" }
    : options.user;
  const accessRole = options.accessRole || (String(user?.role || "").toLowerCase() === "admin" ? "admin" : "producao");
  const client = {
    auth: {
      me: async () => user,
    },
    asServiceRole: { entities: withAccessEntities(entities, user, accessRole) },
    cleanup: () => undefined,
  };
  let uuidIndex = 1;
  const dependencies: CycleCascadeDependencies = {
    createClient: () => client,
    now: () => new Date("2027-04-10T12:00:00.000Z"),
    uuid: () => `batch-${uuidIndex++}`,
    log: () => undefined,
  };
  return { stores, log, dependencies };
}

function request(operation: string, body: Record<string, unknown> = {}) {
  return new Request("http://nextos.test/cycleCascade", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation, cycleId: "cycle-1", ...body }),
  });
}

async function result(response: Response) {
  return { status: response.status, body: await response.json() as Record<string, any> };
}

function baseSeed(): Record<string, any[]> {
  return {
    CicloMensal: [{ id: "cycle-1", empresa_id: "empresa-teste", nome_ciclo: "2027-04 Cliente", mes_referencia: "2027-04", cliente_id: "client-1", contrato_id: "contract-1", created_by: "owner@next.test", arquivado: false }],
    Contrato: [{ id: "contract-1", empresa_id: "empresa-teste", status_contrato: "ativo", arquivado: false }],
    Tarefa: [
      { id: "task-1", empresa_id: "empresa-teste", ciclo_mensal_id: "cycle-1", titulo: "Roteiro", arquivado: false },
      { id: "task-manual", empresa_id: "empresa-teste", ciclo_mensal_id: "cycle-1", titulo: "Manual", arquivado: true, motivo_arquivamento: "manual" },
    ],
    PecaConteudo: [
      { id: "piece-1", empresa_id: "empresa-teste", ciclo_mensal_id: "cycle-1", nome_peca: "VÃ­deo", arquivado: false, roteiro_drive_file_id: "drive-file" },
      { id: "piece-manual", empresa_id: "empresa-teste", ciclo_mensal_id: "cycle-1", nome_peca: "Manual", arquivado: true, motivo_arquivamento: "manual" },
    ],
    Agenda: [],
    Financeiro: [],
    ConversaIA: [],
    MensagemIA: [],
    RegistroIA: [],
    EventoSistema: [],
  };
}

Deno.test("arquiva filhos ativos, preserva arquivados manuais e clique repetido reutiliza o lote", async () => {
  const state = setup({ seed: baseSeed() });
  const first = await result(await handleRequest(request("archive"), state.dependencies));
  const writesAfterFirst = state.log.length;
  const second = await result(await handleRequest(request("archive"), state.dependencies));

  assertEquals(first.status, 200);
  assertEquals(first.body.tarefasArquivadas, 1);
  assertEquals(first.body.pecasArquivadas, 1);
  assertEquals(first.body.cascadeBatchId, "cycle-1:archive:1");
  assertEquals(second.body.alreadyCompleted, true);
  assertEquals(state.log.length, writesAfterFirst);
  assertEquals(state.stores.Tarefa.get("task-1").cascade_batch_id, "cycle-1:archive:1");
  assertEquals(state.stores.Tarefa.get("task-manual").cascade_batch_id, undefined);
  assertEquals(state.stores.PecaConteudo.get("piece-manual").motivo_arquivamento, "manual");

  const event = [...state.stores.EventoSistema.values()].find((item) => item.comando === "cycle_cascade_archive");
  const metadata = JSON.parse(event.dados_posteriores);
  assertEquals(Object.keys(metadata).sort(), [
    "cascade_batch_id", "codigo_erro", "cycle_id", "etapas_concluidas", "operation",
    "quantidade_pecas", "quantidade_preservada", "quantidade_tarefas", "resultado", "timestamp",
  ].sort());
  assert(!event.dados_posteriores.includes("Roteiro"));
});

Deno.test("requisiÃ§Ãµes concorrentes de archive convergem para o mesmo lote", async () => {
  const state = setup({ seed: baseSeed() });
  const [first, second] = await Promise.all([
    handleRequest(request("archive"), state.dependencies),
    handleRequest(request("archive"), state.dependencies),
  ]);
  const firstResult = await result(first);
  const secondResult = await result(second);
  const cycle = state.stores.CicloMensal.get("cycle-1");

  assertEquals(firstResult.status, 200);
  assertEquals(secondResult.status, 200);
  assertEquals(cycle.cascade_batch_id, "cycle-1:archive:1");
  assertEquals(cycle.cascade_sequence, 1);
  assertEquals(state.stores.Tarefa.get("task-1").cascade_batch_id, cycle.cascade_batch_id);
  assertEquals(state.stores.PecaConteudo.get("piece-1").cascade_batch_id, cycle.cascade_batch_id);
});

Deno.test("arquivamento sem tarefas e peÃ§as conclui normalmente", async () => {
  const seed = baseSeed();
  seed.Tarefa = [];
  seed.PecaConteudo = [];
  const response = await result(await handleRequest(request("archive"), setup({ seed }).dependencies));
  assertEquals(response.status, 200);
  assertEquals(response.body.tarefasArquivadas, 0);
  assertEquals(response.body.pecasArquivadas, 0);
});

Deno.test("falha intermediÃ¡ria fica detectÃ¡vel e a retomada usa o mesmo lote", async () => {
  const state = setup({ seed: baseSeed(), failures: [{ entity: "PecaConteudo", method: "update", id: "piece-1", remaining: 1 }] });
  const first = await result(await handleRequest(request("archive"), state.dependencies));
  const batch = state.stores.CicloMensal.get("cycle-1").cascade_batch_id;
  const second = await result(await handleRequest(request("archive"), state.dependencies));

  assertEquals(first.status, 409);
  assertEquals(first.body.partial, true);
  assertEquals(first.body.code, "CASCADE_PARTIAL_FAILURE");
  assertEquals(second.status, 200);
  assertEquals(second.body.cascadeBatchId, batch);
  assertEquals(state.stores.CicloMensal.get("cycle-1").cascade_status, "completed");
  assertEquals(state.stores.Tarefa.get("task-1").cascade_batch_id, batch);
});

Deno.test("restaura todos os filhos vinculados ao ciclo e é idempotente", async () => {
  const seed = baseSeed();
  seed.CicloMensal[0] = { ...seed.CicloMensal[0], arquivado: true, cascade_batch_id: "archive-1", cascade_operation: "archive", cascade_status: "completed" };
  seed.Tarefa = [
    { id: "task-1", ciclo_mensal_id: "cycle-1", arquivado: true, cascade_batch_id: "archive-1", cascade_cycle_id: "cycle-1" },
    { id: "task-manual", ciclo_mensal_id: "cycle-1", arquivado: true },
    { id: "task-other", ciclo_mensal_id: "cycle-1", arquivado: true, cascade_batch_id: "archive-2", cascade_cycle_id: "cycle-1" },
  ];
  seed.PecaConteudo = [
    { id: "piece-1", ciclo_mensal_id: "cycle-1", arquivado: true, cascade_batch_id: "archive-1", cascade_cycle_id: "cycle-1" },
  ];
  seed.Agenda = [{ id: "agenda-1", ciclo_mensal_id: "cycle-1", arquivado: true }];
  const state = setup({ seed });
  const first = await result(await handleRequest(request("restore"), state.dependencies));
  const writesAfterFirst = state.log.length;
  const second = await result(await handleRequest(request("restore"), state.dependencies));

  assertEquals(first.status, 200);
  assertEquals(first.body.tarefasRestauradas, 3);
  assertEquals(first.body.pecasRestauradas, 1);
  assertEquals(first.body.agendaRestaurada, 1);
  assertEquals(state.stores.Tarefa.get("task-1").arquivado, false);
  assertEquals(state.stores.Tarefa.get("task-manual").arquivado, false);
  assertEquals(state.stores.Tarefa.get("task-other").arquivado, false);
  assertEquals(state.stores.Agenda.get("agenda-1").arquivado, false);
  assertEquals(second.body.alreadyCompleted, true);
  assertEquals(state.log.length, writesAfterFirst);
});

Deno.test("falha parcial de restauraÃ§Ã£o mantÃ©m o lote atÃ© a retomada terminar", async () => {
  const seed = baseSeed();
  seed.CicloMensal[0] = { ...seed.CicloMensal[0], arquivado: true, cascade_batch_id: "archive-1", cascade_operation: "archive", cascade_status: "completed" };
  seed.Tarefa = [{ id: "task-1", ciclo_mensal_id: "cycle-1", arquivado: true, cascade_batch_id: "archive-1", cascade_cycle_id: "cycle-1" }];
  seed.PecaConteudo = [{ id: "piece-1", ciclo_mensal_id: "cycle-1", arquivado: true, cascade_batch_id: "archive-1", cascade_cycle_id: "cycle-1" }];
  const state = setup({ seed, failures: [{ entity: "Tarefa", method: "update", id: "task-1", remaining: 1 }] });

  const first = await result(await handleRequest(request("restore"), state.dependencies));
  assertEquals(first.status, 409);
  assertEquals(state.stores.CicloMensal.get("cycle-1").cascade_batch_id, "archive-1");
  assertEquals(state.stores.PecaConteudo.get("piece-1").cascade_batch_id, "archive-1");

  const second = await result(await handleRequest(request("restore"), state.dependencies));
  assertEquals(second.status, 200);
  assertEquals(second.body.tarefasRestauradas, 1);
  assertEquals(second.body.pecasRestauradas, 1);
  assertEquals(state.stores.CicloMensal.get("cycle-1").cascade_batch_id, "");
  assertEquals(state.stores.PecaConteudo.get("piece-1").cascade_batch_id, "");
  assertEquals(state.stores.Tarefa.get("task-1").cascade_batch_id, "");
});

Deno.test("restauração sem lote legado restaura todos os filhos vinculados", async () => {
  const seed = baseSeed();
  seed.CicloMensal[0].arquivado = true;
  seed.Tarefa = [{ id: "task-legacy", ciclo_mensal_id: "cycle-1", arquivado: true }];
  seed.PecaConteudo = [{ id: "piece-legacy", ciclo_mensal_id: "cycle-1", arquivado: true }];
  const state = setup({ seed });
  const response = await result(await handleRequest(request("restore"), state.dependencies));
  assertEquals(response.status, 200);
  assertEquals(response.body.tarefasRestauradas, 1);
  assertEquals(response.body.pecasRestauradas, 1);
  assertEquals(state.stores.Tarefa.get("task-legacy").arquivado, false);
  assertEquals(state.stores.PecaConteudo.get("piece-legacy").arquivado, false);
});

Deno.test("preview retorna contagens de exclusÃ£o e referÃªncias preservadas sem ler o Drive", async () => {
  const seed = baseSeed();
  seed.Financeiro = [{ id: "finance-1", ciclo_mensal_id: "cycle-1", cliente_id: "client-1" }];
  seed.ConversaIA = [{ id: "conversation-1", ciclo_mensal_id: "cycle-1", peca_conteudo_id: "piece-1", drive_pdf_url: "drive-url" }];
  seed.MensagemIA = [{ id: "message-1", conversa_id: "conversation-1", conteudo: "conteÃºdo preservado" }];
  seed.RegistroIA = [{ id: "ia-1", entidade_afetada: "PecaConteudo", registro_id: "piece-1" }];
  seed.EventoSistema = [{ id: "event-1", entidade: "CicloMensal", registro_id: "cycle-1" }];
  const response = await result(await handleRequest(request("preview"), setup({ seed }).dependencies));

  assertEquals(response.status, 200);
  assertEquals(response.body.tarefas, 2);
  assertEquals(response.body.pecas, 2);
  assertEquals(response.body.preservados.financeiro, 1);
  assertEquals(response.body.preservados.conversasIA, 1);
  assertEquals(response.body.preservados.mensagensIA, 1);
  assertEquals(response.body.preservados.registrosIA, 1);
  assert(response.body.preservados.driveReferences >= 2);
});

Deno.test("purge exige confirmaÃ§Ã£o e autorizaÃ§Ã£o administrativa", async () => {
  const unconfirmed = await result(await handleRequest(request("purge", { previewToken: "token" }), setup({ seed: baseSeed() }).dependencies));
  const unauthorized = await result(await handleRequest(
    request("preview"),
    setup({ seed: baseSeed(), user: { id: "user-1", email: "owner@next.test", role: "user" } }).dependencies,
  ));
  assertEquals(unconfirmed.status, 400);
  assertEquals(unconfirmed.body.code, "PURGE_CONFIRMATION_REQUIRED");
  assertEquals(unauthorized.status, 403);
  assertEquals(unauthorized.body.code, "FORBIDDEN");
});

Deno.test("purge exclui na ordem obrigatÃ³ria e preserva Financeiro, IA, auditoria e Drive", async () => {
  const seed = baseSeed();
  seed.Financeiro = [{ id: "finance-1", ciclo_mensal_id: "cycle-1", cliente_id: "client-1", contrato_id: "contract-1" }];
  seed.ConversaIA = [{ id: "conversation-1", ciclo_mensal_id: "cycle-1", peca_conteudo_id: "piece-1", titulo: "HistÃ³rico", drive_pdf_url: "drive-url" }];
  seed.MensagemIA = [{ id: "message-1", conversa_id: "conversation-1", conteudo: "conteÃºdo preservado" }];
  seed.RegistroIA = [{ id: "ia-1", entidade_afetada: "PecaConteudo", registro_id: "piece-1", descricao: "preservar" }];
  seed.EventoSistema = [{ id: "event-1", entidade: "CicloMensal", registro_id: "cycle-1", comando: "evento_anterior" }];
  const state = setup({ seed });
  const preview = await result(await handleRequest(request("preview"), state.dependencies));
  state.log.length = 0;
  const purge = await result(await handleRequest(request("purge", {
    confirmation: "EXCLUIR",
    previewToken: preview.body.previewToken,
  }), state.dependencies));
  const repeated = await result(await handleRequest(request("purge", {
    confirmation: "EXCLUIR",
    previewToken: preview.body.previewToken,
  }), state.dependencies));

  assertEquals(purge.status, 200);
  assertEquals(repeated.body.alreadyCompleted, true);
  const deletes = state.log.filter((item) => item.startsWith("delete:"));
  const firstPiece = deletes.findIndex((item) => item.includes("PecaConteudo"));
  const cycle = deletes.findIndex((item) => item.includes("CicloMensal"));
  assert(deletes.slice(0, firstPiece).every((item) => item.includes("Tarefa")));
  assert(firstPiece >= 0 && cycle > firstPiece);
  assertEquals(state.stores.Financeiro.get("finance-1").ciclo_mensal_id, "");
  assertEquals(state.stores.Financeiro.get("finance-1").contrato_id, "contract-1");
  assertEquals(state.stores.ConversaIA.get("conversation-1").ciclo_mensal_id, "");
  assertEquals(state.stores.ConversaIA.get("conversation-1").peca_conteudo_id, "");
  assertEquals(state.stores.MensagemIA.get("message-1").conteudo, "conteÃºdo preservado");
  assertEquals(state.stores.RegistroIA.get("ia-1").registro_id, "");
  assert(state.stores.EventoSistema.has("event-1"));
  assert([...state.stores.EventoSistema.values()].some((item) => item.comando === "cycle_cascade_purge"));
  assert(!state.log.some((item) => item.toLowerCase().includes("drive")));
});

Deno.test("falha ao excluir peÃ§a impede a exclusÃ£o do ciclo e permite retomada", async () => {
  const state = setup({ seed: baseSeed(), failures: [{ entity: "PecaConteudo", method: "delete", id: "piece-1", remaining: 1 }] });
  const preview = await result(await handleRequest(request("preview"), state.dependencies));
  const first = await result(await handleRequest(request("purge", {
    confirmation: "EXCLUIR", previewToken: preview.body.previewToken,
  }), state.dependencies));

  assertEquals(first.status, 409);
  assertEquals(first.body.partial, true);
  assert(state.stores.CicloMensal.has("cycle-1"));
  assertEquals(state.stores.CicloMensal.get("cycle-1").cascade_status, "failed");

  const second = await result(await handleRequest(request("purge", {
    confirmation: "EXCLUIR", previewToken: preview.body.previewToken,
  }), state.dependencies));
  assertEquals(second.status, 200);
  assert(!state.stores.CicloMensal.has("cycle-1"));
});

Deno.test("arquivamento bloqueia usuÃ¡rio que nÃ£o Ã© criador nem admin", async () => {
  const response = await result(await handleRequest(
    request("archive"),
    setup({ seed: baseSeed(), user: { id: "user-2", email: "other@next.test", role: "user" }, accessRole: "financeiro" }).dependencies,
  ));
  assertEquals(response.status, 403);
  assertEquals(response.body.code, "FORBIDDEN");
});
