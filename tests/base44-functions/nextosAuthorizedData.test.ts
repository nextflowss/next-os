import { makeBatchPlan, runBatchPlan, receiptGroups } from "../../src/features/os/financeiro/batchSettlement.js";
import { handleRequest } from "../../base44/functions/nextosAuthorizedData/handler.ts";
import { ROLE_MAX_MODULES } from "../../base44/shared/nextos-access.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition { if (!condition) throw new Error(message); }
function assertEquals(actual: unknown, expected: unknown) { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`); }

function setup(options: { status?: string; role?: "admin" | "producao" | "comercial" | "financeiro"; auditFail?: boolean; extraProfiles?: any[] } = {}) {
  const role = options.role || "producao";
  const user = { id: "user-1", email: "user@next.test", role: "user" };
  const profile = {
    id: "access-1", empresa_id: "empresa-a", user_id: user.id, email_normalizado: user.email, status: options.status || "ativo",
    papel: role, modulos_habilitados: [...ROLE_MAX_MODULES[role]], categorias_responsabilidade: [], arquivado: false,
  };
  const seed: Record<string, any[]> = {
    Empresa: [{ id: "empresa-a", nome: "Empresa A", status: "ativa", plano: "business", limite_usuarios: 15, arquivado: false }],
    UsuarioAcesso: [profile, ...(options.extraProfiles || []).map((item) => ({ ...item, empresa_id: item.empresa_id || "empresa-a" }))],
    Contrato: [{ id: "contract-1", empresa_id: "empresa-a", nome_contrato: "Contrato operacional", cliente_id: "client-1", produto_catalogo_id: "product-1", status_contrato: "ativo", valor_mensal: 9000 }],
    CicloMensal: [{ id: "cycle-1", empresa_id: "empresa-a", nome_ciclo: "Ciclo", contrato_id: "contract-1", cliente_id: "client-1", produto_id: "product-1", mes_referencia: "2027-01", periodo_inicio: "2027-01-01", periodo_fim: "2027-01-31", prazo_do_mes: "2027-01-31", orcamento: 9000 }],
    ConversaIA: [
      { id: "own", empresa_id: "empresa-a", titulo: "Minha", nextos_owner_user_id: "user-1", nextos_owner_email: "user@next.test" },
      { id: "other", empresa_id: "empresa-a", titulo: "Outra", nextos_owner_user_id: "user-2", nextos_owner_email: "other@next.test" },
    ],
    MensagemIA: [], RoteiroGeracao: [], Cliente: [{ id: "client-1", empresa_id: "empresa-a", nome: "Cliente protegido", arquivado: false }], Catalogo: [], Trabalho: [], Projeto: [], Tarefa: [], ApontamentoHora: [], PecaConteudo: [], Financeiro: [], SimulacaoDivisao: [], RegistroIA: [], AppConfig: [], ContratoDocumento: [], EventoSistema: [],
  };
  const stores = Object.fromEntries(Object.entries(seed).map(([name, rows]) => [name, rows.map((row) => ({ ...row }))]));
  let updates = 0;
  const entities = Object.fromEntries(Object.entries(stores).map(([name, rows]: [string, any[]]) => [name, {
    list: async () => rows,
    filter: async (query: Record<string, unknown>) => rows.filter((row) => Object.entries(query).every(([key, value]) => row[key] === value)),
    get: async (id: string) => rows.find((row) => row.id === id) || null,
    create: async (data: Record<string, unknown>) => { if (name === "EventoSistema" && options.auditFail) throw new Error("audit-private-error"); const row = { id: `${name}-${rows.length + 1}`, ...data }; rows.push(row); return row; },
    update: async (id: string, patch: Record<string, unknown>) => { updates += 1; const row = rows.find((item) => item.id === id); Object.assign(row, patch); return row; },
    delete: async (id: string) => { const index = rows.findIndex((item) => item.id === id); if (index >= 0) rows.splice(index, 1); return { id }; },
  }]));
  return {
    stores,
    get updates() { return updates; },
    deps: { createClient: () => ({ auth: { me: async () => user }, asServiceRole: { entities }, cleanup: () => undefined }), now: () => new Date("2027-01-10T00:00:00Z") },
  };
}

function request(body: Record<string, unknown>) {
  return new Request("http://nextos.test/nextosAuthorizedData", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}
async function result(response: Response) { return { status: response.status, body: await response.json() as Record<string, any> }; }

function contractInstallment(overrides: Record<string, unknown> = {}) {
  return {
    registro_financeiro: "Cliente protegido | Contrato operacional • cobrança",
    tipo_movimento: "entrada",
    natureza: "conta_receber",
    origem_lancamento: "contrato",
    contrato_id: "contract-1",
    cliente_id: "client-1",
    projeto_id: "",
    ciclo_mensal_id: "",
    plano: "Contrato operacional",
    favorecido: "Cliente protegido",
    categoria: "Parcela contratual",
    renovacao: false,
    tipo_agendamento: "parcelada",
    recorrencia_grupo_id: "contract-1",
    recorrencia_indice: 1,
    recorrencia_total: 1,
    recorrencia_periodicidade: "mensal",
    status_pagamento: "pendente",
    saude_financeira: "em_dia",
    total_baixado: 0,
    saldo_aberto: 1000,
    valor_mensal: 1000,
    verba_anuncio: 0,
    total_previsto: 1000,
    data_vencimento: "2027-02-10",
    observacoes: "Cronograma derivado do contrato C-1.",
    chave_idempotencia: "contrato:contract-1:pagamento 01/01",
    ...overrides,
  };
}

function storedContractInstallment(overrides: Record<string, unknown> = {}) {
  return { empresa_id: "empresa-a", ...contractInstallment(overrides) };
}

function recurringSourceTask(overrides: Record<string, unknown> = {}) {
  return {
    id: "task-source",
    empresa_id: "empresa-a",
    titulo: "Revisão semanal de prioridades",
    ciclo_mensal_id: "cycle-1",
    projeto_id: "",
    cliente_id: "client-1",
    peca_conteudo_id: "",
    concluida: false,
    prazo: "2027-01-11",
    prioridade: "normal",
    responsavel: "",
    responsavel_id: "access-1",
    responsaveis_ids: ["access-1"],
    status: "pendente",
    tipo: "outro",
    checklist: "Revisar pendências\nDefinir prioridades",
    estimativa_horas: 1,
    descricao: "Check-in operacional recorrente.",
    ...overrides,
  };
}

Deno.test("apontamento calcula duração no servidor, herda contexto da tarefa e retry é idempotente", async () => {
  const state = setup({ role: "producao" });
  state.stores.Tarefa.push(recurringSourceTask({ responsavel_id: "access-1", responsaveis_ids: ["access-1"] }));
  const body = {
    operation: "save_time_entry",
    commandId: "time-entry-task-source-0001",
    data: {
      tarefa_id: "task-source",
      data_referencia: "2027-01-10",
      inicio_em: "2027-01-10T12:00:00.000Z",
      fim_em: "2027-01-10T13:30:00.000Z",
      observacao: "Revisão do planejamento",
    },
  };
  const first = await result(await handleRequest(request(body), state.deps));
  assertEquals(first.status, 200);
  assertEquals(first.body.record.duracao_minutos, 90);
  assertEquals(first.body.record.usuario_acesso_id, "access-1");
  assertEquals(first.body.record.ciclo_mensal_id, "cycle-1");
  assertEquals(first.body.record.cliente_id, "client-1");
  assertEquals(first.body.record.competencia, "2027-01");
  assertEquals(state.stores.ApontamentoHora.length, 1);

  const retry = await result(await handleRequest(request(body), state.deps));
  assertEquals(retry.status, 200);
  assertEquals(retry.body.idempotentReplay, true);
  assertEquals(state.stores.ApontamentoHora.length, 1);
});

Deno.test("apontamento bloqueia sobreposição do mesmo usuário", async () => {
  const state = setup({ role: "producao" });
  state.stores.Tarefa.push(recurringSourceTask({ responsavel_id: "access-1", responsaveis_ids: ["access-1"] }));
  state.stores.ApontamentoHora.push({
    id: "time-existing",
    empresa_id: "empresa-a",
    tarefa_id: "task-source",
    usuario_acesso_id: "access-1",
    data_referencia: "2027-01-10",
    inicio_em: "2027-01-10T12:00:00.000Z",
    fim_em: "2027-01-10T13:00:00.000Z",
    duracao_minutos: 60,
    arquivado: false,
  });
  const response = await result(await handleRequest(request({
    operation: "save_time_entry",
    commandId: "time-entry-task-source-0002",
    data: {
      tarefa_id: "task-source",
      data_referencia: "2027-01-10",
      inicio_em: "2027-01-10T12:30:00.000Z",
      fim_em: "2027-01-10T13:30:00.000Z",
      observacao: "",
    },
  }), state.deps));
  assertEquals(response.status, 409);
  assertEquals(response.body.code, "TIME_ENTRY_OVERLAP");
  assertEquals(state.stores.ApontamentoHora.length, 1);
});

Deno.test("Produção enxerga e altera somente os próprios apontamentos", async () => {
  const state = setup({ role: "producao", extraProfiles: [{
    id: "access-2", user_id: "user-2", email_normalizado: "outro@next.test", status: "ativo",
    papel: "producao", modulos_habilitados: [...ROLE_MAX_MODULES.producao], categorias_responsabilidade: [], arquivado: false,
  }] });
  state.stores.Tarefa.push(recurringSourceTask({ responsavel_id: "access-1", responsaveis_ids: ["access-1"] }));
  state.stores.ApontamentoHora.push(
    { id: "own-time", empresa_id: "empresa-a", tarefa_id: "task-source", usuario_acesso_id: "access-1", usuario_nome_snapshot: "Eu", data_referencia: "2027-01-10", competencia: "2027-01", inicio_em: "2027-01-10T12:00:00Z", fim_em: "2027-01-10T13:00:00Z", duracao_minutos: 60, origem: "manual", arquivado: false },
    { id: "other-time", empresa_id: "empresa-a", tarefa_id: "task-source", usuario_acesso_id: "access-2", usuario_nome_snapshot: "Outro", data_referencia: "2027-01-10", competencia: "2027-01", inicio_em: "2027-01-10T14:00:00Z", fim_em: "2027-01-10T15:00:00Z", duracao_minutos: 60, origem: "manual", arquivado: false },
  );
  const list = await result(await handleRequest(request({ operation: "list_time_entries", month: "2027-01" }), state.deps));
  assertEquals(list.status, 200);
  assertEquals(list.body.records.map((item: any) => item.id), ["own-time"]);

  const denied = await result(await handleRequest(request({
    operation: "archive_time_entry", id: "other-time", commandId: "archive-other-time-0001",
  }), state.deps));
  assertEquals(denied.status, 403);
  assertEquals(denied.body.code, "TIME_ENTRY_OWNER_FORBIDDEN");

  const own = await result(await handleRequest(request({
    operation: "archive_time_entry", id: "own-time", commandId: "archive-own-time-0001",
  }), state.deps));
  assertEquals(own.status, 200);
  assertEquals(own.body.record.arquivado, true);
});

Deno.test("Admin consulta apontamentos da equipe inteira por competência", async () => {
  const state = setup({ role: "admin" });
  state.stores.ApontamentoHora.push(
    { id: "a", empresa_id: "empresa-a", usuario_acesso_id: "access-1", competencia: "2027-01", inicio_em: "2027-01-10T12:00:00Z", fim_em: "2027-01-10T13:00:00Z", duracao_minutos: 60, origem: "manual", arquivado: false },
    { id: "b", empresa_id: "empresa-a", usuario_acesso_id: "access-2", competencia: "2027-01", inicio_em: "2027-01-10T14:00:00Z", fim_em: "2027-01-10T15:30:00Z", duracao_minutos: 90, origem: "manual", arquivado: false },
    { id: "old", empresa_id: "empresa-a", usuario_acesso_id: "access-1", competencia: "2026-12", duracao_minutos: 30, origem: "manual", arquivado: false },
  );
  const response = await result(await handleRequest(request({ operation: "list_time_entries", month: "2027-01" }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.records.map((item: any) => item.id), ["a", "b"]);
});

Deno.test("apontamento rejeita duração inválida e tarefa fora do escopo", async () => {
  const invalid = setup({ role: "producao" });
  invalid.stores.Tarefa.push(recurringSourceTask({ responsavel_id: "access-1", responsaveis_ids: ["access-1"] }));
  const invalidDuration = await result(await handleRequest(request({
    operation: "save_time_entry",
    commandId: "time-entry-invalid-0001",
    data: {
      tarefa_id: "task-source",
      data_referencia: "2027-01-10",
      inicio_em: "2027-01-10T13:00:00Z",
      fim_em: "2027-01-10T12:00:00Z",
      observacao: "",
    },
  }), invalid.deps));
  assertEquals(invalidDuration.status, 400);
  assertEquals(invalidDuration.body.code, "TIME_ENTRY_DURATION_INVALID");

  const forbidden = setup({ role: "producao" });
  forbidden.stores.Tarefa.push(recurringSourceTask({ responsavel_id: "access-outra", responsaveis_ids: ["access-outra"] }));
  const denied = await result(await handleRequest(request({
    operation: "save_time_entry",
    commandId: "time-entry-forbidden-0001",
    data: {
      tarefa_id: "task-source",
      data_referencia: "2027-01-10",
      inicio_em: "2027-01-10T12:00:00Z",
      fim_em: "2027-01-10T13:00:00Z",
      observacao: "",
    },
  }), forbidden.deps));
  assertEquals(denied.status, 403);
  assertEquals(denied.body.code, "RESPONSIBILITY_SCOPE_FORBIDDEN");
});

Deno.test("recorrência semanal cria só datas faltantes e retry não duplica", async () => {
  const state = setup({ role: "producao" });
  state.stores.Tarefa.push(
    recurringSourceTask(),
    recurringSourceTask({ id: "task-existing", prazo: "2027-01-18" }),
  );
  const body = {
    operation: "create_recurring_tasks",
    sourceTaskId: "task-source",
    commandId: "repeat-task-source-0001",
    origin: "central_ia",
    data: {
      frequency: "weekly",
      interval: 1,
      weekdays: [1],
      start_date: "2027-01-11",
      end_date: "2027-02-01",
    },
  };

  const first = await result(await handleRequest(request(body), state.deps));
  assertEquals(first.status, 200);
  assertEquals(first.body.summary.requested, 4);
  assertEquals(first.body.summary.created, 2);
  assertEquals(first.body.summary.skipped, 2);
  assertEquals(
    state.stores.Tarefa
      .filter((item: any) => item.id !== "task-source" && item.id !== "task-existing")
      .map((item: any) => item.prazo)
      .sort(),
    ["2027-01-25", "2027-02-01"],
  );
  const created = state.stores.Tarefa.filter((item: any) => ["2027-01-25", "2027-02-01"].includes(item.prazo));
  assert(created.every((item: any) => item.status === "pendente" && item.concluida === false));
  assert(created.every((item: any) => item.responsavel_id === "access-1"));
  assert(created.every((item: any) => item.checklist.includes("Revisar pendências")));

  const retry = await result(await handleRequest(request(body), state.deps));
  assertEquals(retry.status, 200);
  assertEquals(retry.body.idempotentReplay, true);
  assertEquals(state.stores.Tarefa.length, 4);
});

Deno.test("recorrência mensal respeita fim do mês sem duplicar a tarefa-base", async () => {
  const state = setup({ role: "admin" });
  state.stores.Tarefa.push(recurringSourceTask({
    prazo: "2027-01-31",
    tipo: "planejamento",
  }));
  const response = await result(await handleRequest(request({
    operation: "create_recurring_tasks",
    sourceTaskId: "task-source",
    commandId: "repeat-task-source-0002",
    data: {
      frequency: "monthly",
      interval: 1,
      day_of_month: 31,
      start_date: "2027-01-31",
      end_date: "2027-04-30",
    },
  }), state.deps));

  assertEquals(response.status, 200);
  assertEquals(response.body.summary.created, 3);
  assertEquals(
    state.stores.Tarefa
      .filter((item: any) => item.id !== "task-source")
      .map((item: any) => item.prazo)
      .sort(),
    ["2027-02-28", "2027-03-31", "2027-04-30"],
  );
});

Deno.test("recorrência bloqueia tarefas de fluxo controlado", async () => {
  const state = setup({ role: "admin" });
  state.stores.Tarefa.push(recurringSourceTask({ tipo: "gravacao" }));
  const response = await result(await handleRequest(request({
    operation: "create_recurring_tasks",
    sourceTaskId: "task-source",
    commandId: "repeat-task-source-0003",
    data: {
      frequency: "weekly",
      interval: 1,
      weekdays: [1],
      start_date: "2027-01-11",
      end_date: "2027-02-01",
    },
  }), state.deps));
  assertEquals(response.status, 409);
  assertEquals(response.body.code, "TASK_RECURRENCE_WORKFLOW_BLOCKED");
  assertEquals(state.stores.Tarefa.length, 1);
});

Deno.test("recorrência limita séries excessivas", async () => {
  const state = setup({ role: "admin" });
  state.stores.Tarefa.push(recurringSourceTask());
  const response = await result(await handleRequest(request({
    operation: "create_recurring_tasks",
    sourceTaskId: "task-source",
    commandId: "repeat-task-source-0004",
    data: {
      frequency: "daily",
      interval: 1,
      start_date: "2027-01-10",
      end_date: "2027-06-10",
    },
  }), state.deps));
  assertEquals(response.status, 400);
  assertEquals(response.body.code, "TASK_RECURRENCE_LIMIT_EXCEEDED");
  assertEquals(state.stores.Tarefa.length, 1);
});

Deno.test("comercial não pode criar série de tarefas operacionais", async () => {
  const state = setup({ role: "comercial" });
  state.stores.Tarefa.push(recurringSourceTask());
  const response = await result(await handleRequest(request({
    operation: "create_recurring_tasks",
    sourceTaskId: "task-source",
    commandId: "repeat-task-source-0005",
    data: {
      frequency: "weekly",
      interval: 1,
      weekdays: [1],
      start_date: "2027-01-11",
      end_date: "2027-02-01",
    },
  }), state.deps));
  assertEquals(response.status, 403);
  assertEquals(response.body.code, "FORBIDDEN");
  assertEquals(state.stores.Tarefa.length, 1);
});

Deno.test("troca de condição sem baixa exclui cronograma antigo e cria o substituto", async () => {
  const state = setup({ role: "admin" });
  Object.assign(state.stores.Contrato[0], {
    codigo_contrato: "C-1",
    data_inicio: "2027-02-10",
    tipo_valor: "total",
    forma_pagamento: "pix",
    condicoes_pagamento: "Pagamento integral no início.",
    numero_parcelas: 1,
    dia_vencimento: 10,
    duracao_minima_meses: 1,
    verba_anuncio: 0,
    valor_mensal: 1000,
  });
  state.stores.Financeiro.push(
    {
      ...storedContractInstallment({
        id: "old-1",
        recorrencia_indice: 1,
        recorrencia_total: 2,
        total_previsto: 500,
        valor_mensal: 500,
        saldo_aberto: 500,
        data_vencimento: "2027-01-10",
        chave_idempotencia: "contrato:contract-1:parcela 01/02",
      }),
    },
    {
      ...storedContractInstallment({
        id: "old-2",
        recorrencia_indice: 2,
        recorrencia_total: 2,
        total_previsto: 500,
        valor_mensal: 500,
        saldo_aberto: 500,
        data_vencimento: "2027-02-10",
        chave_idempotencia: "contrato:contract-1:parcela 02/02",
      }),
    },
    {
      id: "penalty-1",
      empresa_id: "empresa-a",
      contrato_id: "contract-1",
      cliente_id: "client-1",
      natureza: "conta_receber",
      origem_lancamento: "contrato",
      categoria: "Multa rescisória",
      registro_financeiro: "RESCISAO | contract-1 | multa",
      total_previsto: 100,
      valor_mensal: 100,
      status_pagamento: "pendente",
      data_vencimento: "2027-03-01",
    },
  );

  const target = contractInstallment({
    recorrencia_indice: 1,
    recorrencia_total: 1,
    tipo_agendamento: "unica",
    data_vencimento: "2027-02-10",
    total_previsto: 1000,
    valor_mensal: 1000,
    saldo_aberto: 1000,
    chave_idempotencia: "contrato:contract-1:pagamento 01/01",
  });
  const response = await result(await handleRequest(request({
    operation: "reconcile_contract_financial",
    contractId: "contract-1",
    installments: [target],
  }), state.deps));

  assertEquals(response.status, 200);
  assertEquals(response.body.summary.deleted, 2);
  assertEquals(response.body.summary.created, 1);
  assertEquals(response.body.summary.settledAmount, 0);
  assertEquals(response.body.summary.remainingAmount, 1000);
  assert(!state.stores.Financeiro.some((row: any) => ["old-1", "old-2"].includes(row.id)));
  assert(state.stores.Financeiro.some((row: any) => row.id === "penalty-1"), "multa não relacionada ao cronograma deve ser preservada");
  const replacement = state.stores.Financeiro.find((row: any) => row.chave_idempotencia === "contrato:contract-1:pagamento 01/01");
  assert(replacement);
  assertEquals(replacement.total_previsto, 1000);
  assertEquals(replacement.data_vencimento, "2027-02-10");
});

Deno.test("troca de condição com baixa preserva recebimento e redistribui somente o saldo", async () => {
  const state = setup({ role: "admin" });
  Object.assign(state.stores.Contrato[0], {
    codigo_contrato: "C-1",
    data_inicio: "2027-02-10",
    tipo_valor: "total",
    forma_pagamento: "boleto",
    condicoes_pagamento: "2 parcelas mensais iguais conforme o vencimento cadastrado.",
    numero_parcelas: 2,
    dia_vencimento: 10,
    duracao_minima_meses: 1,
    verba_anuncio: 0,
    valor_mensal: 1000,
  });
  state.stores.Financeiro.push(
    {
      ...storedContractInstallment({
        id: "old-partial",
        recorrencia_indice: 1,
        recorrencia_total: 2,
        total_previsto: 400,
        valor_mensal: 400,
        saldo_aberto: 200,
        total_baixado: 200,
        status_pagamento: "parcial",
        data_vencimento: "2027-01-10",
        chave_idempotencia: "contrato:contract-1:old 01/02",
      }),
    },
    {
      ...storedContractInstallment({
        id: "old-open",
        recorrencia_indice: 2,
        recorrencia_total: 2,
        total_previsto: 600,
        valor_mensal: 600,
        saldo_aberto: 600,
        data_vencimento: "2027-02-10",
        chave_idempotencia: "contrato:contract-1:old 02/02",
      }),
    },
    {
      id: "payment-1",
      empresa_id: "empresa-a",
      registro_financeiro: "RECEBIMENTO | old-partial | baixa-1",
      tipo_movimento: "entrada",
      natureza: "entrada_avulsa",
      origem_lancamento: "contrato",
      contrato_id: "contract-1",
      cliente_id: "client-1",
      financeiro_origem_id: "old-partial",
      baixa_id: "baixa-1",
      baixa_tipo: "parcial",
      status_pagamento: "pago",
      total_previsto: 200,
      data_pagamento: "2027-01-08",
      data_vencimento: "2027-01-08",
      metodo_pagamento: "pix",
      chave_idempotencia: "financeiro:baixa:old-partial:baixa-1:movimento",
    },
  );
  const targets = [
    contractInstallment({
      recorrencia_indice: 1,
      recorrencia_total: 2,
      data_vencimento: "2027-02-10",
      total_previsto: 500,
      valor_mensal: 500,
      saldo_aberto: 500,
      chave_idempotencia: "contrato:contract-1:parcela 01/02",
    }),
    contractInstallment({
      recorrencia_indice: 2,
      recorrencia_total: 2,
      data_vencimento: "2027-03-10",
      total_previsto: 500,
      valor_mensal: 500,
      saldo_aberto: 500,
      chave_idempotencia: "contrato:contract-1:parcela 02/02",
    }),
  ];

  const response = await result(await handleRequest(request({
    operation: "reconcile_contract_financial",
    contractId: "contract-1",
    installments: targets,
  }), state.deps));

  assertEquals(response.status, 200);
  assertEquals(response.body.summary.settledAmount, 200);
  assertEquals(response.body.summary.remainingAmount, 800);
  assertEquals(response.body.summary.closedPartial, 1);
  assert(!state.stores.Financeiro.some((row: any) => row.id === "old-open"));
  const preserved = state.stores.Financeiro.find((row: any) => row.id === "old-partial");
  assert(preserved);
  assertEquals(preserved.status_pagamento, "pago");
  assertEquals(preserved.total_previsto, 200);
  assertEquals(preserved.total_baixado, 200);
  assertEquals(preserved.saldo_aberto, 0);
  const payment = state.stores.Financeiro.find((row: any) => row.id === "payment-1");
  assert(payment);
  assertEquals(payment.metodo_pagamento, "pix");
  assertEquals(payment.data_pagamento, "2027-01-08");

  const replacements = state.stores.Financeiro
    .filter((row: any) => String(row.chave_idempotencia || "").startsWith("contrato:contract-1:parcela "))
    .sort((a: any, b: any) => String(a.data_vencimento).localeCompare(String(b.data_vencimento)));
  assertEquals(replacements.length, 2);
  assertEquals(replacements.map((row: any) => row.total_previsto), [300, 500]);
  assertEquals(replacements.map((row: any) => row.data_vencimento), ["2027-02-10", "2027-03-10"]);
});

Deno.test("baixa estornada preserva o histórico e substitui a obrigação antiga sem apagar a trilha", async () => {
  const state = setup({ role: "admin" });
  Object.assign(state.stores.Contrato[0], {
    codigo_contrato: "C-1",
    data_inicio: "2027-02-10",
    tipo_valor: "total",
    condicoes_pagamento: "Pagamento integral no início.",
    numero_parcelas: 1,
    dia_vencimento: 10,
    duracao_minima_meses: 1,
    verba_anuncio: 0,
    valor_mensal: 500,
  });
  state.stores.Financeiro.push(
    storedContractInstallment({
      id: "old-reversed",
      total_previsto: 500,
      valor_mensal: 500,
      saldo_aberto: 500,
      total_baixado: 0,
      status_pagamento: "pendente",
      data_vencimento: "2027-01-10",
      chave_idempotencia: "contrato:contract-1:old",
    }),
    {
      id: "payment-reversed",
      empresa_id: "empresa-a",
      financeiro_origem_id: "old-reversed",
      baixa_id: "baixa-1",
      baixa_tipo: "total",
      status_pagamento: "pago",
      total_previsto: 200,
      data_pagamento: "2027-01-08",
    },
    {
      id: "reversal-1",
      empresa_id: "empresa-a",
      financeiro_origem_id: "old-reversed",
      baixa_id: "estorno-1",
      baixa_tipo: "estorno",
      baixa_estorno_de_id: "payment-reversed",
      status_pagamento: "pago",
      total_previsto: -200,
      data_pagamento: "2027-01-09",
    },
  );
  const target = contractInstallment({
    total_previsto: 500,
    valor_mensal: 500,
    saldo_aberto: 500,
    data_vencimento: "2027-02-10",
    chave_idempotencia: "contrato:contract-1:pagamento 01/01",
  });
  const response = await result(await handleRequest(request({
    operation: "reconcile_contract_financial",
    contractId: "contract-1",
    installments: [target],
  }), state.deps));

  assertEquals(response.status, 200);
  assertEquals(response.body.summary.settledAmount, 0);
  assertEquals(response.body.summary.preservedHistorical, 1);
  assertEquals(response.body.summary.created, 1);
  assert(state.stores.Financeiro.some((row: any) => row.id === "payment-reversed"));
  assert(state.stores.Financeiro.some((row: any) => row.id === "reversal-1"));
  const old = state.stores.Financeiro.find((row: any) => row.id === "old-reversed");
  assert(old);
  assertEquals(old.status_pagamento, "cancelado");
  assertEquals(old.saldo_aberto, 0);
});

Deno.test("comercial pode reconciliar cobrança pelo contrato sem ganhar acesso direto ao Financeiro", async () => {
  const state = setup({ role: "comercial" });
  Object.assign(state.stores.Contrato[0], {
    codigo_contrato: "C-1",
    data_inicio: "2027-02-10",
    tipo_valor: "total",
    condicoes_pagamento: "Pagamento integral no início.",
    numero_parcelas: 1,
    dia_vencimento: 10,
    duracao_minima_meses: 1,
    verba_anuncio: 0,
    valor_mensal: 500,
  });
  const target = contractInstallment({
    total_previsto: 500,
    valor_mensal: 500,
    saldo_aberto: 500,
    data_vencimento: "2027-02-10",
    chave_idempotencia: "contrato:contract-1:pagamento 01/01",
  });
  const response = await result(await handleRequest(request({
    operation: "reconcile_contract_financial",
    contractId: "contract-1",
    installments: [target],
  }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.summary.created, 1);

  const directFinance = await result(await handleRequest(request({
    operation: "command",
    resource: "Financeiro",
    action: "create",
    data: target,
  }), state.deps));
  assertEquals(directFinance.status, 403);
});

Deno.test("condição personalizada remove cobranças automáticas abertas e preserva o saldo para lançamento manual", async () => {
  const state = setup({ role: "admin" });
  Object.assign(state.stores.Contrato[0], {
    data_inicio: "2027-02-10",
    tipo_valor: "total",
    condicoes_pagamento: "Pagamento conforme marcos do projeto.",
    numero_parcelas: 0,
    dia_vencimento: 0,
    duracao_minima_meses: 1,
    verba_anuncio: 0,
    valor_mensal: 1000,
  });
  state.stores.Financeiro.push({
    ...storedContractInstallment({
      id: "old-open",
      total_previsto: 1000,
      valor_mensal: 1000,
      saldo_aberto: 1000,
      data_vencimento: "2027-02-10",
      chave_idempotencia: "contrato:contract-1:old",
    }),
  });

  const response = await result(await handleRequest(request({
    operation: "reconcile_contract_financial",
    contractId: "contract-1",
    installments: [],
    manual: true,
  }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.summary.manualRequired, true);
  assertEquals(response.body.summary.deleted, 1);
  assertEquals(response.body.summary.created, 0);
  assertEquals(response.body.summary.remainingAmount, 1000);
  assert(!state.stores.Financeiro.some((row: any) => row.id === "old-open"));
});

Deno.test("integração ChatGPT fica restrita ao Pro e Pro Max", async () => {
  const state = setup({ role: "admin" });
  state.stores.Empresa[0].plano = "business";
  const business = await result(await handleRequest(request({ operation: "get_mcp_access_context" }), state.deps));
  assertEquals(business.status, 403);
  assertEquals(business.body.code, "MCP_PLAN_REQUIRED");

  state.stores.Empresa[0].plano = "pro";
  const pro = await result(await handleRequest(request({ operation: "get_mcp_access_context" }), state.deps));
  assertEquals(pro.status, 200);
  assertEquals(pro.body.mcpAllowed, true);
  assertEquals(pro.body.plan, "pro");
});

Deno.test("iniciar captacao libera entregaveis individuais sem concluir a etapa e sem duplicar", async () => {
  const state = setup({ role: "admin" });
  state.stores.Catalogo.push({
    id: "product-1", empresa_id: "empresa-a", nome_produto: "Plano reels", qtd_videos: 2,
  });
  const recording = {
    id: "recording-1", empresa_id: "empresa-a", ciclo_mensal_id: "cycle-1",
    tipo: "gravacao", titulo: "Gravar, selecionar e enviar materiais para edição",
    ordem: 5, status: "pendente", concluida: false, responsavel_id: "access-1",
  };
  const schedule = { ...recording, id: "recording-agenda", titulo: "Agendar gravação", ordem: 4 };
  const later = { ...recording, id: "recording-later", titulo: "Gravar em outra data", ordem: 6 };
  const editing = { ...recording, id: "editing-1", tipo: "edicao", titulo: "Editar materiais", ordem: 7 };
  state.stores.Tarefa.push(schedule, recording, later, editing);
  const command = (id: string) => request({
    operation: "command", resource: "Tarefa", action: "update", id,
    data: { status: "em_andamento", concluida: false },
  });

  const scheduled = await result(await handleRequest(command(schedule.id), state.deps));
  assertEquals(scheduled.status, 200);
  assertEquals(state.stores.PecaConteudo.length, 0);

  const started = await result(await handleRequest(command(recording.id), state.deps));
  assertEquals(started.status, 200);
  assertEquals(started.body.record.status, "em_andamento");
  assertEquals(started.body.deliveryGeneration.pieces_created, 2);
  assertEquals(state.stores.PecaConteudo.length, 2);
  assert(state.stores.PecaConteudo.every((piece: any) =>
    piece.status_da_peca === "producao" && piece.responsavel_id === "access-1"));
  assertEquals(state.stores.Tarefa.find((row: any) => row.id === later.id).status, "pendente");

  // Depois de editar o primeiro vídeo, uma repetição do comando não o substitui.
  state.stores.PecaConteudo[0].link_do_arquivo = "https://drive.google.com/file/d/video-1/view";
  state.stores.PecaConteudo[0].tema_titulo = "Título revisado";
  const repeated = await result(await handleRequest(command(recording.id), state.deps));
  assertEquals(repeated.status, 200);
  assertEquals(repeated.body.deliveryGeneration.pieces_created, 0);
  assertEquals(state.stores.PecaConteudo.length, 2);
  assertEquals(state.stores.PecaConteudo[0].tema_titulo, "Título revisado");
  assertEquals(state.stores.PecaConteudo[0].link_do_arquivo, "https://drive.google.com/file/d/video-1/view");
});

Deno.test("concluir captacao ja iniciada nao repete geracao de entregaveis", async () => {
  const state = setup({ role: "admin" });
  state.stores.Catalogo.push({ id: "product-1", empresa_id: "empresa-a", nome_produto: "Plano reels", qtd_videos: 2 });
  const recording = {
    id: "recording-fast", empresa_id: "empresa-a", ciclo_mensal_id: "cycle-1",
    tipo: "gravacao", titulo: "Gravar e selecionar materiais",
    ordem: 5, status: "pendente", concluida: false, responsavel_id: "access-1",
  };
  state.stores.Tarefa.push(recording);

  const started = await result(await handleRequest(request({
    operation: "command", resource: "Tarefa", action: "update", id: recording.id,
    data: { status: "em_andamento", concluida: false },
  }), state.deps));
  assertEquals(started.status, 200);
  assertEquals(started.body.deliveryGeneration.pieces_created, 2);

  const completed = await result(await handleRequest(request({
    operation: "command", resource: "Tarefa", action: "update", id: recording.id,
    data: { status: "concluida", concluida: true },
  }), state.deps));
  assertEquals(completed.status, 200);
  assertEquals(completed.body.deliveryGeneration, undefined);
  assertEquals(state.stores.PecaConteudo.length, 2);
});

Deno.test("lote controla concorrencia das consultas reais inclusive historico privado", async () => {
  const state = setup();
  const entities = state.deps.createClient().asServiceRole.entities;
  let active = 0;
  let maximum = 0;
  for (const name of ["Tarefa", "Cliente", "CicloMensal", "PecaConteudo", "ConversaIA", "MensagemIA", "RoteiroGeracao"]) {
    const original = entities[name].filter as (...args: any[]) => Promise<any>;
    entities[name].filter = async (...args: any[]) => {
      active++;
      maximum = Math.max(maximum, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      try { return await original(...args); } finally { active--; }
    };
  }
  const response = await result(await handleRequest(request({ operation: "list_resources", resources: ["Tarefa", "Cliente", "CicloMensal", "PecaConteudo", "ConversaIA", "MensagemIA", "RoteiroGeracao"], allow_partial: true }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(Object.keys(response.body.resources).length, 7);
  assert(maximum <= 2, `Consultas simultaneas: ${maximum}`);
  assertEquals(active, 0);
});

Deno.test("filtro operacional recupera somente registros de um ciclo e da empresa autorizada", async () => {
  const state = setup({ role: "admin" });
  state.stores.Tarefa.push(
    { id: "task-a", empresa_id: "empresa-a", ciclo_mensal_id: "cycle-1", status: "concluida" },
    { id: "task-b", empresa_id: "empresa-a", ciclo_mensal_id: "cycle-2", status: "pendente" },
    { id: "task-other", empresa_id: "empresa-b", ciclo_mensal_id: "cycle-1", status: "pendente" },
  );
  state.stores.PecaConteudo.push(
    { id: "piece-a", empresa_id: "empresa-a", ciclo_mensal_id: "cycle-1" },
    { id: "piece-b", empresa_id: "empresa-a", ciclo_mensal_id: "cycle-2" },
  );
  const read = await result(await handleRequest(request({
    operation: "list_resources", resources: ["Tarefa", "PecaConteudo"], allow_partial: true,
    filters: {
      Tarefa: { ciclo_mensal_id: "cycle-1" },
      PecaConteudo: { ciclo_mensal_id: "cycle-1" },
    },
  }), state.deps));
  assertEquals(read.status, 200);
  assertEquals(read.body.resources.Tarefa.map((item: any) => item.id), ["task-a"]);
  assertEquals(read.body.resources.PecaConteudo.map((item: any) => item.id), ["piece-a"]);
  const all = await result(await handleRequest(request({
    operation: "list_resources", resources: ["Tarefa"],
  }), state.deps));
  assertEquals(all.body.resources.Tarefa.length, 2);
});

Deno.test("filtros do cliente nao podem alterar empresa nem usar operadores arbitrarios", async () => {
  const state = setup({ role: "admin" });
  for (const filters of [
    { Tarefa: { empresa_id: "empresa-b" } },
    { Tarefa: { ciclo_mensal_id: { $ne: "cycle-1" } } },
    { Financeiro: { ciclo_mensal_id: "cycle-1" } },
    { Tarefa: { ciclo_mensal_id: "cycle-1", status: "concluida" } },
  ]) {
    const response = await result(await handleRequest(request({
      operation: "list_resources", resources: ["Tarefa"], allow_partial: true, filters,
    }), state.deps));
    assertEquals(response.status, 400);
    assertEquals(response.body.code, "INVALID_OPERATIONAL_FILTER");
  }
});

Deno.test("erro de rede no GET nao vira registro inexistente", async () => {
  const state = setup();
  state.deps.createClient().asServiceRole.entities.Tarefa.get = async () => { throw Object.assign(new Error("private-error"), { status: 503 }); };
  const response = await result(await handleRequest(request({ operation: "get_record", resource: "Tarefa", id: "task-1" }), state.deps));
  assertEquals(response.status, 503);
  assertEquals(response.body.code, "DATA_READ_UNAVAILABLE");
  assert(!JSON.stringify(response.body).includes("private-error"));
});

Deno.test("leitura parcial isola recurso proibido sem ampliar permissao", async () => {
  const state = setup({ role: "producao" });
  const partial = await result(await handleRequest(request({ operation: "list_resources", resources: ["Tarefa", "Financeiro"], allow_partial: true }), state.deps));
  assertEquals(partial.status, 200);
  assertEquals(partial.body.resources.Tarefa, []);
  assert(!("Financeiro" in partial.body.resources));
  assertEquals(partial.body.errors.Financeiro.status, 403);
  const strict = await result(await handleRequest(request({ operation: "list_resources", resources: ["Tarefa", "Financeiro"] }), state.deps));
  assertEquals(strict.status, 403);
});

Deno.test("falha de recurso nao derruba outros resultados no modo parcial", async () => {
  const state = setup();
  state.deps.createClient().asServiceRole.entities.Cliente.filter = async () => { throw new Error("private-storage-failure"); };
  const response = await result(await handleRequest(request({ operation: "list_resources", resources: ["Tarefa", "Cliente"], allow_partial: true }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.resources.Tarefa, []);
  assertEquals(response.body.errors.Cliente.code, "RESOURCE_READ_FAILED");
  assert(!JSON.stringify(response.body).includes("private-storage-failure"));
});

Deno.test("429 em leitura parcial preserva o status para evitar retentativa agressiva", async () => {
  const state = setup();
  state.deps.createClient().asServiceRole.entities.CicloMensal.filter = async () => {
    throw Object.assign(new Error("backend throttle"), { status: 429 });
  };
  const response = await result(await handleRequest(request({
    operation: "list_resources", resources: ["CicloMensal", "Tarefa"], allow_partial: true,
  }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.resources.Tarefa, []);
  assertEquals(response.body.errors.CicloMensal.status, 429);
  assertEquals(response.body.errors.CicloMensal.code, "DATA_READ_RATE_LIMITED");
  assert(!JSON.stringify(response.body).includes("backend throttle"));
});

Deno.test("historico compartilhado consulta a conversa uma vez por requisicao", async () => {
  const state = setup();
  state.stores.ConversaIA.push({ id: "shared-script", empresa_id: "empresa-a", tipo: "roteiro", cliente_id: "client-1", nextos_owner_user_id: "user-2" });
  for (let index = 0; index < 30; index++) state.stores.MensagemIA.push({ id: `message-${index}`, empresa_id: "empresa-a", conversa_id: "shared-script", nextos_owner_user_id: "user-2", conteudo: "Roteiro", role: "assistant" });
  const entity = state.deps.createClient().asServiceRole.entities.ConversaIA;
  const originalGet = entity.get;
  let reads = 0;
  entity.get = async (id: string) => { reads++; return originalGet(id); };
  const response = await result(await handleRequest(request({ operation: "list_related_records", resource: "MensagemIA", field: "conversa_id", value: "shared-script" }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.records.length, 30);
  assertEquals(reads, 1);
  state.stores.ConversaIA.find((item) => item.id === "shared-script").cliente_id = "";
  const privateRead = await result(await handleRequest(request({ operation: "list_related_records", resource: "MensagemIA", field: "conversa_id", value: "shared-script" }), state.deps));
  assertEquals(privateRead.body.records, []);
  assertEquals(reads, 2);
});

Deno.test("falha ao ler conversa nao vira historico vazio bem sucedido", async () => {
  const state = setup();
  state.stores.MensagemIA.push({ id: "message-1", empresa_id: "empresa-a", conversa_id: "shared-script", nextos_owner_user_id: "user-2", conteudo: "Roteiro", role: "assistant" });
  state.deps.createClient().asServiceRole.entities.ConversaIA.get = async () => { throw new Error("temporary failure"); };
  const response = await result(await handleRequest(request({ operation: "list_related_records", resource: "MensagemIA", field: "conversa_id", value: "shared-script" }), state.deps));
  assertEquals(response.status, 500);
  assert(!("records" in response.body));
});

Deno.test("producao le somente projecao operacional de contrato", async () => {
  const state = setup();
  const response = await result(await handleRequest(request({ operation: "list_resources", resources: ["Contrato"] }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.resources.Contrato[0].nome_contrato, "Contrato operacional");
  assert(!("valor_mensal" in response.body.resources.Contrato[0]));
});

Deno.test("COMERCIAL le somente a identidade juridica projetada para propostas", async () => {
  const state = setup({ role: "comercial" });
  state.stores.AppConfig.push({
    id: "config-1",
    empresa_id: "empresa-a",
    config_key: "next_legal_contracting_party",
    razao_social: "Next Teste Ltda",
    nome_fantasia: "Next Teste",
    cpf_cnpj: "00.000.000/0001-00",
    endereco_completo: "campo que nao pode sair",
  });
  const response = await result(await handleRequest(request({ operation: "get_proposal_company_identity" }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.companyIdentity, {
    razao_social: "Next Teste Ltda",
    nome_fantasia: "Next Teste",
    cpf_cnpj: "00.000.000/0001-00",
  });
});

Deno.test("identidade juridica de propostas falha fechada por permissao e duplicidade", async () => {
  const productionState = setup({ role: "producao" });
  const forbidden = await result(await handleRequest(request({ operation: "get_proposal_company_identity" }), productionState.deps));
  assertEquals(forbidden.status, 403);

  const commercialState = setup({ role: "comercial" });
  commercialState.stores.AppConfig.push(
    { id: "config-1", empresa_id: "empresa-a", config_key: "next_legal_contracting_party" },
    { id: "config-2", empresa_id: "empresa-a", config_key: "next_legal_contracting_party" },
  );
  const duplicate = await result(await handleRequest(request({ operation: "get_proposal_company_identity" }), commercialState.deps));
  assertEquals(duplicate.status, 409);
  assertEquals(duplicate.body.code, "DUPLICATE_COMPANY_SETTINGS");
});

Deno.test("leitura relacionada filtra no backend e bloqueia campo ou conjunto inseguros", async () => {
  const state = setup();
  state.stores.Tarefa.push(
    { id: "task-related", empresa_id: "empresa-a", titulo: "Relacionada", ciclo_mensal_id: "cycle-1" },
    { id: "task-other", empresa_id: "empresa-a", titulo: "Outra", ciclo_mensal_id: "cycle-2" },
  );
  const related = await result(await handleRequest(request({
    operation: "list_related_records", resource: "Tarefa", field: "ciclo_mensal_id", value: "cycle-1",
  }), state.deps));
  assertEquals(related.status, 200);
  assertEquals(related.body.records.map((item: any) => item.id), ["task-related"]);

  const invalidField = await result(await handleRequest(request({
    operation: "list_related_records", resource: "Tarefa", field: "cliente_id", value: "client-1",
  }), state.deps));
  assertEquals(invalidField.status, 400);
  assertEquals(invalidField.body.code, "RELATED_FILTER_NOT_ALLOWED");

  state.stores.Tarefa.splice(0, state.stores.Tarefa.length, ...Array.from({ length: 500 }, (_, index) => ({
    id: `task-${index}`,
    empresa_id: "empresa-a",
    titulo: `Tarefa ${index}`,
    ciclo_mensal_id: "cycle-1",
  })));
  const limited = await result(await handleRequest(request({
    operation: "list_related_records", resource: "Tarefa", field: "ciclo_mensal_id", value: "cycle-1",
  }), state.deps));
  assertEquals(limited.status, 409);
  assertEquals(limited.body.code, "RELATED_SCOPE_LIMIT");
});

Deno.test("Produção recebe feedback de roteiro do próprio tenant sem poder alterar aprovação", async () => {
  const state = setup();
  state.stores.RoteiroGeracao.push(
    {
      id: "script-a", empresa_id: "empresa-a", conversa_id: "shared-cycle", ciclo_mensal_id: "cycle-1",
      aprovacao_cliente_status: "ajuste_solicitado",
      aprovacao_cliente_comentario: "[2027-01-10 10:00] Alterar V2, manter V1",
      ajuste_cliente_solicitado_em: "2027-01-10T10:00:00Z",
      segredo_interno: "não expor",
    },
    { id: "script-b", empresa_id: "empresa-b", conversa_id: "other-cycle", ciclo_mensal_id: "cycle-1", aprovacao_cliente_comentario: "outra empresa" },
  );
  const related = await result(await handleRequest(request({
    operation: "list_related_records", resource: "RoteiroGeracao", field: "ciclo_mensal_id", value: "cycle-1",
  }), state.deps));
  assertEquals(related.status, 200);
  assertEquals(related.body.records.length, 1);
  assertEquals(related.body.records[0].aprovacao_cliente_status, "ajuste_solicitado");
  assertEquals(related.body.records[0].aprovacao_cliente_comentario, "[2027-01-10 10:00] Alterar V2, manter V1");
  assert(!("segredo_interno" in related.body.records[0]));

  const write = await result(await handleRequest(request({
    operation: "command", resource: "RoteiroGeracao", action: "update", id: "script-a",
    data: { aprovacao_cliente_status: "aprovado" },
  }), state.deps));
  assert(write.status >= 400);
  assertEquals(state.stores.RoteiroGeracao[0].aprovacao_cliente_status, "ajuste_solicitado");
});

Deno.test("ADMIN não troca cliente de contrato com documento emitido", async () => {
  const state = setup({ role: "admin" });
  state.stores.ContratoDocumento.push({
    id: "document-1", contrato_id: "contract-1", cliente_id: "client-1", status_documento: "emitido",
  });
  const response = await result(await handleRequest(request({
    operation: "command", resource: "Contrato", action: "update", id: "contract-1", data: { cliente_id: "client-2" },
  }), state.deps));
  assertEquals(response.status, 409);
  assertEquals(response.body.code, "CONTRACT_CLIENT_IMMUTABLE");
  assertEquals(state.stores.Contrato[0].cliente_id, "client-1");
});

Deno.test("ADMIN pode corrigir cliente antes de qualquer documento emitido", async () => {
  const state = setup({ role: "admin" });
  state.stores.Cliente.push({ id: "client-2", empresa_id: "empresa-a", nome: "Cliente corrigido", arquivado: false });
  const response = await result(await handleRequest(request({
    operation: "command", resource: "Contrato", action: "update", id: "contract-1", data: { cliente_id: "client-2" },
  }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(state.stores.Contrato[0].cliente_id, "client-2");
});

Deno.test("Contrato comercial é criado sem responsável individual", async () => {
  const state = setup({ role: "admin" });
  const response = await result(await handleRequest(request({
    operation: "command", resource: "Contrato", action: "create",
    data: { nome_contrato: "Contrato de Marketing", cliente_id: "client-1" },
  }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.record.responsavel_id, undefined);
});

Deno.test("Contrato não aceita nova atribuição individual antes do ciclo", async () => {
  const state = setup({ role: "admin" });
  const response = await result(await handleRequest(request({
    operation: "command", resource: "Contrato", action: "update", id: "contract-1",
    data: { responsavel_id: "access-1" },
  }), state.deps));
  assertEquals(response.status, 400);
  assertEquals(response.body.code, "FIELD_NOT_ALLOWED");
});

Deno.test("producao nao altera campos financeiros ou relacionais do ciclo", async () => {
  const state = setup();
  state.stores.CicloMensal[0].responsavel_id = "access-1";
  const response = await result(await handleRequest(request({ operation: "command", resource: "CicloMensal", action: "update", id: "cycle-1", data: { orcamento: 1 } }), state.deps));
  const createResponse = await result(await handleRequest(request({ operation: "command", resource: "CicloMensal", action: "create", data: { contrato_id: "contract-1", cliente_id: "forged-client" } }), state.deps));
  assertEquals(response.status, 403);
  assertEquals(response.body.code, "SENSITIVE_FIELD_FORBIDDEN");
  assertEquals(createResponse.status, 403);
  assertEquals(state.updates, 0);
});

Deno.test("somente ADMIN altera a competencia de um ciclo existente", async () => {
  const productionState = setup({ role: "producao" });
  productionState.stores.CicloMensal[0].responsavel_id = "access-1";
  const forbidden = await result(await handleRequest(request({
    operation: "command", resource: "CicloMensal", action: "update", id: "cycle-1", data: { mes_referencia: "2027-02" },
  }), productionState.deps));
  assertEquals(forbidden.status, 403);
  assertEquals(forbidden.body.code, "SENSITIVE_FIELD_FORBIDDEN");
  assertEquals(productionState.stores.CicloMensal[0].mes_referencia, "2027-01");

  const adminState = setup({ role: "admin" });
  adminState.stores.CicloMensal[0].responsavel_id = "access-1";
  const allowed = await result(await handleRequest(request({
    operation: "command", resource: "CicloMensal", action: "update", id: "cycle-1", data: { mes_referencia: "2027-02" },
  }), adminState.deps));
  assertEquals(allowed.status, 200);
  assertEquals(adminState.stores.CicloMensal[0].mes_referencia, "2027-02");
});

Deno.test("ADMIN grava período completo do ciclo e Produção só recebe leitura desses marcos", async () => {
  const adminState = setup({ role: "admin" });
  adminState.stores.CicloMensal[0].responsavel_id = "access-1";
  adminState.stores.CicloMensal[0].responsaveis_ids = ["access-1"];
  const updated = await result(await handleRequest(request({
    operation: "command",
    resource: "CicloMensal",
    action: "update",
    id: "cycle-1",
    data: {
      periodo_inicio: "2027-02-01",
      periodo_fim: "2027-03-02",
      prazo_do_mes: "2027-03-02",
    },
  }), adminState.deps));
  assertEquals(updated.status, 200);
  assertEquals(adminState.stores.CicloMensal[0].periodo_inicio, "2027-02-01");
  assertEquals(adminState.stores.CicloMensal[0].periodo_fim, "2027-03-02");

  adminState.stores.Catalogo.push({
    id: "product-1",
    empresa_id: "empresa-a",
    nome_produto: "Plano teste",
    status: "ativo",
    arquivado: false,
  });
  const created = await result(await handleRequest(request({
    operation: "command",
    resource: "CicloMensal",
    action: "create",
    data: {
      nome_ciclo: "Ciclo fev/mar",
      contrato_id: "contract-1",
      cliente_id: "client-1",
      produto_id: "product-1",
      mes_referencia: "2027-02",
      periodo_inicio: "2027-02-01",
      periodo_fim: "2027-03-02",
      prazo_do_mes: "2027-03-02",
      responsavel_id: "access-1",
      responsaveis_ids: ["access-1"],
    },
  }), adminState.deps));
  assertEquals(created.status, 200);
  assertEquals(created.body.record.periodo_inicio, "2027-02-01");
  assertEquals(created.body.record.periodo_fim, "2027-03-02");

  const productionState = setup({ role: "producao" });
  productionState.stores.CicloMensal[0].responsavel_id = "access-1";
  productionState.stores.CicloMensal[0].responsaveis_ids = ["access-1"];
  const listed = await result(await handleRequest(request({
    operation: "list_resources",
    resources: ["CicloMensal"],
  }), productionState.deps));
  assertEquals(listed.status, 200);
  assertEquals(listed.body.resources.CicloMensal[0].periodo_inicio, "2027-01-01");
  assertEquals(listed.body.resources.CicloMensal[0].periodo_fim, "2027-01-31");

  const denied = await result(await handleRequest(request({
    operation: "command",
    resource: "CicloMensal",
    action: "update",
    id: "cycle-1",
    data: { periodo_inicio: "2027-02-01" },
  }), productionState.deps));
  assertEquals(denied.status, 403);
  assertEquals(denied.body.code, "SENSITIVE_FIELD_FORBIDDEN");
});

Deno.test("somente ADMIN altera o vencimento de uma conta existente", async () => {
  const financeState = setup({ role: "financeiro" });
  financeState.stores.Financeiro.push({
    id: "finance-1", empresa_id: "empresa-a", registro_financeiro: "Mensalidade",
    tipo_movimento: "entrada", natureza: "conta_receber", status_pagamento: "pendente",
    data_vencimento: "2027-01-15", total_previsto: 1000,
  });
  const forbidden = await result(await handleRequest(request({
    operation: "command", resource: "Financeiro", action: "update", id: "finance-1", data: { data_vencimento: "2027-01-25" },
  }), financeState.deps));
  assertEquals(forbidden.status, 403);
  assertEquals(forbidden.body.code, "SENSITIVE_FIELD_FORBIDDEN");
  assertEquals(financeState.stores.Financeiro[0].data_vencimento, "2027-01-15");

  const adminState = setup({ role: "admin" });
  adminState.stores.Financeiro.push({
    id: "finance-1", empresa_id: "empresa-a", registro_financeiro: "Mensalidade",
    tipo_movimento: "entrada", natureza: "conta_receber", status_pagamento: "pendente",
    data_vencimento: "2027-01-15", total_previsto: 1000,
  });
  const allowed = await result(await handleRequest(request({
    operation: "command", resource: "Financeiro", action: "update", id: "finance-1", data: { data_vencimento: "2027-01-25" },
  }), adminState.deps));
  assertEquals(allowed.status, 200);
  assertEquals(adminState.stores.Financeiro[0].data_vencimento, "2027-01-25");
});

Deno.test("criacao de ciclo fica no handoff do ADMIN e Produção só atua após atribuição", async () => {
  const state = setup();
  const response = await result(await handleRequest(request({ operation: "command", resource: "CicloMensal", action: "create", data: { nome_ciclo: "Novo", contrato_id: "contract-1", mes_referencia: "2027-02", responsavel_id: "access-1" } }), state.deps));
  assertEquals(response.status, 403);
  assertEquals(response.body.code, "PRODUCTION_HANDOFF_REQUIRED");
  assertEquals(state.stores.CicloMensal.length, 1);
});

Deno.test("conversas e mensagens ficam limitadas ao proprietario autenticado", async () => {
  const state = setup();
  const listed = await result(await handleRequest(request({ operation: "list_resources", resources: ["ConversaIA"] }), state.deps));
  const forbidden = await result(await handleRequest(request({ operation: "get_record", resource: "ConversaIA", id: "other" }), state.deps));
  assertEquals(listed.body.resources.ConversaIA.map((item: any) => item.id), ["own"]);
  assertEquals(forbidden.status, 403);
});

Deno.test("leitura relacionada de Roteiros IA busca somente a conversa solicitada sem expor chats privados", async () => {
  const state = setup();
  state.stores.ConversaIA.push(
    {
      id: "shared-cycle",
      empresa_id: "empresa-a",
      titulo: "Pacote do cliente",
      tipo: "roteiro",
      status: "ativa",
      cliente_id: "client-1",
      ciclo_mensal_id: "cycle-1",
      nextos_owner_user_id: "user-2",
      nextos_owner_email: "other@next.test",
    },
    {
      id: "private-cycle",
      empresa_id: "empresa-a",
      titulo: "Chat privado",
      tipo: "roteiro",
      status: "ativa",
      ciclo_mensal_id: "cycle-1",
      nextos_owner_user_id: "user-2",
      nextos_owner_email: "other@next.test",
    },
  );
  state.stores.MensagemIA.push(
    { id: "shared-message", empresa_id: "empresa-a", conversa_id: "shared-cycle", role: "assistant", conteudo: "Roteiro compartilhado", ordem: 1 },
    { id: "private-message", empresa_id: "empresa-a", conversa_id: "private-cycle", role: "assistant", conteudo: "Mensagem privada", ordem: 1 },
  );

  const conversations = await result(await handleRequest(request({
    operation: "list_related_records", resource: "ConversaIA", field: "ciclo_mensal_id", value: "cycle-1",
  }), state.deps));
  assertEquals(conversations.status, 200);
  assertEquals(conversations.body.records.map((item: any) => item.id), ["shared-cycle"]);

  const sharedMessages = await result(await handleRequest(request({
    operation: "list_related_records", resource: "MensagemIA", field: "conversa_id", value: "shared-cycle", sort: "ordem",
  }), state.deps));
  assertEquals(sharedMessages.status, 200);
  assertEquals(sharedMessages.body.records.map((item: any) => item.id), ["shared-message"]);

  const privateMessages = await result(await handleRequest(request({
    operation: "list_related_records", resource: "MensagemIA", field: "conversa_id", value: "private-cycle", sort: "ordem",
  }), state.deps));
  assertEquals(privateMessages.status, 200);
  assertEquals(privateMessages.body.records, []);
});

Deno.test("campos desconhecidos sao rejeitados mesmo quando undefined no cliente", async () => {
  const state = setup();
  const response = await result(await handleRequest(request({ operation: "command", resource: "PecaConteudo", action: "create", data: { nome_peca: "Peca", orcamento: null } }), state.deps));
  assertEquals(response.status, 400);
  assertEquals(response.body.code, "FIELD_NOT_ALLOWED");
});

Deno.test("COMERCIAL tem delete, archive, restore e purge de Cliente negados no backend", async () => {
  const state = setup({ role: "comercial" });
  const attempts = [
    { action: "delete", expectedStatus: 403, expectedCode: "FORBIDDEN" },
    { action: "archive", expectedStatus: 403, expectedCode: "FORBIDDEN" },
    { action: "restore", expectedStatus: 403, expectedCode: "FORBIDDEN" },
    { action: "purge", expectedStatus: 400, expectedCode: "ACTION_NOT_ALLOWED" },
  ];

  for (const attempt of attempts) {
    const response = await result(await handleRequest(request({
      operation: "command", resource: "Cliente", action: attempt.action, id: "client-1", reason: "teste",
    }), state.deps));
    assertEquals(response.status, attempt.expectedStatus);
    assertEquals(response.body.code, attempt.expectedCode);
  }

  assertEquals(state.updates, 0);
  assertEquals(state.stores.Cliente[0].arquivado, false);
});

Deno.test("perfil suspenso e bloqueado antes de qualquer leitura de negocio", async () => {
  const state = setup({ status: "suspenso" });
  const response = await result(await handleRequest(request({ operation: "list_resources", resources: ["CicloMensal"] }), state.deps));
  assertEquals(response.status, 403);
});

Deno.test("falha de auditoria nao reporta mutacao ja concluida como falha", async () => {
  const state = setup({ role: "admin", auditFail: true });
  const response = await result(await handleRequest(request({ operation: "command", resource: "CicloMensal", action: "create", data: { nome_ciclo: "Novo", contrato_id: "contract-1", mes_referencia: "2027-02", responsavel_id: "access-1" } }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.auditRecorded, false);
  assert(state.stores.CicloMensal.some((item: any) => item.nome_ciclo === "Novo"));
});

Deno.test("tarefa operacional exige UsuarioAcesso ativo e grava snapshot canônico", async () => {
  const responsible = {
    id: "responsible-1", user_id: "native-2", email_normalizado: "responsible@next.test", nome: "Responsável",
    status: "ativo", papel: "producao", modulos_habilitados: [...ROLE_MAX_MODULES.producao],
    categorias_responsabilidade: ["gravacao"], arquivado: false,
  };
  const state = setup({ extraProfiles: [responsible] });
  state.stores.CicloMensal[0].responsavel_id = "access-1";
  const response = await result(await handleRequest(request({
    operation: "command", resource: "Tarefa", action: "create", data: {
      titulo: "Gravar", ciclo_mensal_id: "cycle-1", tipo: "gravacao", status: "pendente",
      prioridade: "normal", prazo: "2027-01-20", responsavel_id: responsible.id,
    },
  }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.record.responsavel_id, responsible.id);
  assertEquals(response.body.record.responsavel_nome_snapshot, "Responsável");
  assertEquals(response.body.record.responsavel, "Responsável");
  assert(state.stores.EventoSistema.some((event: any) => event.acao === "responsible_assigned"));
});

Deno.test("responsável ausente, suspenso e ID arbitrário falham fechados", async () => {
  const suspended = {
    id: "suspended-1", user_id: "native-3", email_normalizado: "suspended@next.test", nome: "Suspenso",
    status: "suspenso", papel: "producao", modulos_habilitados: [...ROLE_MAX_MODULES.producao],
    categorias_responsabilidade: ["edicao"], arquivado: false,
  };
  const state = setup({ extraProfiles: [suspended] });
  const base = { titulo: "Editar", ciclo_mensal_id: "cycle-1", tipo: "edicao", status: "pendente", prioridade: "normal", prazo: "2027-01-20" };
  const missing = await result(await handleRequest(request({ operation: "command", resource: "Tarefa", action: "create", data: base }), state.deps));
  const inactive = await result(await handleRequest(request({ operation: "command", resource: "Tarefa", action: "create", data: { ...base, responsavel_id: suspended.id } }), state.deps));
  const arbitrary = await result(await handleRequest(request({ operation: "command", resource: "Tarefa", action: "create", data: { ...base, responsavel_id: "arbitrary" } }), state.deps));
  assertEquals(missing.body.code, "RESPONSIBLE_REQUIRED");
  assertEquals(inactive.body.code, "RESPONSIBLE_INACTIVE");
  assertEquals(arbitrary.body.code, "RESPONSIBLE_NOT_FOUND");
  assert(state.stores.EventoSistema.some((event: any) => event.acao === "responsible_required"));
  assert(state.stores.EventoSistema.some((event: any) => event.acao === "responsible_inactive_detected"));
});

Deno.test("categoria operacional não amplia permissão do perfil", async () => {
  const commercialEditor = {
    id: "commercial-editor", user_id: "native-4", email_normalizado: "commercial@next.test", nome: "Comercial",
    status: "ativo", papel: "comercial", modulos_habilitados: [...ROLE_MAX_MODULES.comercial],
    categorias_responsabilidade: ["edicao"], arquivado: false,
  };
  const state = setup({ extraProfiles: [commercialEditor] });
  const response = await result(await handleRequest(request({ operation: "command", resource: "Tarefa", action: "create", data: {
    titulo: "Editar", ciclo_mensal_id: "cycle-1", tipo: "edicao", status: "pendente",
    prioridade: "normal", prazo: "2027-01-20", responsavel_id: commercialEditor.id,
  } }), state.deps));
  assertEquals(response.status, 403);
  assertEquals(response.body.code, "RESPONSIBLE_NOT_ELIGIBLE");
});

Deno.test("tenant A nao lista, le, altera nem referencia registros do tenant B", async () => {
  const state = setup({ role: "admin" });
  state.stores.Empresa.push({ id: "empresa-b", nome: "Empresa B", status: "ativa", plano: "business", arquivado: false });
  state.stores.Cliente.push({ id: "client-b", empresa_id: "empresa-b", nome: "Cliente B", arquivado: false });
  state.stores.Contrato.push({ id: "contract-b", empresa_id: "empresa-b", nome_contrato: "Contrato B", cliente_id: "client-b", status_contrato: "ativo" });
  state.stores.CicloMensal.push({ id: "cycle-b", empresa_id: "empresa-b", nome_ciclo: "Ciclo B", cliente_id: "client-b", contrato_id: "contract-b", mes_referencia: "2027-01" });
  state.stores.Tarefa.push({ id: "task-b", empresa_id: "empresa-b", titulo: "Tarefa B", ciclo_mensal_id: "cycle-b", tipo: "edicao", status: "pendente", prioridade: "normal", prazo: "2027-01-20" });
  state.stores.PecaConteudo.push({ id: "piece-b", empresa_id: "empresa-b", nome_peca: "Peca B", cliente_id: "client-b", ciclo_mensal_id: "cycle-b", tipo_de_peca: "reels", status_da_peca: "producao", prazo: "2027-01-20" });
  state.stores.Financeiro.push({ id: "finance-b", empresa_id: "empresa-b", registro_financeiro: "B", tipo_movimento: "entrada", natureza: "conta_receber", status_pagamento: "pendente", total_previsto: 1000 });

  const listed = await result(await handleRequest(request({
    operation: "list_resources",
    resources: ["Cliente", "Contrato", "CicloMensal", "Tarefa", "PecaConteudo", "Financeiro"],
  }), state.deps));
  assertEquals(listed.status, 200);
  for (const resource of ["Cliente", "Contrato", "CicloMensal", "Tarefa", "PecaConteudo", "Financeiro"]) {
    assert(!(listed.body.resources[resource] || []).some((item: any) => String(item.id || "").endsWith("-b")), `${resource} vazou dados do tenant B`);
  }

  const directRead = await result(await handleRequest(request({ operation: "get_record", resource: "Cliente", id: "client-b" }), state.deps));
  assertEquals(directRead.status, 404);
  assertEquals(directRead.body.code, "RECORD_NOT_FOUND");

  const directUpdate = await result(await handleRequest(request({ operation: "command", resource: "Cliente", action: "update", id: "client-b", data: { nome: "Tentativa" } }), state.deps));
  assertEquals(directUpdate.status, 404);
  assertEquals(directUpdate.body.code, "RECORD_NOT_FOUND");

  const forgedReference = await result(await handleRequest(request({ operation: "command", resource: "Projeto", action: "create", data: { nome_projeto: "Projeto forjado", cliente_id: "client-b" } }), state.deps));
  assertEquals(forgedReference.status, 400);
  assertEquals(forgedReference.body.code, "TENANT_REFERENCE_FORBIDDEN");
});

Deno.test("roteiro pode ser concluido manualmente com ou sem PDF e aprovacao", async () => {
  const variants = [
    null,
    { drive_cliente_pdf_url: "https://drive.google.com/file/d/pdf/view", aprovacao_cliente_status: "aprovado" },
    { drive_cliente_pdf_url: "https://drive.google.com/file/d/pdf/view", aprovacao_cliente_status: "aguardando_cliente" },
    { drive_cliente_pdf_url: "https://drive.google.com/file/d/pdf/view", aprovacao_cliente_status: "ajuste_solicitado" },
    { drive_cliente_pdf_url: "pdf", aprovacao_cliente_status: "aprovado", aprovacao_cliente_em: "2026-10-01", ultima_revisao_em: "2026-10-02" },
    { drive_cliente_pdf_url: "", drive_producao_pdf_url: "pdf", aprovacao_cliente_status: "" },
  ];

  for (const [index, generation] of variants.entries()) {
    const state = setup({ role: "admin" });
    state.stores.Tarefa.push({
      id: "script-task",
      empresa_id: "empresa-a",
      ciclo_mensal_id: "cycle-1",
      cliente_id: "client-1",
      titulo: "Criar roteiros",
      tipo: "roteiro",
      status: "em_andamento",
      prioridade: "normal",
      prazo: "2027-01-20",
      responsavel_id: "access-1",
      ordem: 3,
    });
    if (generation) {
      state.stores.RoteiroGeracao.push({
        id: `g-${index}`,
        empresa_id: "empresa-a",
        cliente_id: "client-1",
        ciclo_mensal_id: "cycle-1",
        ...generation,
      });
    }
    const response = await result(await handleRequest(request({
      operation: "command",
      resource: "Tarefa",
      action: "update",
      id: "script-task",
      data: { status: "concluida", concluida: true },
    }), state.deps));
    assertEquals(response.status, 200);
    assertEquals(state.stores.PecaConteudo.length, 0);
  }
});

Deno.test("edição sem entregáveis não pode ser concluída automaticamente", async () => {
  const state = setup({ role: "admin" });
  state.stores.Tarefa.push({ id: "edit-task", empresa_id: "empresa-a", ciclo_mensal_id: "cycle-1", titulo: "Editar vídeos", tipo: "edicao", status: "em_andamento", prioridade: "normal", prazo: "2027-01-20", responsavel_id: "access-1" });
  const response = await result(await handleRequest(request({ operation: "command", resource: "Tarefa", action: "update", id: "edit-task", data: { status: "concluida" } }), state.deps));
  assertEquals(response.status, 409);
  assertEquals(response.body.code, "TASK_FINAL_FILES_REQUIRED");
});

function splitPayload() {
  return {
    titulo: "Captação aérea Outubro",
    produto_catalogo_id: "",
    ciclo_mensal_id: "cycle-1",
    projeto_id: "",
    cliente_id: "client-1",
    contrato_id: "contract-1",
    valor_bruto: 1000,
    reserva_percentual: 14.5,
    aliquota_imposto: 15.5,
    custo_ferramentas: 60,
    outras_despesas: 0,
    data_vencimento: "2027-01-20",
    linhas: [
      { id: "gravacao", cargo: "Videomaker", profissional: "Joao", percentual: 25 },
      { id: "edicao", cargo: "Editor de vídeo", profissional: "Maria", percentual: 28 },
      { id: "estrategia", cargo: "Estratégia e operação", profissional: "Pedro", percentual: 17 },
    ],
  };
}

Deno.test("simulação salva não gera contas; confirmação lança despesas do ciclo e é idempotente", async () => {
  const state = setup({ role: "financeiro" });
  const draft = await result(await handleRequest(request({
    operation: "command", resource: "SimulacaoDivisao", action: "create", data: splitPayload(),
  }), state.deps));
  assertEquals(draft.status, 200);
  assertEquals(draft.body.record.status, "rascunho");
  assertEquals(state.stores.Financeiro.length, 0);

  const id = draft.body.record.id;
  const launched = await result(await handleRequest(request({ operation: "commit_financial_split", id }), state.deps));
  assertEquals(launched.status, 200);
  assertEquals(launched.body.simulation.status, "lancada");
  assertEquals(state.stores.Financeiro.length, 3);
  assertEquals(state.stores.Financeiro.map((row: any) => row.total_previsto), [250, 280, 170]);
  for (const row of state.stores.Financeiro) {
    assertEquals(row.natureza, "conta_pagar");
    assertEquals(row.ciclo_mensal_id, "cycle-1");
    assertEquals(row.cliente_id, "client-1");
    assertEquals(row.contrato_id, "contract-1");
    assertEquals(row.status_pagamento, "pendente");
    assert(row.chave_idempotencia.startsWith(`simulacao-divisao:${id}:`));
  }
  const replay = await result(await handleRequest(request({ operation: "commit_financial_split", id }), state.deps));
  assertEquals(replay.status, 200);
  assertEquals(replay.body.alreadyLaunched, true);
  assertEquals(state.stores.Financeiro.length, 3);

  const mutation = await result(await handleRequest(request({
    operation: "command", resource: "SimulacaoDivisao", action: "update", id, data: { valor_bruto: 9999 },
  }), state.deps));
  assertEquals(mutation.status, 409);
  assertEquals(state.stores.SimulacaoDivisao[0].valor_bruto, 1000);
});

Deno.test("divisão impede percentuais maiores que 100 e vínculos inconsistentes", async () => {
  const state = setup({ role: "admin" });
  const bad = splitPayload();
  bad.linhas[0].percentual = 60;
  const percentResponse = await result(await handleRequest(request({
    operation: "command", resource: "SimulacaoDivisao", action: "create", data: bad,
  }), state.deps));
  assertEquals(percentResponse.status, 400);
  assertEquals(percentResponse.body.code, "INVALID_FINANCIAL_SPLIT");
  const second = { id: "client-2", empresa_id: "empresa-a", nome: "Outro cliente" };
  state.stores.Cliente.push(second);
  const mismatch = await result(await handleRequest(request({
    operation: "command", resource: "SimulacaoDivisao", action: "create",
    data: { ...splitPayload(), cliente_id: second.id },
  }), state.deps));
  assertEquals(mismatch.status, 400);
  assertEquals(mismatch.body.code, "SPLIT_CLIENT_MISMATCH");
  assertEquals(state.stores.SimulacaoDivisao.length, 0);
  assertEquals(state.stores.Financeiro.length, 0);
});

Deno.test("produçao não pode ler nem lançar simuladores financeiros", async () => {
  const state = setup({ role: "producao" });
  state.stores.SimulacaoDivisao.push({ id: "split-1", empresa_id: "empresa-a", ...splitPayload(), status: "rascunho" });
  const read = await result(await handleRequest(request({
    operation: "get_record", resource: "SimulacaoDivisao", id: "split-1",
  }), state.deps));
  const launch = await result(await handleRequest(request({ operation: "commit_financial_split", id: "split-1" }), state.deps));
  assertEquals(read.status, 403);
  assertEquals(launch.status, 403);
  assertEquals(state.stores.Financeiro.length, 0);
});

Deno.test("lançamento parcial recupera contas anteriores e cria só funções faltantes", async () => {
  const state = setup({ role: "financeiro" });
  const draft = await result(await handleRequest(request({
    operation: "command", resource: "SimulacaoDivisao", action: "create", data: splitPayload(),
  }), state.deps));
  assertEquals(draft.status, 200);
  const id = draft.body.record.id;
  const previous = {
    id: "payable-existing", empresa_id: "empresa-a", chave_idempotencia: `simulacao-divisao:${id}:gravacao`,
    natureza: "conta_pagar", total_previsto: 250, status_pagamento: "pendente",
  };
  state.stores.Financeiro.push(previous);
  state.stores.SimulacaoDivisao[0].status = "parcial";
  state.stores.SimulacaoDivisao[0].financeiro_ids = [previous.id];
  const recovered = await result(await handleRequest(request({
    operation: "commit_financial_split", id,
  }), state.deps));
  assertEquals(recovered.status, 200);
  assertEquals(recovered.body.simulation.status, "lancada");
  assertEquals(state.stores.Financeiro.length, 3);
  assertEquals(state.stores.Financeiro.filter((row: any) => row.chave_idempotencia === previous.chave_idempotencia).length, 1);
});

Deno.test("baixa oficial de conta a receber cria entrada de caixa parcial, completa depois e é idempotente", async () => {
  const state = setup({ role: "admin" });
  state.stores.Cliente[0].nome = "Top Fit Academia";
  state.stores.Financeiro.push({
    id: "fin-topfit",
    empresa_id: "empresa-a",
    registro_financeiro: "Mensalidade Top Fit",
    tipo_movimento: "entrada",
    natureza: "conta_receber",
    origem_lancamento: "manual",
    cliente_id: "client-1",
    contrato_id: "contract-1",
    categoria: "Mensalidade",
    favorecido: "Top Fit Academia",
    descricao: "Plano mensal",
    data_vencimento: "2027-01-15",
    status_pagamento: "pendente",
    saude_financeira: "em_dia",
    total_previsto: 390,
    total_baixado: 0,
    saldo_aberto: 390,
    arquivado: false,
  });

  const partialPayload = {
    operation: "settle_financial",
    id: "fin-topfit",
    data: {
      valor: 195,
      data_pagamento: "2027-01-10",
      metodo_pagamento: "pix",
      comprovante_url: "base44-private:private/empresa-a/topfit-1.pdf",
      observacao: "Primeiro Pix",
    },
    commandId: "settle-topfit-001",
    origin: "whatsapp",
  };

  const partial = await result(await handleRequest(request(partialPayload), state.deps));
  assertEquals(partial.status, 200);
  assertEquals(partial.body.record.status_pagamento, "parcial");
  assertEquals(partial.body.record.total_baixado, 195);
  assertEquals(partial.body.record.saldo_aberto, 195);
  assertEquals(partial.body.settlement.tipo_movimento, "entrada");
  assertEquals(partial.body.settlement.natureza, "entrada_avulsa");
  assertEquals(partial.body.settlement.baixa_tipo, "parcial");
  assertEquals(partial.body.settlement.total_previsto, 195);
  assertEquals(partial.body.settlement.metodo_pagamento, "pix");
  assertEquals(partial.body.settlement.comprovante_url, "base44-private:private/empresa-a/topfit-1.pdf");
  assertEquals(partial.body.settlement.financeiro_origem_id, "fin-topfit");

  const replay = await result(await handleRequest(request(partialPayload), state.deps));
  assertEquals(replay.status, 200);
  assertEquals(replay.body.idempotentReplay, true);
  assertEquals(state.stores.Financeiro.filter((row: any) => row.financeiro_origem_id === "fin-topfit").length, 1);
  assertEquals(state.stores.Financeiro.find((row: any) => row.id === "fin-topfit").saldo_aberto, 195);

  const final = await result(await handleRequest(request({
    operation: "settle_financial",
    id: "fin-topfit",
    data: {
      valor: 195,
      data_pagamento: "2027-01-15",
      metodo_pagamento: "pix",
      comprovante_url: "base44-private:private/empresa-a/topfit-2.pdf",
      observacao: "Segundo Pix",
    },
    commandId: "settle-topfit-002",
    origin: "whatsapp",
  }), state.deps));

  assertEquals(final.status, 200);
  assertEquals(final.body.record.status_pagamento, "pago");
  assertEquals(final.body.record.total_baixado, 390);
  assertEquals(final.body.record.saldo_aberto, 0);
  assertEquals(final.body.record.data_pagamento, "2027-01-15");
  assertEquals(final.body.settlement.baixa_tipo, "total");
  assertEquals(state.stores.Financeiro.filter((row: any) => row.financeiro_origem_id === "fin-topfit").length, 2);

  const finalReplay = await result(await handleRequest(request({
    operation: "settle_financial", id: "fin-topfit", commandId: "settle-topfit-002",
    data: { valor: 195, data_pagamento: "2027-01-15", metodo_pagamento: "pix", comprovante_url: "base44-private:private/empresa-a/topfit-2.pdf" },
  }), state.deps));
  assertEquals(finalReplay.status, 200);
  assertEquals(finalReplay.body.idempotentReplay, true);
  assertEquals(state.stores.Financeiro.filter((row: any) => row.financeiro_origem_id === "fin-topfit").length, 2);

  const conflict = await result(await handleRequest(request({
    ...partialPayload, data: { ...partialPayload.data, valor: 194 },
  }), state.deps));
  assertEquals(conflict.status, 409);
  assertEquals(conflict.body.code, "FINANCIAL_SETTLEMENT_CONFLICT");
  assertEquals(state.stores.Financeiro.filter((row: any) => row.financeiro_origem_id === "fin-topfit").length, 2);
});

Deno.test("baixa lote impede gravar movimento em outra empresa e em saldo legado sem histórico", async () => {
  const state = setup({ role: "admin" });
  state.stores.Financeiro.push(
    { ...storedContractInstallment({ id: "foreign-batch", empresa_id: "empresa-b", saldo_aberto: 1000 }), empresa_id: "empresa-b" },
    storedContractInstallment({ id: "legacy-batch", status_pagamento: "parcial", total_baixado: 200, saldo_aberto: 800 }),
  );
  const payload = { operation: "settle_financial", commandId: "lot-test-0001", data: { valor: 100, data_pagamento: "2027-01-10", metodo_pagamento: "dinheiro" } };
  const foreign = await result(await handleRequest(request({ ...payload, id: "foreign-batch" }), state.deps));
  assert(foreign.status === 403 || foreign.status === 404);
  const legacy = await result(await handleRequest(request({ ...payload, id: "legacy-batch" }), state.deps));
  assertEquals(legacy.status, 409);
  assertEquals(legacy.body.code, "FINANCIAL_HISTORY_INCOMPLETE");
  assertEquals(state.stores.Financeiro.length, 2);
});

Deno.test("baixa financeira rejeita valor maior que saldo em aberto", async () => {
  const state = setup({ role: "admin" });
  state.stores.Financeiro.push({
    id: "fin-limit",
    empresa_id: "empresa-a",
    registro_financeiro: "Receber cliente",
    tipo_movimento: "entrada",
    natureza: "conta_receber",
    cliente_id: "client-1",
    status_pagamento: "parcial",
    total_previsto: 390,
    total_baixado: 195,
    saldo_aberto: 195,
    data_vencimento: "2027-01-15",
    arquivado: false,
  });

  const response = await result(await handleRequest(request({
    operation: "settle_financial",
    id: "fin-limit",
    data: { valor: 200, data_pagamento: "2027-01-10", metodo_pagamento: "pix" },
    commandId: "settle-overpay-001",
    origin: "whatsapp",
  }), state.deps));

  assertEquals(response.status, 409);
  assertEquals(response.body.code, "FINANCIAL_SETTLEMENT_EXCEEDS_BALANCE");
  assertEquals(state.stores.Financeiro.length, 1);
  assertEquals(state.stores.Financeiro[0].saldo_aberto, 195);
});

Deno.test("exclusao de contrato encerrado remove apenas multa tecnica de rescisao sem historico real", async () => {
  const state = setup({ role: "admin" });
  state.stores.CicloMensal.splice(0);
  state.stores.Contrato[0].status_contrato = "encerrado";
  state.stores.Contrato[0].arquivado = true;
  state.stores.Financeiro.push({
    id: "penalty-1",
    empresa_id: "empresa-a",
    registro_financeiro: "RESCISAO | contract-1 | 2027-01-10",
    contrato_id: "contract-1",
    cliente_id: "client-1",
    origem_lancamento: "contrato",
    natureza: "conta_receber",
    categoria: "Multa rescisória",
    status_pagamento: "pendente",
    total_previsto: 900,
    total_baixado: 0,
    projeto_id: "",
    ciclo_mensal_id: "",
  });

  const response = await result(await handleRequest(request({
    operation: "command",
    resource: "Contrato",
    action: "delete",
    id: "contract-1",
  }), state.deps));

  assertEquals(response.status, 200);
  assertEquals(response.body.record.deleted, true);
  assertEquals(response.body.record.cleanup.termination_penalties_deleted, 1);
  assertEquals(state.stores.Contrato.length, 0);
  assertEquals(state.stores.Financeiro.length, 0);
});

Deno.test("exclusao de contrato continua bloqueada quando existe financeiro real junto da multa tecnica", async () => {
  const state = setup({ role: "admin" });
  state.stores.CicloMensal.splice(0);
  state.stores.Contrato[0].status_contrato = "encerrado";
  state.stores.Contrato[0].arquivado = true;
  state.stores.Financeiro.push(
    {
      id: "penalty-1",
      empresa_id: "empresa-a",
      registro_financeiro: "RESCISAO | contract-1 | 2027-01-10",
      contrato_id: "contract-1",
      cliente_id: "client-1",
      origem_lancamento: "contrato",
      natureza: "conta_receber",
      categoria: "Multa rescisória",
      status_pagamento: "pendente",
      total_baixado: 0,
      projeto_id: "",
      ciclo_mensal_id: "",
    },
    {
      id: "installment-1",
      empresa_id: "empresa-a",
      registro_financeiro: "Mensalidade 1/3",
      contrato_id: "contract-1",
      cliente_id: "client-1",
      origem_lancamento: "contrato",
      natureza: "conta_receber",
      categoria: "Mensalidade",
      status_pagamento: "pendente",
      total_previsto: 3000,
      total_baixado: 0,
    },
  );

  const response = await result(await handleRequest(request({
    operation: "command",
    resource: "Contrato",
    action: "delete",
    id: "contract-1",
  }), state.deps));

  assertEquals(response.status, 409);
  assertEquals(response.body.code, "CONTRACT_DELETE_BLOCKED_BY_HISTORY");
  assertEquals(state.stores.Contrato.length, 1);
  assertEquals(state.stores.Financeiro.length, 2);
});
Deno.test("retentativa de contrato avulso preserva a mesma parcela Pix de R$ 350 antes e depois da baixa", async () => {
  const state = setup({ role: "admin" });
  Object.assign(state.stores.Contrato[0], { status_contrato: "proposta", tipo_valor: "total", valor_mensal: 350, verba_anuncio: 0 });
  const installment = contractInstallment({ tipo_agendamento: "unica", total_previsto: 350, valor_mensal: 350, saldo_aberto: 350 });
  const reconcile = async () => result(await handleRequest(request({
    operation: "reconcile_contract_financial", contractId: "contract-1", installments: [installment],
  }), state.deps));

  const first = await reconcile();
  assertEquals(first.status, 200);
  assertEquals(first.body.summary.created, 1);
  const source = state.stores.Financeiro[0];
  const retried = await reconcile();
  assertEquals(retried.status, 200);
  assertEquals(retried.body.summary.created, 0);
  assertEquals(state.stores.Financeiro.map((row) => row.id), [source.id]);

  Object.assign(source, { status_pagamento: "pago", total_baixado: 350, saldo_aberto: 0, data_pagamento: "2027-02-10", metodo_pagamento: "pix" });
  const afterPayment = await reconcile();
  assertEquals(afterPayment.status, 200);
  assertEquals(afterPayment.body.summary.created, 0);
  assertEquals(afterPayment.body.summary.settledAmount, 350);
  assertEquals(state.stores.Financeiro.map((row) => row.id), [source.id]);
  assertEquals(state.stores.Financeiro[0].status_pagamento, "pago");
});

Deno.test("nexo operacional bloqueia cliente divergente em projeto e ciclo antes da gravação", async () => {
  const state = setup({ role: "admin" });
  state.stores.Cliente.push({ id: "client-2", empresa_id: "empresa-a", nome: "Outro cliente" });
  const project = await result(await handleRequest(request({ operation:"command", resource:"Projeto", action:"create", data:{ nome_projeto:"Inválido", cliente_id:"client-2", contrato_id:"contract-1", responsavel_id:"access-1" } }),state.deps));
  assertEquals(project.status,409); assertEquals(project.body.code,"OPERATIONAL_LINK_MISMATCH"); assertEquals(state.stores.Projeto.length,0);
  const cycle = await result(await handleRequest(request({ operation:"command", resource:"CicloMensal", action:"update", id:"cycle-1", data:{ cliente_id:"client-2" } }),state.deps));
  assertEquals(cycle.status,409); assertEquals(cycle.body.code,"OPERATIONAL_LINK_MISMATCH"); assertEquals(state.stores.CicloMensal[0].cliente_id,"client-1");
});

Deno.test("nexo operacional bloqueia tarefa ligada a entregável de outro ciclo", async () => {
  const state = setup({ role:"admin" });
  state.stores.CicloMensal.push({ ...state.stores.CicloMensal[0], id:"cycle-2" });
  state.stores.PecaConteudo.push({ id:"piece-2",empresa_id:"empresa-a",cliente_id:"client-1",ciclo_mensal_id:"cycle-2" });
  const response = await result(await handleRequest(request({ operation:"command", resource:"Tarefa", action:"create", data:{ titulo:"Inválida",tipo:"edicao",status:"pendente",prioridade:"normal",prazo:"2027-01-11",cliente_id:"client-1",ciclo_mensal_id:"cycle-1",peca_conteudo_id:"piece-2",responsavel_id:"access-1" } }),state.deps));
  assertEquals(response.status,409); assertEquals(response.body.code,"OPERATIONAL_LINK_MISMATCH"); assertEquals(state.stores.Tarefa.length,0);
});

Deno.test("nexo operacional bloqueia ciclo duplicado e contrato avulso em ciclo", async () => {
  const state = setup({ role:"admin" });
  const payload = { operation:"command",resource:"CicloMensal",action:"create",data:{nome_ciclo:"Duplicado",contrato_id:"contract-1",cliente_id:"client-1",mes_referencia:"2027-01",responsavel_id:"access-1"} };
  const duplicate = await result(await handleRequest(request(payload),state.deps));
  assertEquals(duplicate.status,409); assertEquals(duplicate.body.code,"OPERATIONAL_DUPLICATE");
  state.stores.Contrato[0].tipo_valor="total";
  const oneOff = await result(await handleRequest(request({...payload,data:{...payload.data,mes_referencia:"2027-02"}}),state.deps));
  assertEquals(oneOff.status,409); assertEquals(oneOff.body.code,"OPERATIONAL_LINK_MISMATCH"); assertEquals(state.stores.CicloMensal.length,1);
});

Deno.test("nexo operacional não reconcilia cronograma pós-pago com data diferente do contrato", async () => {
  const state = setup({role:"admin"});
  Object.assign(state.stores.Contrato[0],{tipo_valor:"total",valor_mensal:1000,verba_anuncio:0,data_inicio:"2027-01-10",data_fim:"2027-02-15",numero_parcelas:1,condicoes_pagamento:"Pagamento integral no vencimento ao final do contrato."});
  const input = {operation:"reconcile_contract_financial",contractId:"contract-1",installments:[contractInstallment({data_vencimento:"2027-02-14"})]};
  const wrong = await result(await handleRequest(request(input),state.deps));
  assertEquals(wrong.status,409);assertEquals(wrong.body.code,"CONTRACT_POSTPAID_DATE_MISMATCH");assertEquals(state.stores.Financeiro.length,0);
  const correct = await result(await handleRequest(request({...input,installments:[contractInstallment({data_vencimento:"2027-02-15"})]}),state.deps));
  assertEquals(correct.status,200);assertEquals(state.stores.Financeiro[0].data_vencimento,"2027-02-15");
});

Deno.test("nexo operacional impede reescrever cobranças após falha na leitura financeira", async () => {
  const state = setup({role:"admin"});
  Object.assign(state.stores.Contrato[0],{tipo_valor:"total",valor_mensal:1000,verba_anuncio:0});
  state.stores.Financeiro.push(storedContractInstallment({id:"existing"}));
  const deps = {...state.deps,createClient:()=>{const client=state.deps.createClient();client.asServiceRole.entities.Financeiro.filter=async()=>{throw new Error("read failed")};return client;}};
  const response=await result(await handleRequest(request({operation:"reconcile_contract_financial",contractId:"contract-1",installments:[contractInstallment()]}),deps));
  assert(response.status>=400);assertEquals(state.stores.Financeiro.map(row=>row.id),["existing"]);
});

function seedCommercialProposal(state: ReturnType<typeof setup>, overrides: Record<string, unknown> = {}) {
  state.stores.ConversaIA.push({ id:"proposal-1", empresa_id:"empresa-a", tipo:"proposta", status:"ativa", possui_relatorio:true, codigo_proposta:"PROP-TEST-1", cliente_id:"client-1", nextos_owner_user_id:"user-1", ...overrides });
}
function proposedContract(overrides: Record<string, unknown> = {}) {
  return { operation:"command", resource:"Contrato", action:"create", data:{nome_contrato:"Serviço da proposta",cliente_id:"client-1",status_contrato:"proposta",proposta_conversa_id:"proposal-1", ...overrides} };
}
Deno.test("handoff comercial vincula proposta confirmada sem criar cobrança nem projeto", async () => {
  const state=setup({role:"admin"});seedCommercialProposal(state);
  const created=await result(await handleRequest(request(proposedContract()),state.deps));
  assertEquals(created.status,200);assertEquals(created.body.record.proposta_conversa_id,"proposal-1");assertEquals(created.body.record.codigo_proposta_origem,"PROP-TEST-1");assertEquals(created.body.record.status_contrato,"proposta");
  assertEquals(state.stores.Financeiro.length,0);assertEquals(state.stores.Projeto.length,0);assertEquals(state.stores.CicloMensal.length,1);
  const retry=await result(await handleRequest(request(proposedContract()),state.deps));
  assertEquals(retry.status,409);assertEquals(retry.body.code,"PROPOSAL_CONTRACT_DUPLICATE");assertEquals(state.stores.Contrato.length,2);
});
Deno.test("handoff comercial rejeita outro cliente e não permite ativação na criação", async () => {
  const state=setup({role:"admin"});seedCommercialProposal(state);
  state.stores.Cliente.push({id:"client-2",empresa_id:"empresa-a",nome:"Outro cliente"});
  const mismatch=await result(await handleRequest(request(proposedContract({cliente_id:"client-2"})),state.deps));
  assertEquals(mismatch.status,409);assertEquals(mismatch.body.code,"PROPOSAL_CLIENT_MISMATCH");
  const active=await result(await handleRequest(request(proposedContract({status_contrato:"ativo"})),state.deps));
  assertEquals(active.status,409);assertEquals(active.body.code,"PROPOSAL_DRAFT_REQUIRED");assertEquals(state.stores.Contrato.length,1);
});
Deno.test("handoff comercial protege proposta de outro usuário ou empresa", async () => {
  const state=setup({role:"admin"});seedCommercialProposal(state,{nextos_owner_user_id:"other"});
  const foreign=await result(await handleRequest(request(proposedContract()),state.deps));assertEquals(foreign.status,404);
  Object.assign(state.stores.ConversaIA.at(-1),{nextos_owner_user_id:"user-1",empresa_id:"empresa-b"});
  assertEquals((await result(await handleRequest(request(proposedContract()),state.deps))).status,404);
  assertEquals(state.stores.Contrato.length,1);
});
Deno.test("handoff comercial rejeita alteração de vínculo persistido e proposta não finalizada", async () => {
  const state=setup({role:"admin"});seedCommercialProposal(state,{possui_relatorio:false});
  const pending=await result(await handleRequest(request(proposedContract()),state.deps));
  assertEquals(pending.status,409);assertEquals(pending.body.code,"PROPOSAL_NOT_READY");
  state.stores.ConversaIA.at(-1).possui_relatorio=true;
  const created=await result(await handleRequest(request(proposedContract()),state.deps));assertEquals(created.status,200);
  const patch=await result(await handleRequest(request({operation:"command",resource:"Contrato",action:"update",id:created.body.record.id,data:{proposta_conversa_id:""}}),state.deps));
  assertEquals(patch.status,409);assertEquals(patch.body.code,"PROPOSAL_CONTRACT_LINK_IMMUTABLE");
  const proposalPatch=await result(await handleRequest(request({operation:"command",resource:"ConversaIA",action:"update",id:"proposal-1",data:{cliente_id:""}}),state.deps));
  assertEquals(proposalPatch.status,409);assertEquals(proposalPatch.body.code,"PROPOSAL_IDENTITY_IMMUTABLE");
});

Deno.test("seguranca v6 rejeita resultados fora do tenant sem vazar dados", async () => {
  const state = setup({role:"admin"});
  const e = state.deps.createClient().asServiceRole.entities;
  e.Tarefa.filter = async () => [{id:"foreign",empresa_id:"empresa-b",ciclo_mensal_id:"cycle-1",titulo:"CONFIDENCIAL"}];
  const list = await result(await handleRequest(request({operation:"list_resources",resources:["Tarefa","Cliente"],allow_partial:true}),state.deps));
  assertEquals(list.status,200);assertEquals(list.body.errors.Tarefa.code,"DATA_SCOPE_MISMATCH");assert(!JSON.stringify(list.body).includes("CONFIDENCIAL"));assertEquals(list.body.resources.Cliente.length,1);
  const related = await result(await handleRequest(request({operation:"list_related_records",resource:"Tarefa",field:"ciclo_mensal_id",value:"cycle-1"}),state.deps));
  assertEquals(related.status,503);assertEquals(related.body.code,"DATA_SCOPE_MISMATCH");
  e.AppConfig.filter=async()=>[{id:"wrong",empresa_id:"empresa-b",config_key:"next_legal_contracting_party",razao_social:"CONFIDENCIAL"}];
  const branding=await result(await handleRequest(request({operation:"get_company_branding"}),state.deps));
  assertEquals(branding.status,503);assert(!JSON.stringify(branding.body).includes("CONFIDENCIAL"));
});
Deno.test("seguranca v6 limita historico financeiro antes da projecao",async()=>{
  const state=setup({role:"admin"});
  state.stores.Financeiro.push({id:"source",empresa_id:"empresa-a",natureza:"conta_receber"});
  for(let i=0;i<500;i++) state.stores.Financeiro.push({id:"mov-"+i,empresa_id:"empresa-a",financeiro_origem_id:"source",baixa_tipo:"estorno",arquivado:true});
  const reply=await result(await handleRequest(request({operation:"list_financial_settlements",id:"source"}),state.deps));
  assertEquals(reply.status,409);assertEquals(reply.body.code,"DATA_SCOPE_INCOMPLETE");
});
Deno.test("seguranca v6 bloqueia replay de outro ator",async()=>{
  const state=setup({role:"admin"});
  state.stores.EventoSistema.push({id:"event-private",empresa_id:"empresa-a",entidade:"ConversaIA",comando:"nextos_update_ConversaIA",correlation_id:"private-command-123",usuario_id:"user-2",registro_id:"other"});
  const replay=await result(await handleRequest(request({operation:"command",resource:"ConversaIA",action:"update",id:"other",commandId:"private-command-123",data:{titulo:"A"}}),state.deps));
  assertEquals(replay.status,409);assertEquals(replay.body.code,"COMMAND_REPLAY_CONFLICT");assert(!replay.body.record);
});
Deno.test("seguranca v6 falha fechada quando a consulta de replay falha",async()=>{
  const state=setup({role:"admin"});
  state.deps.createClient().asServiceRole.entities.EventoSistema.filter=async()=>{throw Error("read failed")};
  const reply=await result(await handleRequest(request({operation:"command",resource:"Cliente",action:"create",commandId:"retry-proof-123",data:{nome:"Novo"}}),state.deps));
  assert(reply.status>=400);assertEquals(state.stores.Cliente.length,1);
});

Deno.test("seguranca v6 titular explicito prevalece sobre email legado",async()=>{
  const state=setup({role:"admin"});
  state.stores.ConversaIA[1].nextos_owner_email="user@next.test";
  const list=await result(await handleRequest(request({operation:"list_resources",resources:["ConversaIA"]}),state.deps));
  assertEquals(list.status,200);assertEquals(list.body.resources.ConversaIA.map((row:any)=>row.id),["own"]);
  const direct=await result(await handleRequest(request({operation:"get_record",resource:"ConversaIA",id:"other"}),state.deps));
  assertEquals(direct.status,403);
});
Deno.test("seguranca v6 bloqueia baixas concorrentes no mesmo runtime",async()=>{
  const state=setup({role:"admin"});const e=state.deps.createClient().asServiceRole.entities;
  state.stores.Financeiro.push(storedContractInstallment({id:"source",total_previsto:1000,saldo_aberto:1000,total_baixado:0}));
  const original=e.Financeiro.create;
  let enter!:()=>void;let release!:()=>void;
  const entered=new Promise<void>(resolve=>{enter=resolve});const gate=new Promise<void>(resolve=>{release=resolve});
  e.Financeiro.create=async(data:any)=>{enter();await gate;return original(data);};
  const input={operation:"settle_financial",id:"source",commandId:"local-lock-first",data:{valor:700,data_pagamento:"2027-01-10",metodo_pagamento:"pix"}};
  const first=handleRequest(request(input),state.deps);
  await Promise.race([entered,first.then(r=>{throw Error("first completed before reaching the gate: "+r.status)})]);
  try {
    const concurrent=await result(await handleRequest(request({...input,commandId:"local-lock-second"}),state.deps));
    assertEquals(concurrent.status,409);assertEquals(concurrent.body.code,"CRITICAL_WRITE_BUSY");
  } finally {release();}
  assertEquals((await result(await first)).status,200);
  const retry=await result(await handleRequest(request({...input,commandId:"local-lock-second"}),state.deps));
  assertEquals(retry.body.code,"FINANCIAL_SETTLEMENT_EXCEEDS_BALANCE");assertEquals(state.stores.Financeiro.length,2);
});

Deno.test("status manual confirma briefing externo e registra ator, data e reabertura sem evidência falsa", async () => {
  const state = setup({role:"admin"});
  state.stores.Tarefa.push({id:"manual-task", empresa_id:"empresa-a", ciclo_mensal_id:"cycle-1", cliente_id:"client-1", titulo:"Briefing externo", tipo:"briefing", ordem:1, status:"cancelada", prioridade:"normal", prazo:"2027-01-20", responsavel_id:"access-1"});
  const invoke = async (data:any, commandId:string) => result(await handleRequest(request({operation:"command",resource:"Tarefa",action:"update",id:"manual-task",data,commandId}),state.deps));
  const blocked=await invoke({status:"concluida"},"test-guided-complete");
  assertEquals(blocked.status,409);
  const manual=await invoke({status:"concluida",status_manual_ativo:true},"test-manual-complete");
  assertEquals(manual.status,200);
  assertEquals(manual.body.record.status,"concluida");
  assertEquals(manual.body.record.status_manual_ativo,true);
  assertEquals(manual.body.record.concluida,true);
  assert(manual.body.record.status_manual_por);
  assert(manual.body.record.status_manual_em);
  assertEquals(state.stores.CicloMensal[0].briefing_mensal,undefined);
  assertEquals(state.stores.PecaConteudo.length,0);
  const replay=await invoke({status:"concluida",status_manual_ativo:true},"test-manual-complete");
  assertEquals(replay.body.idempotentReplay,true);
  const reopen=await invoke({status:"pendente",status_manual_ativo:true},"test-manual-reopen");
  assertEquals(reopen.status,200);
  assertEquals(reopen.body.record.concluida,false);
  assertEquals(reopen.body.record.data_conclusao,"");
  assertEquals(reopen.body.record.status_manual_ativo,true);
  const invalid=await invoke({status:"concluida",status_manual_ativo:true,titulo:"outro"},"test-invalid-manual");
  assertEquals(invalid.status,400);
  const forged=await invoke({status:"concluida",status_manual_ativo:true,status_manual_por:"outro"},"test-forged-manual");
  assertEquals(forged.status,400);
  state.stores.Tarefa[0].arquivado=true;
  assertEquals((await invoke({status:"concluida",status_manual_ativo:true},"test-archived-manual")).status,409);
});
Deno.test("alteração manual não amplia acesso entre tenants ou perfis", async () => {
  const state=setup({role:"financeiro"});
  state.stores.Tarefa.push({id:"denied",empresa_id:"empresa-a",status:"pendente"});
  const denied=await result(await handleRequest(request({operation:"command",resource:"Tarefa",action:"update",id:"denied",data:{status:"concluida",status_manual_ativo:true}}),state.deps));
  assertEquals(denied.status,403);
  const admin=setup({role:"admin"});
  admin.stores.Tarefa.push({id:"foreign",empresa_id:"empresa-b",status:"pendente"});
  const foreign=await result(await handleRequest(request({operation:"command",resource:"Tarefa",action:"update",id:"foreign",data:{status:"concluida",status_manual_ativo:true}}),admin.deps));
  assert([403,404].includes(foreign.status));
  assertEquals(admin.stores.Tarefa[0].status,"pendente");
});

Deno.test("lote dinheiro e Pix retoma baixa persistida após falha do saldo, sem duplicar caixa ou o Pix anterior", async () => {
  const state = setup({ role: "financeiro" });
  state.stores.Financeiro.push(
    storedContractInstallment({ id: "parcela-a", total_previsto: 645, saldo_aberto: 645, data_vencimento: "2027-01-10" }),
    storedContractInstallment({ id: "parcela-b", total_previsto: 645, saldo_aberto: 645, data_vencimento: "2027-02-10" }),
  );
  const doSettle = async (id: string, commandId: string, data: Record<string, unknown>) =>
    result(await handleRequest(request({ operation: "settle_financial", id, commandId, data }), state.deps));

  const prior = await doSettle("parcela-a", "pix-anterior-490", { valor: 490, metodo_pagamento: "pix", data_pagamento: "2027-01-08" });
  assertEquals(prior.status, 200);
  assertEquals(prior.body.record.saldo_aberto, 155);
  const selected = state.stores.Financeiro.filter(row => ["parcela-a", "parcela-b"].includes(row.id)).map(row => ({ ...row }));
  const plan = makeBatchPlan(selected, [{ method: "dinheiro", amount: 300 }, { method: "pix", amount: 500 }], "2027-01-10", "lote-sintetico-300-500");
  assertEquals(plan.lines.map(line => [line.account.id, line.method, line.cents]), [
    ["parcela-a", "dinheiro", 15500],
    ["parcela-b", "dinheiro", 14500],
    ["parcela-b", "pix", 50000],
  ]);

  const entities = state.deps.createClient().asServiceRole.entities;
  const originalUpdate = entities.Financeiro.update;
  let interrupted = false;
  entities.Financeiro.update = async (id: string, patch: Record<string, unknown>) => {
    if (id === "parcela-b" && patch.total_baixado === 145 && !interrupted) {
      interrupted = true;
      throw Error("falha sintética antes de atualizar o saldo");
    }
    return originalUpdate(id, patch);
  };
  const responses: any[] = [];
  const settle = async (line: (typeof plan.lines)[number]) => {
    const response = await doSettle(line.account.id, line.commandId, { valor: line.cents / 100, metodo_pagamento: line.method, data_pagamento: line.date });
    responses.push(response);
    if (response.status !== 200) throw Error("baixa não confirmada");
    return response.body;
  };
  const first = await runBatchPlan(plan, [], settle);
  assert(interrupted);
  assertEquals(first.done.length, 1);
  assert(first.error);
  assertEquals(receiptGroups(plan, first.done), []);
  assertEquals(responses.length, 2);
  assertEquals(responses[1].status, 500);
  assertEquals(state.stores.Financeiro.filter(row => row.baixa_id === plan.lines[1].commandId).length, 1);
  assertEquals(state.stores.Financeiro.filter(row => row.baixa_id === plan.lines[2].commandId).length, 0);

  const resumed = await runBatchPlan(plan, first.done, settle);
  assertEquals(resumed.error, "");
  assertEquals(responses[2].body.idempotentReplay, true);
  assertEquals(receiptGroups(plan, resumed.done).map(g => [g.method, g.cents, g.items.length]), [
    ["dinheiro", 30000, 2], ["pix", 50000, 1],
  ]);
  assertEquals(state.stores.Financeiro.filter(row => row.financeiro_origem_id).map(row => [row.total_previsto, row.metodo_pagamento]), [
    [490, "pix"], [155, "dinheiro"], [145, "dinheiro"], [500, "pix"],
  ]);
  for (const id of ["parcela-a", "parcela-b"]) {
    const persisted = await result(await handleRequest(request({ operation: "get_record", resource: "Financeiro", id }), state.deps));
    assertEquals(persisted.status, 200);
    assertEquals([persisted.body.record.status_pagamento, persisted.body.record.total_baixado, persisted.body.record.saldo_aberto], ["pago", 645, 0]);
  }
});

Deno.test("histórico expõe arquivamento de movimentos e estornos ao verificador de recibos", async () => {
  const state = setup({ role: "financeiro" });
  state.stores.Financeiro.push(
    storedContractInstallment({ id: "conta-recibo" }),
    { id: "baixa-arquivada", empresa_id: "empresa-a", financeiro_origem_id: "conta-recibo", baixa_tipo: "parcial", arquivado: true },
    { id: "estorno-arquivado", empresa_id: "empresa-a", financeiro_origem_id: "conta-recibo", baixa_tipo: "estorno", baixa_estorno_de_id: "baixa-ativa", arquivado: true },
    { id: "baixa-ativa", empresa_id: "empresa-a", financeiro_origem_id: "conta-recibo", baixa_tipo: "parcial", arquivado: false },
  );
  const response = await result(await handleRequest(request({ operation: "list_financial_settlements", id: "conta-recibo" }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.settlements.map((row: any) => [row.id, row.arquivado]), [
    ["baixa-arquivada", true], ["estorno-arquivado", true], ["baixa-ativa", false],
  ]);
});
