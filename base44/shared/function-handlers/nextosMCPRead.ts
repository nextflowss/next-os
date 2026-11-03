import { handleRequest as handleAuthorizedData } from "./nextosAuthorizedData.ts";
import { contractPeriodForCycle, formatPeriodRangeCompact } from "../contract-period.ts";

const READ_OPERATIONS = new Set([
  "health",
  "company_summary",
  "list_clients",
  "get_client",
  "list_contracts",
  "get_contract",
  "list_cycles",
  "list_agenda",
  "list_tasks",
  "list_overdue_tasks",
  "list_pending_deliverables",
  "financial_summary",
  "find_open_financial",
]);

const VIEW_OPERATIONS: Record<string, string> = {
  dashboard: "company_summary",
  clients: "list_clients",
  cycles: "list_cycles",
  tasks: "list_overdue_tasks",
  deliverables: "list_pending_deliverables",
  finance: "financial_summary",
};

const OPERATIONAL_RESOURCES = new Set([
  "Cliente",
  "Projeto",
  "CicloMensal",
  "Tarefa",
  "Agenda",
  "PecaConteudo",
  "ConversaIA",
  "MensagemIA",
]);

const SENSITIVE_RESOURCES = new Set([
  ...OPERATIONAL_RESOURCES,
  "Contrato",
  "Financeiro",
]);

const OPERATIONAL_ACTIONS = new Set(["create", "update"]);
const SENSITIVE_ACTIONS = new Set(["create", "update", "archive", "restore", "approve", "publish", "settle", "repeat"]);
const ARCHIVE_FIELDS = new Set(["arquivado", "arquivado_em", "arquivado_por", "motivo_arquivamento"]);
const FINANCIAL_FIELDS = new Set([
  "faturamento_mensal",
  "valor_venda",
  "custo_interno",
  "orcamento",
  "preco",
  "total_previsto",
  "valor_mensal",
  "verba_anuncio",
  "forma_pagamento",
  "condicoes_pagamento",
  "dia_vencimento",
  "numero_parcelas",
]);
const PUBLICATION_FIELDS = new Set([
  "publicado",
  "data_publicacao_real",
  "drive_pdf_file_id",
  "drive_pdf_url",
  "drive_pdf_saved_at",
]);
const TERMINAL_PROJECT_STATUSES = new Set(["concluido", "concluída", "concluida", "cancelado", "cancelada", "arquivado", "arquivada"]);
const TERMINAL_CYCLE_STATUSES = new Set(["concluido", "concluído", "cancelado", "cancelada", "arquivado", "arquivada"]);
const PUBLISHED_STATUSES = new Set(["aprovado", "aprovada", "publicado", "publicada", "enviado", "enviada", "aceito", "aceita", "finalizado", "finalizada"]);

type MCPGatewayDependencies = {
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

const FINANCIAL_QUERY_STOPWORDS = new Set([
  "recebimento", "recebi", "recebido", "pagamento", "paguei", "pago", "cliente", "fornecedor",
  "conta", "receber", "pagar", "pix", "deposito", "dinheiro", "baixa", "dar", "esse", "essa",
  "este", "esta", "uma", "um", "do", "da", "de", "para", "via", "foi", "e", "eh",
]);

function financialQueryMatches(value: unknown, query: string) {
  if (!query) return true;
  if (contains(value, query)) return true;
  const haystack = queryText(value);
  const tokens = query
    .split(/[^a-z0-9]+/i)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2 && !FINANCIAL_QUERY_STOPWORDS.has(token));
  return tokens.length > 0 && tokens.every((token) => haystack.includes(token));
}

