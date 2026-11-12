// @ts-nocheck
/**
 * Contrato de ações da Central IA.
 * A execução real ocorre exclusivamente no Tool Gateway do backend.
 */
import { executeNextOSToolCommand } from "@/services/ai/nextosToolGateway";
import { invokeNextosAI } from "@/services/ai/nextosAIClient";

const DESTRUCTIVE_OPERATIONS = new Set(["delete", "archive", "purge"]);
const DESTRUCTIVE_STATUSES = new Set([
  "cancelado", "cancelada", "encerrado", "encerrada", "arquivado", "arquivada",
  "excluido", "excluida", "inativo", "inativa", "revogado",
]);
const RESPONSIBLE_FIELDS = new Set(["responsavel_id", "responsavel_interno_id", "responsaveis_ids"]);
const RESPONSIBLE_ENTITIES = new Set(["Cliente", "CicloMensal", "Tarefa", "PecaConteudo"]);

const ENTITY_ALIASES = Object.freeze({
  cliente: "Cliente", clientes: "Cliente",
  contrato: "Contrato", contratos: "Contrato",
  catalogo: "Catalogo", produto: "Catalogo", produtos: "Catalogo", oferta: "Catalogo", ofertas: "Catalogo",
  trabalho: "Trabalho", trabalhos: "Trabalho", portfolio: "Trabalho",
  ciclo: "CicloMensal", ciclos: "CicloMensal", ciclomensal: "CicloMensal",
  tarefa: "Tarefa", tarefas: "Tarefa",
  peca: "PecaConteudo", pecas: "PecaConteudo", pecaconteudo: "PecaConteudo",
  entregavel: "PecaConteudo", entregaveis: "PecaConteudo",
  financeiro: "Financeiro", lancamento: "Financeiro", lancamentos: "Financeiro",
  nexinstrucao: "NexInstrucao", nexmemoria: "NexInstrucao", memoria: "NexInstrucao", aprendizado: "NexInstrucao",
});

const OPERATION_ALIASES = Object.freeze({
  create: "create", criar: "create", adicionar: "create",
  update: "update", atualizar: "update", editar: "update", alterar: "update",
  delete: "delete", excluir: "delete", archive: "archive", arquivar: "archive",
  settle: "settle", baixar: "settle", baixa: "settle", receber: "settle", pagar: "settle", quitar: "settle",
  repeat: "repeat", repetir: "repeat", recorrente: "repeat", recorrencia: "repeat",
});

export const ENTITY_LABELS = Object.freeze({
  Cliente: "Cliente",
  Contrato: "Contrato",
  Catalogo: "Item do catálogo",
  Trabalho: "Trabalho",
  CicloMensal: "Ciclo",
  Tarefa: "Tarefa",
  PecaConteudo: "Entregável",
  Financeiro: "Lançamento financeiro",
  NexInstrucao: "Aprendizado do Nex",
});

