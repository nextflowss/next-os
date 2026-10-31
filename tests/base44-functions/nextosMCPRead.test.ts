import { assertEquals } from "jsr:@std/assert@1";
import { handleRequest } from "../../base44/shared/function-handlers/nextosMCPRead.ts";

function request(body: Record<string, unknown>) {
  return new Request("https://nextos.test/functions/nextosMCPRead", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer test" },
    body: JSON.stringify(body),
  });
}

async function result(response: Response) {
  return { status: response.status, body: await response.json() };
}

async function authorizedAccessDelegate(req: Request) {
  const body = await req.json();
  if (body.operation === "get_mcp_access_context") {
    return Response.json({ access: { allowed: true, role: "admin" } });
  }
  return Response.json({ resources: {} });
}

function delegate(resources: Record<string, unknown[]>) {
  return async (req: Request) => {
    const body = await req.json();
    if (body.operation === "get_record") {
      const rows = resources[String(body.resource)] || [];
      const record = rows.find((item: any) => item.id === body.id);
      return record ? Response.json({ record }) : Response.json({ error: "Não encontrado." }, { status: 404 });
    }
    return Response.json({
      resources: Object.fromEntries((body.resources || []).map((name: string) => [name, resources[name] || []])),
    });
  };
}

Deno.test("MCP remoto anuncia OAuth e escrita controlada", async () => {
  const response = await result(await handleRequest(request({ operation: "health" }), { delegate: authorizedAccessDelegate }));
  assertEquals(response.status, 200);
  assertEquals(response.body.mode, "controlled_read_write");
  assertEquals(response.body.access, "oauth_user");
  assertEquals(response.body.permanent_delete, false);
});

Deno.test("resumo MCP distingue tarefa e entregável vencidos e ignora prazo vazio", async () => {
  const response = await result(await handleRequest(
    request({ operation: "company_summary" }),
    {
      now: () => new Date("2026-09-01T12:00:00Z"),
      delegate: delegate({
        Cliente: [{ id: "c1", status: "ativo" }],
        CicloMensal: [{ id: "cy1", status_do_ciclo: "em_andamento", saude_do_ciclo: "critico" }],
        Tarefa: [
          { id: "t1", prazo: "2026-08-30", concluida: false },
          { id: "t2", prazo: "", concluida: false },
          { id: "t3", prazo: "2026-08-20", concluida: true },
        ],
        PecaConteudo: [
          { id: "p1", prazo: "2026-08-31", publicado: false, status_da_peca: "em_producao" },
          { id: "p2", prazo: "", publicado: false, status_da_peca: "em_producao" },
          { id: "p3", prazo: "2026-08-20", publicado: true, status_da_peca: "publicado" },
        ],
      }),
    },
  ));

  assertEquals(response.status, 200);
  assertEquals(response.body.tasks, { open: 2, overdue: 1 });
  assertEquals(response.body.deliverables, { pending: 2, overdue: 1 });
});

Deno.test("MCP encaminha erros de permissão do Tool Gateway", async () => {
  const response = await result(await handleRequest(
    request({ operation: "financial_summary" }),
    { delegate: async () => Response.json({ error: "Acesso negado.", code: "FORBIDDEN" }, { status: 403 }) },
  ));
  assertEquals(response.status, 403);
  assertEquals(response.body.code, "FORBIDDEN");
});

Deno.test("MCP mantém compatibilidade com as views publicadas anteriormente", async () => {
  const response = await result(await handleRequest(
    request({ view: "clients" }),
    { delegate: delegate({ Cliente: [{ id: "c1", nome: "Cliente 1" }] }) },
  ));
  assertEquals(response.status, 200);
  assertEquals(response.body.total, 1);
});

Deno.test("MCP operacional encaminha escrita segura com origem e idempotência", async () => {
  let delegatedBody: any = null;
  const response = await result(await handleRequest(
    request({
      mode: "operational",
      resource: "Tarefa",
      action: "create",
      data: { titulo: "Revisar briefing" },
      command_id: "mcp-task-001",
    }),
    {
      delegate: async (req) => {
        delegatedBody = await req.json();
        return Response.json({ record: { id: "t1", titulo: "Revisar briefing" }, auditRecorded: true });
      },
    },
  ));

  assertEquals(response.status, 200);
  assertEquals(delegatedBody.operation, "command");
  assertEquals(delegatedBody.origin, "mcp");
  assertEquals(delegatedBody.commandId, "mcp-task-001");
  assertEquals(response.body.mcp.mode, "operational");
});

Deno.test("MCP operacional exige confirmação para finanças e publicação", async () => {
  const finance = await result(await handleRequest(request({
    mode: "operational",
    resource: "Financeiro",
    action: "create",
    data: { descricao: "Receita" },
    command_id: "mcp-finance-001",
  }), { delegate: authorizedAccessDelegate }));
  assertEquals(finance.status, 400);
  assertEquals(finance.body.code, "MCP_RESOURCE_NOT_ALLOWED");

  const publication = await result(await handleRequest(request({
    mode: "operational",
    resource: "PecaConteudo",
    action: "update",
    id: "p1",
    data: { status_da_peca: "publicado" },
    command_id: "mcp-publish-001",
  }), { delegate: authorizedAccessDelegate }));
  assertEquals(publication.status, 409);
  assertEquals(publication.body.code, "MCP_CONFIRMATION_REQUIRED");
});