function normalized(value: unknown) {
  return queryText(value).replace(/\s+/g, "_");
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

function commandIdFrom(body: any) {
  return String(body?.command_id || body?.commandId || "").trim();
}

function safeData(body: any) {
  if (body?.data === undefined) return {};
  if (!body.data || typeof body.data !== "object" || Array.isArray(body.data)) return null;
  const data = { ...body.data };
  return Object.keys(data).length <= 80 ? data : null;
}

function operationalPolicyError(resource: string, data: Record<string, unknown>) {
  const fields = Object.keys(data);
  if (fields.some((field) => ARCHIVE_FIELDS.has(field))) {
    return responseError(409, "Arquivamento exige a ferramenta sensível e confirmação explícita.", "MCP_CONFIRMATION_REQUIRED");
  }
  if (fields.some((field) => FINANCIAL_FIELDS.has(field))) {
    return responseError(409, "Campos financeiros exigem a ferramenta sensível e confirmação explícita.", "MCP_CONFIRMATION_REQUIRED");
  }
  if (fields.some((field) => PUBLICATION_FIELDS.has(field))) {
    return responseError(409, "Publicação exige a ferramenta sensível e confirmação explícita.", "MCP_CONFIRMATION_REQUIRED");
  }
  if (resource === "PecaConteudo" && PUBLISHED_STATUSES.has(normalized(data.status_da_peca))) {
    return responseError(409, "Aprovação ou publicação exige a ferramenta sensível e confirmação explícita.", "MCP_CONFIRMATION_REQUIRED");
  }
  if (resource === "ConversaIA" && PUBLISHED_STATUSES.has(normalized(data.status))) {
    return responseError(409, "Envio ou aprovação de proposta exige a ferramenta sensível e confirmação explícita.", "MCP_CONFIRMATION_REQUIRED");
  }
  if (resource === "Projeto" && TERMINAL_PROJECT_STATUSES.has(normalized(data.status))) {
    return responseError(409, "Concluir, cancelar ou arquivar projeto exige confirmação explícita.", "MCP_CONFIRMATION_REQUIRED");
  }
  if (resource === "CicloMensal" && TERMINAL_CYCLE_STATUSES.has(normalized(data.status_do_ciclo))) {
    return responseError(409, "Concluir, cancelar ou arquivar ciclo exige confirmação explícita.", "MCP_CONFIRMATION_REQUIRED");
  }
  return null;
}

async function handleCommand(
  request: Request,
  body: any,
  delegate: (request: Request) => Promise<Response>,
) {
  const mode = String(body?.mode || "");
  if (!["operational", "sensitive"].includes(mode)) {
    return responseError(400, "Modo de escrita MCP inválido.", "MCP_WRITE_MODE_REQUIRED");
  }

  const resource = String(body?.resource || "");
  const action = String(body?.action || "");
  const allowedResources = mode === "operational" ? OPERATIONAL_RESOURCES : SENSITIVE_RESOURCES;
  const allowedActions = mode === "operational" ? OPERATIONAL_ACTIONS : SENSITIVE_ACTIONS;

  if (!allowedResources.has(resource)) {
    return responseError(400, "Recurso não permitido neste modo MCP.", "MCP_RESOURCE_NOT_ALLOWED");
  }
  if (action === "delete" || action === "purge") {
    return responseError(403, "Exclusão permanente não é permitida pelo MCP.", "MCP_PERMANENT_DELETE_FORBIDDEN");
  }
  if (!allowedActions.has(action)) {
    return responseError(400, "Ação não permitida neste modo MCP.", "MCP_ACTION_NOT_ALLOWED");
  }
  if (mode === "sensitive" && body?.confirmed !== true) {
    return responseError(409, "Confirmação explícita é obrigatória para esta ação sensível.", "MCP_CONFIRMATION_REQUIRED");
  }
  if (["approve", "publish"].includes(action) && resource !== "PecaConteudo") {
    return responseError(400, "Aprovação e publicação MCP são exclusivas de entregáveis.", "MCP_ACTION_NOT_ALLOWED");
  }
  if (action === "settle" && resource !== "Financeiro") {
    return responseError(400, "Baixa financeira é exclusiva do recurso Financeiro.", "MCP_ACTION_NOT_ALLOWED");
  }
  if (action === "repeat" && resource !== "Tarefa") {
    return responseError(400, "Recorrência é exclusiva do recurso Tarefa.", "MCP_ACTION_NOT_ALLOWED");
  }

  const commandId = commandIdFrom(body);
  if (commandId.length < 8 || commandId.length > 120) {
    return responseError(400, "command_id deve ter entre 8 e 120 caracteres.", "MCP_COMMAND_ID_INVALID");
  }

  const data = safeData(body);
  if (data === null) {
    return responseError(400, "Payload de dados inválido ou grande demais.", "MCP_DATA_INVALID");
  }
  if (mode === "operational") {
    const policyError = operationalPolicyError(resource, data);
    if (policyError) return policyError;
  }

  const result = await callAuthorized(request, action === "repeat" && resource === "Tarefa"
    ? {
        operation: "create_recurring_tasks",
        origin: "mcp",
        sourceTaskId: String(body?.id || "").trim(),
        data,
        reason: String(body?.reason || "").trim().slice(0, 500),
        commandId,
      }
    : action === "settle" && resource === "Financeiro"
      ? {
          operation: "settle_financial",
          origin: "mcp",
          resource,
          id: String(body?.id || "").trim(),
          data,
          reason: String(body?.reason || "").trim().slice(0, 500),
          commandId,
        }
      : {
          operation: "command",
          origin: "mcp",
          resource,
          action,
          id: String(body?.id || "").trim(),
          data,
          reason: String(body?.reason || "").trim().slice(0, 500),
          commandId,
        }, delegate);
  if (!result.ok) return result.response;

  return Response.json({
    ...result.data,
    mcp: {
      mode,
      sensitive: mode === "sensitive",
      confirmed: mode === "sensitive",
      permanent_delete: false,
    },
  });
}

export async function handleRequest(request: Request, dependencies: MCPGatewayDependencies = {}) {
  const delegate = dependencies.delegate || handleAuthorizedData;
  const now = dependencies.now || (() => new Date());
  const body = await request.json().catch(() => null);

  const access = await callAuthorized(request, { operation: "get_mcp_access_context" }, delegate);
  if (!access.ok) return access.response;

  if (body?.mode === "operational" || body?.mode === "sensitive") {
    return handleCommand(request, body, delegate);
  }

  const operation = String(body?.operation || VIEW_OPERATIONS[String(body?.view || "")] || "");
  if (!READ_OPERATIONS.has(operation)) {
    return responseError(400, "Operação MCP não permitida.", "MCP_OPERATION_NOT_ALLOWED");
  }
  if (operation === "health") {
    return Response.json({
      name: "Next OS MCP",
      transport: "remote",
      access: "oauth_user",
      mode: "controlled_read_write",
      permanent_delete: false,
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
    list_agenda: "Agenda",
    list_tasks: "Tarefa",
    list_overdue_tasks: "Tarefa",
    list_pending_deliverables: "PecaConteudo",
    financial_summary: "Financeiro",
  };

  if (operation === "find_open_financial") {
    const result = await callAuthorized(request, {
      operation: "list_resources",
      resources: ["Financeiro", "Cliente"],
      sort: { Financeiro: "data_vencimento", Cliente: "nome" },
    }, delegate);
    if (!result.ok) return result.response;

    const clients = listOf(result.data, "Cliente");
    const clientNames = new Map(clients.map((item: any) => [String(item?.id || ""), String(item?.nome || "")]));
    const direction = String(body?.direction || "").trim().toLowerCase();
    const expectedNature = direction === "pagar" ? "conta_pagar" : direction === "receber" ? "conta_receber" : "";
    const query = queryText(body?.client_query || body?.query);
    const requestedAmount = Number(body?.amount || 0);

    let rows = listOf(result.data, "Financeiro").filter((item: any) => (
      ["conta_receber", "conta_pagar"].includes(String(item?.natureza || ""))
      && !["pago", "cancelado"].includes(String(item?.status_pagamento || "").toLowerCase())
    ));
    if (expectedNature) rows = rows.filter((item: any) => String(item?.natureza || "") === expectedNature);
    if (query) {
      rows = rows.filter((item: any) => {
        const clientName = clientNames.get(String(item?.cliente_id || "")) || "";
        return financialQueryMatches(clientName, query)
          || financialQueryMatches(item?.registro_financeiro, query)
          || financialQueryMatches(item?.favorecido, query)
          || financialQueryMatches(item?.descricao, query);
      });
    }

    const candidates = rows.map((item: any) => {
      const total = amount(item);
      const settled = Math.max(0, Number(item?.total_baixado || 0));
      const rawBalance = item?.saldo_aberto;
      const storedBalance = rawBalance === "" || rawBalance === null || rawBalance === undefined
        ? Number.NaN
        : Number(rawBalance);
      const balance = Number.isFinite(storedBalance) && storedBalance >= 0
        ? storedBalance
        : Math.max(0, total - settled);
      const amountMatch = requestedAmount > 0
        ? Math.abs(balance - requestedAmount) <= 0.009 || Math.abs(total - requestedAmount) <= 0.009
        : false;
      return {
        id: String(item?.id || ""),
        cliente_id: String(item?.cliente_id || ""),
        cliente_nome: clientNames.get(String(item?.cliente_id || "")) || "",
        registro_financeiro: String(item?.registro_financeiro || ""),
        natureza: String(item?.natureza || ""),
        status_pagamento: String(item?.status_pagamento || ""),
        data_vencimento: String(item?.data_vencimento || ""),
        total_previsto: total,
        total_baixado: settled,
        saldo_aberto: balance,
        amount_match: amountMatch,
      };
    }).sort((a: any, b: any) => Number(b.amount_match) - Number(a.amount_match)
      || String(a.data_vencimento || "9999").localeCompare(String(b.data_vencimento || "9999")));

    return Response.json({ candidates: limited(candidates, body?.limit || 20), total: candidates.length });
  }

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
  const contextualOperations = ["list_cycles", "list_tasks", "list_agenda", "list_overdue_tasks", "list_pending_deliverables"];
  const resources = operation === "list_cycles"
    ? [resource, "Cliente", "Contrato"]
    : contextualOperations.includes(operation)
      ? [resource, "Cliente", "CicloMensal", "Projeto", "Contrato"]
      : [resource];
  const result = await callAuthorized(request, {
    operation: "list_resources",
    resources: [...new Set(resources)],
    sort: { [resource]: operation === "financial_summary" ? "data_vencimento" :
      ["list_overdue_tasks", "list_pending_deliverables"].includes(operation) ? "prazo" : "-created_date" },
  }, delegate);
  if (!result.ok) return result.response;
  let rows = listOf(result.data, resource);
  const clientNames = new Map(listOf(result.data, "Cliente").map((item: any) => [String(item?.id || ""), String(item?.nome_fantasia || item?.nome || item?.razao_social || "")]));
  const contractsById = new Map(listOf(result.data, "Contrato").map((item: any) => [String(item?.id || ""), item]));
  const monthAbbr = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const cyclePeriod = (cycle: any) => {
    if (!cycle) return "";
    const contract = contractsById.get(String(cycle?.contrato_id || ""));
    const period = contract ? contractPeriodForCycle(contract, cycle) : null;
    const compact = formatPeriodRangeCompact(period);
    if (compact) return compact;
    const match = /^(\d{4})-(\d{2})$/.exec(String(cycle?.mes_referencia || ""));
    return match ? `${monthAbbr[Number(match[2]) - 1] || match[2]}/${match[1]}` : String(cycle?.nome_ciclo || "");
  };
  const cyclesById = new Map(listOf(result.data, "CicloMensal").map((item: any) => [String(item?.id || ""), item]));
  const cycleNames = new Map([...cyclesById.entries()].map(([id, item]) => [id, cyclePeriod(item)]));
  const projectNames = new Map(listOf(result.data, "Projeto").map((item: any) => [String(item?.id || ""), String(item?.nome_projeto || "")]));
  const enrichContext = (item: any) => {
    const cycleId = String(item?.ciclo_mensal_id || (resource === "CicloMensal" ? item?.id : "") || "");
    return {
      ...item,
      cliente_nome: clientNames.get(String(item?.cliente_id || "")) || "",
      ciclo_nome: cycleNames.get(cycleId) || "",
      ciclo_periodo: cycleNames.get(cycleId) || "",
      projeto_nome: projectNames.get(String(item?.projeto_id || item?.id || "")) || "",
    };
  };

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
    rows = rows.map(enrichContext);
    return Response.json({ cycles: limited(rows, body?.limit), total: rows.length });
  }
  if (operation === "list_tasks") {
    const query = queryText(body?.query);
    if (query) rows = rows.filter((item) => contains(item?.titulo, query) || contains(item?.descricao, query));
    if (body?.status) rows = rows.filter((item) => String(item?.status || "") === String(body.status));
    rows = rows.map(enrichContext);
    return Response.json({ tasks: limited(rows, body?.limit), total: rows.length });
  }
  if (operation === "list_agenda") {
    const requestedDate = String(body?.date || "").trim();
    if (requestedDate && !/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) {
      return responseError(400, "Data da agenda inválida. Use AAAA-MM-DD.", "MCP_AGENDA_DATE_INVALID");
    }
    rows = rows.filter((item) => String(item?.status || "").toLowerCase() !== "cancelado");
    if (requestedDate) rows = rows.filter((item) => String(item?.data || "").slice(0, 10) === requestedDate);
    rows = rows.map(enrichContext);
    return Response.json({ agenda: limited(rows, body?.limit), total: rows.length, date: requestedDate || null });
  }
  if (operation === "list_overdue_tasks") {
    const today = now().toISOString().slice(0, 10);
    rows = rows.filter((item) => isIncompleteTask(item) && isPastDue(item?.prazo, today)).map(enrichContext);
    return Response.json({ overdue_tasks: limited(rows, body?.limit), total: rows.length, reference_date: today });
  }
  if (operation === "list_pending_deliverables") {
    const today = now().toISOString().slice(0, 10);
    rows = rows.filter(isPendingDeliverable);
    if (body?.overdue_only === true) {
      rows = rows.filter((item) => isPastDue(item?.prazo || item?.data_publicacao_prevista, today));
    }
    rows = rows.map(enrichContext);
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