function normalizeState(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function compactAlias(value) {
  return normalizeState(value).replace(/[^a-z0-9]/g, "");
}

function createCommandId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `central-ia-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function parseDataJson(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value !== "string" || !value.trim()) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function normalizeCentralAction(action) {
  if (!action || typeof action !== "object" || Array.isArray(action)) return action;
  const entityKey = compactAlias(action.entity);
  const operationKey = compactAlias(action.operation);
  return {
    ...action,
    entity: ENTITY_ALIASES[entityKey] || action.entity,
    operation: OPERATION_ALIASES[operationKey] || String(action.operation || "").toLowerCase(),
    id: String(action.id || "").trim(),
    data: parseDataJson(action.data ?? action.data_json),
    confirmMessage: String(action.confirmMessage ?? action.confirm_message ?? "").trim(),
    commandId: String(action.commandId || action.command_id || createCommandId()),
  };
}

export function isDestructiveAction(action) {
  if (DESTRUCTIVE_OPERATIONS.has(String(action?.operation || "").toLowerCase())) return true;
  if (String(action?.operation || "").toLowerCase() !== "update") return false;
  if (action?.data?.arquivado === true || action?.data?.deleted === true) return true;
  return Object.entries(action?.data || {}).some(([field, value]) =>
    (field.startsWith("status") || field === "situacao") && DESTRUCTIVE_STATUSES.has(normalizeState(value)));
}

export function requiresResponsibleConfirmation(action) {
  if (!RESPONSIBLE_ENTITIES.has(String(action?.entity || ""))) return false;
  if (String(action?.operation || "").toLowerCase() === "create") return true;
  return Object.keys(action?.data || {}).some((field) => RESPONSIBLE_FIELDS.has(field));
}

export function isFinancialSettlementAction(action) {
  return String(action?.operation || "").toLowerCase() === "settle"
    && String(action?.entity || "") === "Financeiro";
}

export function isRecurringTaskAction(action) {
  return String(action?.operation || "").toLowerCase() === "repeat"
    && String(action?.entity || "") === "Tarefa";
}

export function isNexInstructionAction(action) {
  return String(action?.entity || "") === "NexInstrucao"
    && ["create", "update", "archive"].includes(String(action?.operation || "").toLowerCase());
}

function nexInstructionConfirmation(action) {
  const operation = String(action?.operation || "");
  const instruction = String(action?.data?.instrucao || "").trim();
  const preview = instruction ? ` “${instruction.slice(0, 140)}${instruction.length > 140 ? "…" : ""}”` : "";
  const defaults = operation === "create"
    ? { label: "Ensinar ao Nex", message: `Salvar esta orientação no aprendizado do Nex?${preview}` }
    : operation === "update"
      ? { label: "Atualizar aprendizado", message: `Atualizar esta orientação permanente do Nex?${preview}` }
      : { label: "Remover aprendizado", message: "Remover esta orientação do aprendizado ativo do Nex?" };
  return {
    ...action,
    confirmMessage: action?.confirmMessage || defaults.message,
    actionLabel: action?.actionLabel || defaults.label,
  };
}

function recurringTaskConfirmation(action) {
  const frequency = String(action?.data?.frequency || "");
  const startDate = String(action?.data?.start_date || "");
  const endDate = String(action?.data?.end_date || "");
  const frequencyLabel = {
    daily: "diária",
    weekly: "semanal",
    monthly: "mensal",
  }[frequency] || "recorrente";
  const range = startDate && endDate ? ` de ${startDate} até ${endDate}` : "";
  return {
    ...action,
    confirmMessage: action?.confirmMessage || `Confirme a criação da série ${frequencyLabel}${range}.`,
    actionLabel: action?.actionLabel || "Confirmar recorrência",
  };
}

function financialSettlementConfirmation(action) {
  const amount = Number(action?.data?.valor || 0);
  const method = String(action?.data?.metodo_pagamento || "").replaceAll("_", " ").trim();
  const details = [
    amount > 0 ? amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "",
    method ? "via " + method : "",
  ].filter(Boolean).join(" ");
  return {
    ...action,
    confirmMessage: action?.confirmMessage || ("Confirme a baixa financeira" + (details ? " de " + details : "") + "."),
    actionLabel: action?.actionLabel || "Confirmar baixa",
  };
}

function destructiveConfirmation(action) {
  const entity = String(action?.entity || "registro");
  const id = action?.id ? ` ${action.id}` : "";
  return {
    ...action,
    confirmMessage: action?.confirmMessage || `Confirme a operação destrutiva em ${entity}${id}.`,
  };
}

function responsibleConfirmation(action) {
  const entity = String(action?.entity || "registro");
  return {
    ...action,
    confirmMessage: action?.confirmMessage || `Confirme a atribuição ou troca de responsável em ${entity}.`,
    actionLabel: action?.actionLabel || "Confirmar responsável",
  };
}

function guidedConfirmation(action) {
  const label = ENTITY_LABELS[action?.entity] || action?.entity || "registro";
  return {
    ...action,
    confirmMessage: action?.confirmMessage || `Confirme esta ação em ${label}.`,
    actionLabel: action?.actionLabel || "Confirmar ação",
  };
}

function separateActions(inputActions) {
  const actions = [];
  const confirms = [];
  for (const input of inputActions) {
    const action = normalizeCentralAction(input);
    if (!action?.entity || !["create", "update", "delete", "archive", "settle", "repeat"].includes(action.operation)) continue;
    if (action.operation === "settle" && !isFinancialSettlementAction(action)) continue;
    if (action.operation === "repeat" && !isRecurringTaskAction(action)) continue;
    if (action.entity === "NexInstrucao" && !isNexInstructionAction(action)) continue;
    const modelRequiresConfirmation = input?.requires_confirmation === true;
    if (isNexInstructionAction(action)) confirms.push(nexInstructionConfirmation(action));
    else if (isRecurringTaskAction(action)) confirms.push(recurringTaskConfirmation(action));
    else if (isFinancialSettlementAction(action)) confirms.push(financialSettlementConfirmation(action));
    else if (isDestructiveAction(action)) confirms.push(destructiveConfirmation(action));
    else if (requiresResponsibleConfirmation(action)) confirms.push(responsibleConfirmation(action));
    else if (modelRequiresConfirmation) confirms.push(guidedConfirmation(action));
    else actions.push(action);
  }
  return { actions, confirms };
}

export async function executeAction(inputAction, { humanConfirmed = false } = {}) {
  const action = normalizeCentralAction(inputAction);
  if ((isNexInstructionAction(action) || isDestructiveAction(action) || requiresResponsibleConfirmation(action) || isFinancialSettlementAction(action) || isRecurringTaskAction(action)) && !humanConfirmed) {
    throw Object.assign(new Error("Confirmação humana obrigatória para esta operação."), {
      code: "HUMAN_CONFIRMATION_REQUIRED",
    });
  }
  if (isNexInstructionAction(action)) {
    const response = await invokeNextosAI("nex-memory", {
      action: action.operation,
      id: action.id || undefined,
      data: action.data || {},
      commandId: action.commandId,
    });
    return {
      success: true,
      operation: action.operation,
      entity: "NexInstrucao",
      id: response?.record?.id || action.id,
      data: response?.record,
      idempotentReplay: response?.idempotentReplay === true,
      duplicate: response?.duplicate === true,
      commandId: action.commandId,
    };
  }
  return executeNextOSToolCommand(action);
}

/**
 * Compatibilidade temporária com conversas antigas que contenham marcadores.
 */
export function parseActionBlocks(text) {
  const parsedActions = [];
  const forcedConfirms = [];
  const rawText = typeof text === "string" ? text : "";

  const actionRe = /%%ACTION%%\s*([\s\S]*?)\s*%%END_ACTION%%/g;
  let match;
  while ((match = actionRe.exec(rawText)) !== null) {
    try { parsedActions.push(JSON.parse(match[1])); } catch { /* marcador antigo inválido */ }
  }

  const confirmRe = /%%CONFIRM%%\s*([\s\S]*?)\s*%%END_CONFIRM%%/g;
  while ((match = confirmRe.exec(rawText)) !== null) {
    try { forcedConfirms.push(normalizeCentralAction(JSON.parse(match[1]))); } catch { /* marcador antigo inválido */ }
  }

  const separated = separateActions(parsedActions);
  const cleanText = rawText
    .replace(/%%ACTION%%[\s\S]*?%%END_ACTION%%/g, "")
    .replace(/%%CONFIRM%%[\s\S]*?%%END_CONFIRM%%/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return {
    cleanText,
    actions: separated.actions,
    confirms: [...separated.confirms, ...forcedConfirms.map((item) =>
      isRecurringTaskAction(item)
        ? recurringTaskConfirmation(item)
        : isFinancialSettlementAction(item)
          ? financialSettlementConfirmation(item)
          : isDestructiveAction(item)
          ? destructiveConfirmation(item)
          : responsibleConfirmation(item))],
  };
}

export function normalizeCentralAgentResponse(response) {
  if (typeof response === "string") return parseActionBlocks(response);
  if (!response || typeof response !== "object" || Array.isArray(response)) {
    return { cleanText: "", actions: [], confirms: [] };
  }
  const cleanText = String(response.content || "").trim();
  const separated = separateActions(Array.isArray(response.actions) ? response.actions : []);
  return { cleanText, ...separated };
}

export function buildActionResultMessage(results) {
  return results.map((result) => {
    const label = ENTITY_LABELS[result.entity] || result.entity || "Registro";
    if (!result.success) return `❌ ${label}: ${result.error}`;
    if (result.entity === "NexInstrucao") {
      if (result.operation === "archive") return "✅ Orientação removida do aprendizado ativo do Nex.";
      if (result.operation === "update") return "✅ Aprendizado do Nex atualizado.";
      return result.duplicate ? "✅ Essa orientação já estava no aprendizado do Nex." : "✅ Nex aprendeu esta orientação para as próximas conversas.";
    }
    if (result.operation === "repeat") {
      const created = Number(result?.recurrence?.created || 0);
      const skipped = Number(result?.recurrence?.skipped || 0);
      const replay = result.idempotentReplay ? " (solicitação já processada)" : "";
      return `✅ Série de tarefas criada: ${created} nova(s)${skipped ? ` · ${skipped} já existente(s)` : ""}.${replay}`;
    }
    const opLabel = { create: "criado", update: "atualizado", delete: "arquivado", archive: "arquivado", settle: "baixado" }[result.operation] || result.operation;
    const replay = result.idempotentReplay ? " (solicitação já processada)" : "";
    return `✅ ${label} ${opLabel} com sucesso.${replay}`;
  }).join("\n");
}