Deno.test("MCP sensível só encaminha ação confirmada", async () => {
  const unconfirmed = await result(await handleRequest(request({
    mode: "sensitive",
    resource: "Financeiro",
    action: "create",
    data: { descricao: "Receita" },
    command_id: "mcp-finance-002",
    confirmed: false,
  }), { delegate: authorizedAccessDelegate }));
  assertEquals(unconfirmed.status, 409);
  assertEquals(unconfirmed.body.code, "MCP_CONFIRMATION_REQUIRED");

  let delegatedBody: any = null;
  const confirmed = await result(await handleRequest(
    request({
      mode: "sensitive",
      resource: "Financeiro",
      action: "create",
      data: { descricao: "Receita" },
      command_id: "mcp-finance-003",
      confirmed: true,
    }),
    {
      delegate: async (req) => {
        delegatedBody = await req.json();
        return Response.json({ record: { id: "f1" }, auditRecorded: true });
      },
    },
  ));
  assertEquals(confirmed.status, 200);
  assertEquals(delegatedBody.resource, "Financeiro");
  assertEquals(confirmed.body.mcp.confirmed, true);
});

Deno.test("MCP recorrência exige confirmação e usa o mesmo backend da Central IA", async () => {
  const unconfirmed = await result(await handleRequest(request({
    mode: "sensitive",
    resource: "Tarefa",
    action: "repeat",
    id: "task-source-1",
    data: { frequency: "weekly", interval: 1, weekdays: [1], start_date: "2026-11-02", end_date: "2026-12-28" },
    command_id: "mcp-repeat-001",
    confirmed: false,
  }), { delegate: authorizedAccessDelegate }));
  assertEquals(unconfirmed.status, 409);
  assertEquals(unconfirmed.body.code, "MCP_CONFIRMATION_REQUIRED");

  let delegatedBody: any = null;
  const confirmed = await result(await handleRequest(request({
    mode: "sensitive",
    resource: "Tarefa",
    action: "repeat",
    id: "task-source-1",
    data: { frequency: "weekly", interval: 1, weekdays: [1], start_date: "2026-11-02", end_date: "2026-12-28" },
    command_id: "mcp-repeat-002",
    confirmed: true,
  }), {
    delegate: async (req) => {
      const body = await req.json();
      if (body.operation === "get_mcp_access_context") return Response.json({ access: { allowed: true, role: "admin" } });
      delegatedBody = body;
      return Response.json({ records: [{ id: "task-2" }], summary: { created: 1 }, auditRecorded: true });
    },
  }));
  assertEquals(confirmed.status, 200);
  assertEquals(delegatedBody.operation, "create_recurring_tasks");
  assertEquals(delegatedBody.sourceTaskId, "task-source-1");
  assertEquals(delegatedBody.origin, "mcp");
  assertEquals(delegatedBody.commandId, "mcp-repeat-002");
  assertEquals(confirmed.body.mcp.confirmed, true);
});

Deno.test("MCP não aceita repeat fora de Tarefa", async () => {
  const response = await result(await handleRequest(request({
    mode: "sensitive",
    resource: "Cliente",
    action: "repeat",
    id: "client-1",
    data: { frequency: "weekly" },
    command_id: "mcp-repeat-invalid-001",
    confirmed: true,
  }), { delegate: authorizedAccessDelegate }));
  assertEquals(response.status, 400);
  assertEquals(response.body.code, "MCP_ACTION_NOT_ALLOWED");
});

Deno.test("MCP bloqueia exclusão permanente inclusive no modo sensível", async () => {
  const response = await result(await handleRequest(request({
    mode: "sensitive",
    resource: "Contrato",
    action: "delete",
    id: "ct1",
    data: {},
    command_id: "mcp-delete-001",
    confirmed: true,
  }), { delegate: authorizedAccessDelegate }));
  assertEquals(response.status, 403);
  assertEquals(response.body.code, "MCP_PERMANENT_DELETE_FORBIDDEN");
});

Deno.test("MCP bloqueia operações desconhecidas", async () => {
  const response = await result(await handleRequest(request({ operation: "create_task" }), { delegate: authorizedAccessDelegate }));
  assertEquals(response.status, 400);
  assertEquals(response.body.code, "MCP_OPERATION_NOT_ALLOWED");
});

