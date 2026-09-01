import { handleRequest as handleAuthorizedData } from "./nextosAuthorizedData.ts";

const MCP_OPERATIONS = new Set([
  "health",
  "company_summary",
  "list_clients",
  "get_client",
  "list_contracts",
  "get_contract",
  "list_cycles",
  "list_overdue_tasks",
  "list_pending_deliverables",
  "financial_summary",
]);

type MCPReadDependencies = {
  delegate?: (request: Request) => Promise<Response>;
  now?: () => Date;
};

function responseError(status: number, message: string, code: string) {
  return Response.json({ error: message, code }, { status });
}

function delegatedRequest(request: Request, payload: Record<string, unknown>) {
  return new Request(request.url, {
    method: "POST",
    headers: request.headers,
    body: JSON.stringify(payload),
  });
}

async function callAuthorized(
  request: Request,
  payload: Record<string, unknown>,
  delegate: (request: Request) => Promise<Response>,
) {
  const response = await delegate(delegatedRequest(request, payload));
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    return { ok: false as const, response: Response.json(data || { error: "Acesso negado." }, { status: response.status }) };
  }
  return { ok: true as const, data: data || {} };
}

function listOf(data: any, resource: string) {
  const rows = data?.resources?.[resource];
  return Array.isArray(rows) ? rows.filter((item) => item?.arquivado !== true) : [];
}

function limited(rows: any[], limit: unknown) {
  const value = Math.max(1, Math.min(100, Number(limit) || 50));
  return rows.slice(0, value);
}

function contains(value: unknown, query: string) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes(query);
}

