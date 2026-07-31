import { NextOsMcpError } from "../errors.mjs";
import { sanitizeList, sanitizeRecord } from "../sanitize.mjs";

const noInput = { type: "object", additionalProperties: false };
const pageInput = {
  type: "object",
  properties: { limit: { type: "integer", minimum: 1, maximum: 50 } },
  additionalProperties: false,
};
const idInput = {
  type: "object",
  properties: { id: { type: "string", minLength: 1, maxLength: 128 } },
  required: ["id"],
  additionalProperties: false,
};

export const toolDefinitions = Object.freeze([
  { name: "nextos_get_system_health", description: "Retorna o estado local e limitado do MCP.", inputSchema: noInput },
  { name: "nextos_get_company_summary", description: "Retorna contagens operacionais agregadas.", inputSchema: noInput },
  { name: "nextos_list_clients", description: "Lista clientes ativos em formato sanitizado.", inputSchema: pageInput },
  { name: "nextos_get_client", description: "Obtém um cliente sanitizado por identificador.", inputSchema: idInput },
  { name: "nextos_list_contracts", description: "Lista contratos ativos em formato sanitizado.", inputSchema: pageInput },
  { name: "nextos_get_contract", description: "Obtém um contrato sanitizado por identificador.", inputSchema: idInput },
  { name: "nextos_list_cycles", description: "Lista ciclos ativos em formato sanitizado.", inputSchema: pageInput },
  { name: "nextos_list_overdue_tasks", description: "Lista tarefas abertas com prazo vencido.", inputSchema: pageInput },
  { name: "nextos_list_pending_content", description: "Lista peças ainda não publicadas.", inputSchema: pageInput },
  { name: "nextos_get_financial_summary", description: "Retorna somente totais e contagens financeiras.", inputSchema: noInput },
  { name: "nextos_get_recent_events", description: "Lista metadados sanitizados dos eventos mais recentes.", inputSchema: pageInput },
]);

/** @param {unknown} value @param {number} maximum */
function pageLimit(value, maximum) {
  if (value === undefined) return Math.min(20, maximum);
  if (!Number.isInteger(value) || value < 1 || value > maximum) {
    throw new NextOsMcpError("INVALID_INPUT", `limit deve estar entre 1 e ${maximum}.`);
  }
  return value;
}

/** @param {Record<string, unknown>} args */
function recordId(args) {
  if (typeof args.id !== "string" || !args.id || args.id.length > 128) {
    throw new NextOsMcpError("INVALID_INPUT", "id é obrigatório e deve ser válido.");
  }
  return args.id;
}

/** @param {Array<Record<string, unknown>>} records */
function active(records) {
  return records.filter((record) => record.arquivado !== true);
}

/** @param {string} entity @param {string} id @param {{ dataClient: import("../data/data-client.mjs").ReadOnlyDataClient }} context */
async function findActive(entity, id, context) {
  const record = await context.dataClient.get(entity, id);
  if (!record || record.arquivado === true) throw new NextOsMcpError("NOT_FOUND", "Registro não encontrado.");
  return sanitizeRecord(entity, record);
}

/** @param {string} name @param {Record<string, unknown>} args @param {{ dataClient: import("../data/data-client.mjs").ReadOnlyDataClient, config: { dataSource: string, maxPageSize: number } }} context */
export async function runTool(name, args = {}, context) {
  const limit = pageLimit(args.limit, context.config.maxPageSize);
  if (name === "nextos_get_system_health") {
    return { status: "ok", data_source: context.config.dataSource, max_page_size: context.config.maxPageSize, checked_at: new Date().toISOString() };
  }

  if (name === "nextos_get_company_summary") {
    const [clients, contracts, cycles, tasks, pieces] = await Promise.all([
      context.dataClient.list("Cliente", { limit: context.config.maxPageSize }),
      context.dataClient.list("Contrato", { limit: context.config.maxPageSize }),
      context.dataClient.list("CicloMensal", { limit: context.config.maxPageSize }),
      context.dataClient.list("Tarefa", { limit: context.config.maxPageSize }),
      context.dataClient.list("PecaConteudo", { limit: context.config.maxPageSize }),
    ]);
    return { clients: active(clients).length, active_contracts: active(contracts).filter((item) => item.status_contrato === "ativo").length, open_cycles: active(cycles).filter((item) => item.status_do_ciclo !== "concluido").length, open_tasks: active(tasks).filter((item) => item.status ? !["concluida", "cancelada"].includes(item.status) : !item.concluida).length, pending_content: active(pieces).filter((item) => item.status_da_peca ? item.status_da_peca !== "publicado" : !item.publicado).length };
  }

  if (name === "nextos_list_clients") return sanitizeList("Cliente", active(await context.dataClient.list("Cliente", { limit })).slice(0, limit));
  if (name === "nextos_get_client") return findActive("Cliente", recordId(args), context);
  if (name === "nextos_list_contracts") return sanitizeList("Contrato", active(await context.dataClient.list("Contrato", { limit })).slice(0, limit));
  if (name === "nextos_get_contract") return findActive("Contrato", recordId(args), context);
  if (name === "nextos_list_cycles") return sanitizeList("CicloMensal", active(await context.dataClient.list("CicloMensal", { limit })).slice(0, limit));

  if (name === "nextos_list_overdue_tasks") {
    const today = new Date().toISOString().slice(0, 10);
    const records = active(await context.dataClient.list("Tarefa", { limit: context.config.maxPageSize }))
      .filter((item) => (item.status ? !["concluida", "cancelada"].includes(item.status) : !item.concluida) && typeof item.prazo === "string" && item.prazo < today)
      .slice(0, limit);
    return sanitizeList("Tarefa", records);
  }

  if (name === "nextos_list_pending_content") {
    const records = active(await context.dataClient.list("PecaConteudo", { limit: context.config.maxPageSize }))
      .filter((item) => item.status_da_peca ? item.status_da_peca !== "publicado" : !item.publicado)
      .slice(0, limit);
    return sanitizeList("PecaConteudo", records);
  }

  if (name === "nextos_get_financial_summary") {
    const records = active(await context.dataClient.list("Financeiro", { limit: context.config.maxPageSize }));
    const total = (status) => records.filter((item) => item.status_pagamento === status).reduce((sum, item) => sum + Number(item.total_previsto || 0), 0);
    return { record_count: records.length, pending_amount: total("pendente"), paid_amount: total("pago"), overdue_amount: total("atrasado"), delinquent_amount: records.filter((item) => item.saude_financeira === "inadimplente").reduce((sum, item) => sum + Number(item.total_previsto || 0), 0) };
  }

  if (name === "nextos_get_recent_events") {
    return sanitizeList("EventoSistema", (await context.dataClient.list("EventoSistema", { limit })).slice(0, limit));
  }

  throw new NextOsMcpError("TOOL_NOT_FOUND", "Ferramenta não encontrada.");
}