Deno.test("MCP lista tarefas normais por busca sem depender de atraso", async () => {
  const response = await result(await handleRequest(
    request({ operation: "list_tasks", query: "roteiro", limit: 20 }),
    {
      delegate: delegate({
        Tarefa: [
          { id: "t1", titulo: "Revisar roteiro", descricao: "Cliente A", status: "pendente", prazo: "2026-11-10" },
          { id: "t2", titulo: "Editar vídeo", descricao: "Roteiro aprovado", status: "em_andamento", prazo: "2026-11-11" },
          { id: "t3", titulo: "Gravar stories", descricao: "Cliente B", status: "pendente", prazo: "2026-11-12" },
        ],
      }),
    },
  ));
  assertEquals(response.status, 200);
  assertEquals(response.body.total, 2);
  assertEquals(response.body.tasks.map((item: any) => item.id), ["t1", "t2"]);
});

Deno.test("MCP consulta agenda por data e ignora cancelados", async () => {
  const response = await result(await handleRequest(
    request({ operation: "list_agenda", date: "2026-10-29" }),
    {
      delegate: delegate({
        Agenda: [
          { id: "a1", titulo: "Gravação", data: "2026-10-29", hora_inicio: "14:00", status: "agendado" },
          { id: "a2", titulo: "Cancelada", data: "2026-10-29", hora_inicio: "15:00", status: "cancelado" },
          { id: "a3", titulo: "Outro dia", data: "2026-10-30", hora_inicio: "10:00", status: "agendado" },
        ],
      }),
    },
  ));
  assertEquals(response.status, 200);
  assertEquals(response.body.total, 1);
  assertEquals(response.body.agenda[0].id, "a1");
  assertEquals(response.body.date, "2026-10-29");
});

Deno.test("MCP localiza conta a receber aberta por cliente e preserva saldo calculado", async () => {
  const response = await result(await handleRequest(
    request({
      operation: "find_open_financial",
      direction: "receber",
      client_query: "Top Fit Academia",
      amount: 195,
    }),
    {
      delegate: delegate({
        Cliente: [
          { id: "c-topfit", nome: "Top Fit Academia" },
          { id: "c-outro", nome: "Outro Cliente" },
        ],
        Financeiro: [
          {
            id: "f-topfit",
            cliente_id: "c-topfit",
            registro_financeiro: "Mensalidade Top Fit",
            natureza: "conta_receber",
            status_pagamento: "pendente",
            total_previsto: 390,
            total_baixado: 0,
            saldo_aberto: "",
            data_vencimento: "2026-10-30",
          },
          {
            id: "f-pagar",
            cliente_id: "c-topfit",
            registro_financeiro: "Fornecedor Top Fit",
            natureza: "conta_pagar",
            status_pagamento: "pendente",
            total_previsto: 195,
            saldo_aberto: 195,
          },
          {
            id: "f-outro",
            cliente_id: "c-outro",
            registro_financeiro: "Mensalidade",
            natureza: "conta_receber",
            status_pagamento: "pendente",
            total_previsto: 195,
            saldo_aberto: 195,
          },
        ],
      }),
    },
  ));

  assertEquals(response.status, 200);
  assertEquals(response.body.total, 1);
  assertEquals(response.body.candidates[0].id, "f-topfit");
  assertEquals(response.body.candidates[0].cliente_nome, "Top Fit Academia");
  assertEquals(response.body.candidates[0].saldo_aberto, 390);
  assertEquals(response.body.candidates[0].amount_match, false);
});

Deno.test("MCP settle financeiro exige confirmação e delega baixa oficial", async () => {
  const unconfirmed = await result(await handleRequest(
    request({
      mode: "sensitive",
      resource: "Financeiro",
      action: "settle",
      id: "f-topfit",
      data: { valor: 195, data_pagamento: "2026-10-28", metodo_pagamento: "pix" },
      command_id: "mcp-settle-001",
      confirmed: false,
    }),
    { delegate: async () => Response.json({ allowed: true }) },
  ));
  assertEquals(unconfirmed.status, 409);
  assertEquals(unconfirmed.body.code, "MCP_CONFIRMATION_REQUIRED");

  let delegatedBody: any = null;
  const confirmed = await result(await handleRequest(
    request({
      mode: "sensitive",
      resource: "Financeiro",
      action: "settle",
      id: "f-topfit",
      data: { valor: 195, data_pagamento: "2026-10-28", metodo_pagamento: "pix" },
      command_id: "mcp-settle-002",
      confirmed: true,
    }),
    {
      delegate: async (req) => {
        delegatedBody = await req.json();
        return Response.json({
          record: { id: "f-topfit", status_pagamento: "parcial", saldo_aberto: 195 },
          settlement: { id: "cash-1", total_previsto: 195 },
          auditRecorded: true,
        });
      },
    },
  ));

  assertEquals(confirmed.status, 200);
  assertEquals(delegatedBody.operation, "settle_financial");
  assertEquals(delegatedBody.resource, "Financeiro");
  assertEquals(delegatedBody.id, "f-topfit");
  assertEquals(delegatedBody.data.valor, 195);
  assertEquals(delegatedBody.commandId, "mcp-settle-002");
  assertEquals(confirmed.body.mcp.confirmed, true);
});