function queryText(value: unknown) {
  return String(value || "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function amount(record: any) {
  const value = Number(record?.total_previsto ?? record?.valor_mensal ?? 0);
  return Number.isFinite(value) ? value : 0;
}

function isIncompleteTask(record: any) {
  return record?.concluida !== true && !["concluida", "concluido", "cancelada", "cancelado"].includes(String(record?.status || "").toLowerCase());
}

function isPendingDeliverable(record: any) {
  return record?.publicado !== true && !["publicado", "concluido", "cancelado"].includes(String(record?.status_da_peca || "").toLowerCase());
}

function isPastDue(value: unknown, today: string) {
  const due = String(value || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(due) && due < today;
}

export async function handleRequest(request: Request, dependencies: MCPReadDependencies = {}) {
  const delegate = dependencies.delegate || handleAuthorizedData;
  const now = dependencies.now || (() => new Date());
  const body = await request.json().catch(() => null);
  const operation = String(body?.operation || "");

  if (!MCP_OPERATIONS.has(operation)) {
    return responseError(400, "Operação MCP não permitida.", "MCP_OPERATION_NOT_ALLOWED");
  }
  if (operation === "health") {
    return Response.json({
      name: "Next OS MCP",
      transport: "remote",
      access: "oauth_user",
      mode: "read_only",
      status: "ready",
    });
  }

  if (operation === "get_client" || operation === "get_contract") {
    const id = String(body?.id || "").trim();
    if (!id) return responseError(400, "ID obrigatório.", "MCP_RECORD_ID_REQUIRED");
    const resource = operation === "get_client" ? "Cliente" : "Contrato";
    const result = await callAuthorized(request, { operation: "get_record", resource, id }, delegate);
    return result.ok ? Response.json({ record: result.data.record }) : result.response;
  }

  const resourceMap: Record<string, string> = {
    list_clients: "Cliente",
    list_contracts: "Contrato",
    list_cycles: "CicloMensal",
    list_overdue_tasks: "Tarefa",
    list_pending_deliverables: "PecaConteudo",
    financial_summary: "Financeiro",
  };

  if (operation === "company_summary") {
    const result = await callAuthorized(request, {
      operation: "list_resources",
      resources: ["Cliente", "CicloMensal", "Tarefa", "PecaConteudo"],
      sort: {
        Cliente: "-created_date",
        CicloMensal: "-created_date",
        Tarefa: "prazo",
        PecaConteudo: "prazo",
      },
    }, delegate);
    if (!result.ok) return result.response;
    const today = now().toISOString().slice(0, 10);
    const clientes = listOf(result.data, "Cliente");
    const ciclos = listOf(result.data, "CicloMensal");
    const tarefas = listOf(result.data, "Tarefa");
    const entregaveis = listOf(result.data, "PecaConteudo");
    return Response.json({
      generated_at: now().toISOString(),
      clients: {
        total: clientes.length,
        active: clientes.filter((item) => String(item?.status || "").toLowerCase() === "ativo").length,
      },
      cycles: {
        active: ciclos.filter((item) => !["concluido", "arquivado", "cancelado"].includes(String(item?.status_do_ciclo || "").toLowerCase())).length,
        critical: ciclos.filter((item) => String(item?.saude_do_ciclo || "").toLowerCase() === "critico").length,
      },
      tasks: {
        open: tarefas.filter(isIncompleteTask).length,
        overdue: tarefas.filter((item) => isIncompleteTask(item) && isPastDue(item?.prazo, today)).length,
      },
      deliverables: {
        pending: entregaveis.filter(isPendingDeliverable).length,
        overdue: entregaveis.filter((item) => isPendingDeliverable(item) && isPastDue(item?.prazo || item?.data_publicacao_prevista, today)).length,
      },
    });
  }

  const resource = resourceMap[operation];
  const result = await callAuthorized(request, {
    operation: "list_resources",
    resources: [resource],
    sort: { [resource]: operation === "financial_summary" ? "data_vencimento" :
      ["list_overdue_tasks", "list_pending_deliverables"].includes(operation) ? "prazo" : "-created_date" },
  }, delegate);
  if (!result.ok) return result.response;
  let rows = listOf(result.data, resource);

  if (operation === "list_clients") {
    const query = queryText(body?.query);
    if (query) rows = rows.filter((item) => contains(item?.nome, query) || contains(item?.email, query));
    if (body?.status) rows = rows.filter((item) => String(item?.status || "") === String(body.status));
    return Response.json({ clients: limited(rows, body?.limit), total: rows.length });
  }
  if (operation === "list_contracts") {
    if (body?.status) rows = rows.filter((item) => String(item?.status_contrato || "") === String(body.status));
    return Response.json({ contracts: limited(rows, body?.limit), total: rows.length });
  }
  if (operation === "list_cycles") {
    if (body?.status) rows = rows.filter((item) => String(item?.status_do_ciclo || "") === String(body.status));
    return Response.json({ cycles: limited(rows, body?.limit), total: rows.length });
  }
  if (operation === "list_overdue_tasks") {
    const today = now().toISOString().slice(0, 10);
    rows = rows.filter((item) => isIncompleteTask(item) && isPastDue(item?.prazo, today));
    return Response.json({ overdue_tasks: limited(rows, body?.limit), total: rows.length, reference_date: today });
  }
  if (operation === "list_pending_deliverables") {
    const today = now().toISOString().slice(0, 10);
    rows = rows.filter(isPendingDeliverable);
    if (body?.overdue_only === true) {
      rows = rows.filter((item) => {
        return isPastDue(item?.prazo || item?.data_publicacao_prevista, today);
      });
    }
    return Response.json({ pending_deliverables: limited(rows, body?.limit), total: rows.length, reference_date: today });
  }

  const open = rows.filter((item) => !["pago", "cancelado"].includes(String(item?.status_pagamento || "").toLowerCase()));
  const overdue = open.filter((item) => ["atrasado", "inadimplente"].includes(String(item?.status_pagamento || item?.saude_financeira || "").toLowerCase()));
  return Response.json({
    currency: "BRL",
    open_count: open.length,
    open_total: open.reduce((sum, item) => sum + amount(item), 0),
    overdue_count: overdue.length,
    overdue_total: overdue.reduce((sum, item) => sum + amount(item), 0),
  });
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
