import { assertEquals } from "jsr:@std/assert@1";
import { handleRequest } from "../../base44/functions/maintainOperationalDeadlines/handler.ts";

function request(body: Record<string, unknown>) {
  return new Request("https://nextos.test/functions/maintainOperationalDeadlines", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function result(response: Response) {
  return { status: response.status, body: await response.json() };
}

function dependencies(user: Record<string, unknown> | null) {
  let cycleReads = 0;
  let projectReads = 0;
  const deps = {
    createClient: () => ({
      auth: { me: async () => user },
      asServiceRole: {
        entities: {
          CicloMensal: { filter: async () => { cycleReads += 1; return []; } },
          Projeto: { filter: async () => { projectReads += 1; return []; } },
          Contrato: { filter: async () => [] },
          Cliente: { filter: async () => [] },
          Catalogo: { filter: async () => [] },
        },
      },
      cleanup: () => undefined,
    }),
    now: () => new Date("2026-09-02T12:00:00Z"),
  };
  return { deps, reads: () => ({ cycleReads, projectReads }) };
}

Deno.test("manutencao de prazos rejeita chamada sem autenticacao antes do service role", async () => {
  const state = dependencies(null);
  const response = await result(await handleRequest(
    request({ mode: "scheduled_deadline_maintenance" }),
    state.deps,
  ));
  assertEquals(response.status, 401);
  assertEquals(response.body.code, "UNAUTHENTICATED");
  assertEquals(state.reads(), { cycleReads: 0, projectReads: 0 });
});

Deno.test("manutencao de prazos rejeita usuario nao administrador", async () => {
  const state = dependencies({ id: "user-1", role: "user" });
  const response = await result(await handleRequest(
    request({ mode: "scheduled_deadline_maintenance" }),
    state.deps,
  ));
  assertEquals(response.status, 403);
  assertEquals(response.body.code, "ADMIN_REQUIRED");
  assertEquals(state.reads(), { cycleReads: 0, projectReads: 0 });
});

Deno.test("automacao criada por administrador continua executando manutencao", async () => {
  const state = dependencies({ id: "admin-1", role: "admin" });
  const response = await result(await handleRequest(
    request({ mode: "scheduled_deadline_maintenance" }),
    state.deps,
  ));
  assertEquals(response.status, 200);
  assertEquals(response.body.ok, true);
  assertEquals(response.body.checkedCycles, 0);
  assertEquals(response.body.checkedProjects, 0);
  assertEquals(response.body.automaticCycles.created, 0);
  assertEquals(state.reads(), { cycleReads: 1, projectReads: 1 });
});

Deno.test("manutencao conclui ciclo quando tarefas, entregaveis e agenda estao fechados", async () => {
  const updates: any[] = [];
  const cycle = {
    id: "cycle-complete",
    empresa_id: "empresa-1",
    cliente_id: "client-1",
    contrato_id: "",
    status_do_ciclo: "em_andamento",
    saude_do_ciclo: "critico",
    percentual_do_ciclo: 100,
    total_tarefas: 2,
    tarefas_concluidas: 2,
    prazo_do_mes: "2026-10-31",
    arquivado: false,
    status_override_ativo: false,
  };
  const entities: Record<string, any> = {
    CicloMensal: {
      filter: async () => [cycle],
      update: async (id: string, data: Record<string, unknown>) => {
        updates.push({ id, data });
        return { ...cycle, ...data };
      },
    },
    Projeto: { filter: async () => [] },
    Contrato: { filter: async () => [] },
    Cliente: { filter: async () => [] },
    Catalogo: { filter: async () => [] },
    Tarefa: { filter: async () => [
      { id: "t1", ciclo_mensal_id: cycle.id, status: "concluida", arquivado: false },
      { id: "t2", ciclo_mensal_id: cycle.id, status: "concluida", arquivado: false },
    ] },
    PecaConteudo: { filter: async () => [
      { id: "p1", ciclo_mensal_id: cycle.id, status_da_peca: "publicado", arquivado: false },
    ] },
    Agenda: { filter: async () => [
      { id: "a1", ciclo_mensal_id: cycle.id, status: "realizado", arquivado: false },
    ] },
    EventoSistema: { create: async () => ({ id: "event-cycle-complete" }) },
  };

  const response = await result(await handleRequest(
    request({ mode: "scheduled_deadline_maintenance" }),
    {
      createClient: () => ({
        auth: { me: async () => ({ id: "admin-1", role: "admin" }) },
        asServiceRole: { entities },
        cleanup: () => undefined,
      }),
      now: () => new Date("2026-11-07T12:00:00Z"),
    },
  ));

  assertEquals(response.status, 200);
  assertEquals(updates.length, 1);
  assertEquals(updates[0].data.status_do_ciclo, "concluido");
  assertEquals(updates[0].data.saude_do_ciclo, "otimo");
});

Deno.test("manutencao distribui prazos semanais legados e aponta tarefas para o proximo marco", async () => {
  const cycle: any = {
    id: "cycle-weekly",
    empresa_id: "empresa-1",
    cliente_id: "client-1",
    contrato_id: "",
    periodo_inicio: "2026-11-01",
    periodo_fim: "2026-11-30",
    prazo_do_mes: "2026-11-30",
    status_do_ciclo: "em_andamento",
    saude_do_ciclo: "bom",
    arquivado: false,
    status_override_ativo: false,
  };
  const tasks: any[] = [
    { id: "record", ciclo_mensal_id: cycle.id, ordem: 5, tipo: "gravacao", status: "em_andamento", prazo: "2026-11-30", arquivado: false },
    { id: "edit", ciclo_mensal_id: cycle.id, ordem: 6, tipo: "edicao", status: "em_andamento", prazo: "2026-11-30", arquivado: false },
    { id: "publish", ciclo_mensal_id: cycle.id, ordem: 7, tipo: "publicacao", status: "pendente", prazo: "2026-11-30", arquivado: false },
  ];
  const pieces: any[] = Array.from({ length: 4 }, (_, index) => ({
    id: `p${index + 1}`,
    ciclo_mensal_id: cycle.id,
    ordem_da_peca: index + 1,
    tipo_de_peca: "reels",
    status_da_peca: "producao",
    prazo: "2026-11-30",
    link_brutos: "",
    link_do_arquivo: "",
    arquivado: false,
  }));
  const entities: Record<string, any> = {
    CicloMensal: {
      filter: async () => [cycle],
      update: async (_id: string, patch: any) => Object.assign(cycle, patch),
    },
    Projeto: { filter: async () => [] },
    Contrato: { filter: async () => [] },
    Cliente: { filter: async () => [] },
    Catalogo: { filter: async () => [] },
    Tarefa: {
      filter: async () => tasks,
      update: async (id: string, patch: any) => {
        const row = tasks.find((item) => item.id === id);
        Object.assign(row, patch);
        return row;
      },
    },
    PecaConteudo: {
      filter: async () => pieces,
      update: async (id: string, patch: any) => {
        const row = pieces.find((item) => item.id === id);
        Object.assign(row, patch);
        return row;
      },
    },
    Agenda: { filter: async () => [] },
    EventoSistema: { create: async () => ({ id: "event-weekly" }) },
  };

  const response = await result(await handleRequest(
    request({ mode: "scheduled_deadline_maintenance" }),
    {
      createClient: () => ({
        auth: { me: async () => ({ id: "admin-1", role: "admin" }) },
        asServiceRole: { entities },
        cleanup: () => undefined,
      }),
      now: () => new Date("2026-11-03T12:00:00Z"),
    },
  ));

  assertEquals(response.status, 200);
  assertEquals(response.body.pieceDeadlineUpdates, 4);
  assertEquals(response.body.taskDeadlineUpdates, 3);
  assertEquals(pieces.map((piece) => [piece.semana_entrega, piece.prazo_gravacao, piece.prazo_edicao, piece.prazo]), [
    [1, "2026-11-03", "2026-11-05", "2026-11-07"],
    [2, "2026-11-10", "2026-11-12", "2026-11-14"],
    [3, "2026-11-17", "2026-11-19", "2026-11-21"],
    [4, "2026-11-24", "2026-11-26", "2026-11-28"],
  ]);
  assertEquals(tasks.map((task) => task.prazo), ["2026-11-03", "2026-11-05", "2026-11-07"]);
});

Deno.test("automacao cria o primeiro mes mesmo sem responsavel anterior e sinaliza configuracao pendente", async () => {
  const createdCycles: any[] = [];
  const entities: Record<string, any> = {
    CicloMensal: {
      filter: async () => [],
      create: async (data: Record<string, unknown>) => {
        const created = { id: "cycle-oct-first", ...data };
        createdCycles.push(created);
        return created;
      },
      update: async () => undefined,
    },
    Projeto: { filter: async () => [] },
    Contrato: { filter: async () => [{ id: "contract-new", empresa_id: "empresa-1", cliente_id: "client-1", produto_catalogo_id: "product-1", status_contrato: "ativo", tipo_valor: "mensal", data_inicio: "2026-10-15", arquivado: false }] },
    Cliente: { filter: async () => [{ id: "client-1", empresa_id: "empresa-1", nome: "Cliente Novo" }] },
    Catalogo: { filter: async () => [{ id: "product-1", categoria_produto: "recorrente", tipo_contrato: "recorrencia" }] },
    Tarefa: { filter: async () => [] },
    PecaConteudo: { filter: async () => [] },
    EventoSistema: { create: async () => ({ id: "event-1" }) },
  };
  const response = await result(await handleRequest(
    request({ mode: "scheduled_deadline_maintenance" }),
    {
      createClient: () => ({
        auth: { me: async () => ({ id: "admin-1", role: "admin" }) },
        asServiceRole: { entities },
        functions: { invoke: async () => ({ ok: true }) },
        cleanup: () => undefined,
      }),
      now: () => new Date("2026-10-20T12:00:00Z"),
    },
  ));
  assertEquals(response.status, 200);
  assertEquals(response.body.automaticCycles.created, 1);
  assertEquals(response.body.automaticCycles.manualResponsibleRequired, 1);
  assertEquals(createdCycles.length, 1);
  assertEquals(createdCycles[0].responsavel_id, "");
  assertEquals(createdCycles[0].responsaveis_ids, []);
  assertEquals(String(createdCycles[0].observacoes_pendencias).includes("Defina os responsáveis"), true);
  assertEquals(createdCycles[0].nome_ciclo, "Ciclo out/nov 2026 - Cliente Novo");
  assertEquals(createdCycles[0].prazo_do_mes, "2026-11-14");
});

Deno.test("em novembro preserva ciclo out/nov ate o fechamento em 18/11", async () => {
  let creates = 0;
  const existing = {
    id: "cycle-out-nov",
    contrato_id: "contract-1",
    cliente_id: "client-1",
    empresa_id: "empresa-1",
    mes_referencia: "2026-10",
    prazo_do_mes: "2026-11-18",
    arquivado: false,
  };
  const entities: Record<string, any> = {
    CicloMensal: {
      filter: async (query: Record<string, unknown>) => query.contrato_id ? [existing] : [existing],
      create: async () => { creates += 1; return {}; },
      update: async () => undefined,
    },
    Projeto: { filter: async () => [] },
    Contrato: { filter: async () => [{
      id: "contract-1",
      empresa_id: "empresa-1",
      cliente_id: "client-1",
      produto_catalogo_id: "product-1",
      status_contrato: "ativo",
      tipo_valor: "mensal",
      data_inicio: "2026-10-19",
      data_fim: "2027-01-18",
      duracao_minima_meses: 3,
      arquivado: false,
    }] },
    Cliente: { filter: async () => [{ id: "client-1", empresa_id: "empresa-1", nome: "Claudio" }] },
    Catalogo: { filter: async () => [{ id: "product-1", categoria_produto: "recorrente", tipo_contrato: "recorrencia" }] },
    Tarefa: { filter: async () => [] },
    PecaConteudo: { filter: async () => [] },
    EventoSistema: { create: async () => ({ id: "event-1" }) },
  };
  const response = await result(await handleRequest(
    request({ mode: "scheduled_deadline_maintenance" }),
    {
      createClient: () => ({ auth: { me: async () => ({ id: "admin-1", role: "admin" }) }, asServiceRole: { entities }, cleanup: () => undefined }),
      now: () => new Date("2026-11-01T12:00:00Z"),
    },
  ));
  assertEquals(response.status, 200);
  assertEquals(response.body.automaticCycles.created, 0);
  assertEquals(response.body.automaticCycles.alreadyExists, 1);
  assertEquals(creates, 0);
});

Deno.test("automacao nao duplica mes de producao ja existente para o mesmo contrato", async () => {
  let creates = 0;
  const existing = { id: "cycle-oct", contrato_id: "contract-1", cliente_id: "client-1", empresa_id: "empresa-1", mes_referencia: "2026-10", arquivado: false };
  const entities: Record<string, any> = {
    CicloMensal: { filter: async (query: Record<string, unknown>) => query.contrato_id ? [existing] : [existing], create: async () => { creates += 1; return {}; }, update: async () => undefined },
    Projeto: { filter: async () => [] },
    Contrato: { filter: async () => [{ id: "contract-1", empresa_id: "empresa-1", cliente_id: "client-1", produto_catalogo_id: "product-1", status_contrato: "ativo", tipo_valor: "mensal", data_inicio: "2026-01-01", arquivado: false }] },
    Cliente: { filter: async () => [{ id: "client-1", empresa_id: "empresa-1", nome: "Cliente Teste" }] },
    Catalogo: { filter: async () => [{ id: "product-1", categoria_produto: "recorrente", tipo_contrato: "recorrencia" }] },
    Tarefa: { filter: async () => [] },
    PecaConteudo: { filter: async () => [] },
    EventoSistema: { create: async () => ({ id: "event-1" }) },
  };
  const response = await result(await handleRequest(
    request({ mode: "scheduled_deadline_maintenance" }),
    {
      createClient: () => ({ auth: { me: async () => ({ id: "admin-1", role: "admin" }) }, asServiceRole: { entities }, cleanup: () => undefined }),
      now: () => new Date("2026-10-20T12:00:00Z"),
    },
  ));
  assertEquals(response.status, 200);
  assertEquals(response.body.automaticCycles.created, 0);
  assertEquals(response.body.automaticCycles.alreadyExists, 1);
  assertEquals(creates, 0);
});

Deno.test("automacao cria ciclo cumulativo do mes para contrato recorrente usando responsaveis anteriores", async () => {
  const createdCycles: any[] = [];
  const previousCycle = {
    id: "cycle-sep",
    empresa_id: "empresa-1",
    contrato_id: "contract-1",
    cliente_id: "client-1",
    mes_referencia: "2026-09",
    responsavel_id: "owner-1",
    responsaveis_ids: ["owner-1", "owner-2"],
    responsavel_nome_snapshot: "Equipe anterior",
    arquivado: true,
  };
  const entities: Record<string, any> = {
    CicloMensal: {
      filter: async (query: Record<string, unknown>) => query.contrato_id ? [] : [previousCycle],
      create: async (data: Record<string, unknown>) => {
        const created = { id: "cycle-oct", ...data };
        createdCycles.push(created);
        return created;
      },
    },
    Projeto: { filter: async () => [] },
    Contrato: { filter: async () => [{ id: "contract-1", empresa_id: "empresa-1", cliente_id: "client-1", produto_catalogo_id: "product-1", status_contrato: "ativo", tipo_valor: "mensal", data_inicio: "2026-01-01", arquivado: false }] },
    Cliente: { filter: async () => [{ id: "client-1", empresa_id: "empresa-1", nome: "Cliente Teste" }] },
    Catalogo: { filter: async () => [{ id: "product-1", categoria_produto: "recorrente", tipo_contrato: "recorrencia" }] },
    Tarefa: { filter: async () => [] },
    PecaConteudo: { filter: async () => [] },
    EventoSistema: { create: async () => ({ id: "event-1" }) },
  };
  const response = await result(await handleRequest(
    request({ mode: "scheduled_deadline_maintenance" }),
    {
      createClient: () => ({
        auth: { me: async () => ({ id: "admin-1", role: "admin" }) },
        asServiceRole: { entities },
        functions: { invoke: async () => ({ ok: true }) },
        cleanup: () => undefined,
      }),
      now: () => new Date("2026-10-02T12:00:00Z"),
    },
  ));
  assertEquals(response.status, 200);
  assertEquals(response.body.automaticCycles.created, 1);
  assertEquals(createdCycles.length, 1);
  assertEquals(createdCycles[0].mes_referencia, "2026-10");
  assertEquals(createdCycles[0].prazo_do_mes, "2026-10-31");
  assertEquals(createdCycles[0].responsaveis_ids, ["owner-1", "owner-2"]);
});
