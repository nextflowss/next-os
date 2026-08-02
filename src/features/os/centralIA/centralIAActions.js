// @ts-nocheck
/**
 * Camada de execução de ações reais no banco para a Central IA.
 * Todas as entidades de negócio habilitadas usam comandos explícitos.
 */
import { criarConversaIA, criarMensagemIA } from "@/commands/ia/conversa-ia.commands";
import { conversaIAService } from "@/services/ia/conversa-ia.service";
import { arquivarProdutoOferta, atualizarProdutoOferta, criarProdutoOferta } from "@/commands/catalogo/catalogo.commands";
import { arquivarCiclo, atualizarCiclo, criarCiclo } from "@/commands/ciclos/ciclo.commands";
import { arquivarCliente, atualizarCliente, criarCliente } from "@/commands/clientes/cliente.commands";
import { arquivarContrato, atualizarContrato, criarContrato } from "@/commands/contratos/contrato.commands";
import { arquivarRegistroFinanceiro, atualizarRegistroFinanceiro, criarRegistroFinanceiro } from "@/commands/financeiro/financeiro.commands";
import { arquivarTrabalho, atualizarTrabalho, criarTrabalho } from "@/commands/portfolio/trabalho.commands";
import { arquivarPeca, atualizarPeca, criarPeca } from "@/commands/producao/peca.commands";
import { arquivarTarefa, atualizarTarefa, criarTarefa } from "@/commands/producao/tarefa.commands";
import { unwrapCommandResult } from "@/services/core/command-result";

const DESTRUCTIVE_OPERATIONS = new Set(["delete", "archive", "purge"]);
const DESTRUCTIVE_STATUSES = new Set([
  "cancelado", "cancelada", "encerrado", "encerrada", "arquivado", "arquivada",
  "excluido", "excluida", "inativo", "inativa", "revogado",
]);
const RESPONSIBLE_FIELDS = new Set(["responsavel_id", "responsavel_interno_id"]);
const RESPONSIBLE_ENTITIES = new Set(["Cliente", "CicloMensal", "Tarefa", "PecaConteudo"]);

function normalizeState(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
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

function destructiveConfirmation(action) {
  const entity = String(action?.entity || "registro");
  const id = action?.id ? ` ${action.id}` : "";
  return {
    ...action,
    confirmMessage: action?.confirmMessage || `Confirme a operaÃ§Ã£o destrutiva em ${entity}${id}.`,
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

export async function executeAction(action, { humanConfirmed = false } = {}) {
  if (isDestructiveAction(action) && !humanConfirmed) {
    throw Object.assign(new Error("ConfirmaÃ§Ã£o humana obrigatÃ³ria para esta operaÃ§Ã£o."), {
      code: "HUMAN_CONFIRMATION_REQUIRED",
    });
  }
  if (requiresResponsibleConfirmation(action) && !humanConfirmed) {
    throw Object.assign(new Error("Confirmação humana obrigatória para atribuir ou trocar responsável."), {
      code: "HUMAN_CONFIRMATION_REQUIRED",
    });
  }
  if (action.entity === "Cliente") return executeClienteAction(action);
  if (action.entity === "Contrato") return executeContratoAction(action);
  if (action.entity === "Catalogo") return executeCatalogoAction(action);
  if (action.entity === "Trabalho") return executeTrabalhoAction(action);
  if (action.entity === "CicloMensal") return executeCicloAction(action);
  if (action.entity === "Tarefa") return executeTarefaAction(action);
  if (action.entity === "PecaConteudo") return executePecaAction(action);
  if (action.entity === "Financeiro") return executeFinanceiroAction(action);

  throw new Error(`Entidade desconhecida: ${action.entity}`);
}

async function executeContratoAction(action) {
  switch (action.operation) {
    case "create": {
      const result = await criarContrato(action.data);
      const data = unwrapCommandResult(result);
      return { success: true, operation: "create", entity: action.entity, id: data.id, data };
    }
    case "update": {
      if (!action.id) throw new Error("ID obrigatório para atualização.");
      const result = await atualizarContrato(action.id, action.data);
      const data = unwrapCommandResult(result);
      return { success: true, operation: "update", entity: action.entity, id: action.id, data };
    }
    case "delete": {
      if (!action.id) throw new Error("ID obrigatório para exclusão.");
      const result = await arquivarContrato(action.id, "Arquivado pela Central IA.", { origem: "central_ia" });
      unwrapCommandResult(result);
      return { success: true, operation: "delete", entity: action.entity, id: action.id };
    }
    default:
      throw new Error(`Operação desconhecida: ${action.operation}`);
  }
}

async function executeClienteAction(action) {
  switch (action.operation) {
    case "create": {
      const result = await criarCliente(action.data);
      const data = unwrapCommandResult(result);
      return { success: true, operation: "create", entity: action.entity, id: data.id, data };
    }
    case "update": {
      if (!action.id) throw new Error("ID obrigatório para atualização.");
      const result = await atualizarCliente(action.id, action.data);
      const data = unwrapCommandResult(result);
      return { success: true, operation: "update", entity: action.entity, id: action.id, data };
    }
    case "delete": {
      if (!action.id) throw new Error("ID obrigatório para exclusão.");
      const result = await arquivarCliente(action.id, "Arquivado pela Central IA.", { origem: "central_ia" });
      unwrapCommandResult(result);
      return { success: true, operation: "delete", entity: action.entity, id: action.id };
    }
    default:
      throw new Error(`Operação desconhecida: ${action.operation}`);
  }
}

async function executeCatalogoAction(action) {
  switch (action.operation) {
    case "create": {
      const result = await criarProdutoOferta(action.data);
      const data = unwrapCommandResult(result);
      return { success: true, operation: "create", entity: action.entity, id: data.id, data };
    }
    case "update": {
      if (!action.id) throw new Error("ID obrigatório para atualização.");
      const result = await atualizarProdutoOferta(action.id, action.data);
      const data = unwrapCommandResult(result);
      return { success: true, operation: "update", entity: action.entity, id: action.id, data };
    }
    case "delete": {
      if (!action.id) throw new Error("ID obrigatório para exclusão.");
      const result = await arquivarProdutoOferta(action.id, "Arquivado pela Central IA.", { origem: "central_ia" });
      unwrapCommandResult(result);
      return { success: true, operation: "archive", entity: action.entity, id: action.id };
    }
    default:
      throw new Error(`Operação desconhecida: ${action.operation}`);
  }
}

async function executeTrabalhoAction(action) {
  switch (action.operation) {
    case "create": {
      const result = await criarTrabalho(action.data, { origem: "central_ia" });
      const data = unwrapCommandResult(result);
      return { success: true, operation: "create", entity: action.entity, id: data.id, data };
    }
    case "update": {
      if (!action.id) throw new Error("ID obrigatório para atualização.");
      const result = await atualizarTrabalho(action.id, action.data, { origem: "central_ia" });
      const data = unwrapCommandResult(result);
      return { success: true, operation: "update", entity: action.entity, id: action.id, data };
    }
    case "delete": {
      if (!action.id) throw new Error("ID obrigatório para exclusão.");
      const result = await arquivarTrabalho(action.id, "Arquivado pela Central IA.", { origem: "central_ia" });
      unwrapCommandResult(result);
      return { success: true, operation: "archive", entity: action.entity, id: action.id };
    }
    default:
      throw new Error(`Operação desconhecida: ${action.operation}`);
  }
}

async function executeCicloAction(action) {
  switch (action.operation) {
    case "create": {
      const result = await criarCiclo(action.data, { origem: "central_ia" });
      const data = unwrapCommandResult(result);
      return { success: true, operation: "create", entity: action.entity, id: data.id, data };
    }
    case "update": {
      if (!action.id) throw new Error("ID obrigatório para atualização.");
      const result = await atualizarCiclo(action.id, action.data, { origem: "central_ia" });
      const data = unwrapCommandResult(result);
      return { success: true, operation: "update", entity: action.entity, id: action.id, data };
    }
    case "delete": {
      if (!action.id) throw new Error("ID obrigatório para exclusão.");
      const result = await arquivarCiclo(action.id, "Arquivado pela Central IA.", { origem: "central_ia" });
      unwrapCommandResult(result);
      return { success: true, operation: "delete", entity: action.entity, id: action.id };
    }
    default:
      throw new Error(`Operação desconhecida: ${action.operation}`);
  }
}

async function executeTarefaAction(action) {
  switch (action.operation) {
    case "create": {
      const result = await criarTarefa(action.data, { origem: "central_ia" });
      const data = unwrapCommandResult(result);
      return { success: true, operation: "create", entity: action.entity, id: data.id, data };
    }
    case "update": {
      if (!action.id) throw new Error("ID obrigatório para atualização.");
      const result = await atualizarTarefa(action.id, action.data, { origem: "central_ia" });
      const data = unwrapCommandResult(result);
      return { success: true, operation: "update", entity: action.entity, id: action.id, data };
    }
    case "delete": {
      if (!action.id) throw new Error("ID obrigatório para exclusão.");
      const result = await arquivarTarefa(action.id, "Arquivado pela Central IA.", { origem: "central_ia" });
      unwrapCommandResult(result);
      return { success: true, operation: "delete", entity: action.entity, id: action.id };
    }
    default:
      throw new Error(`Operação desconhecida: ${action.operation}`);
  }
}

async function executePecaAction(action) {
  switch (action.operation) {
    case "create": {
      const result = await criarPeca(action.data, { origem: "central_ia" });
      const data = unwrapCommandResult(result);
      return { success: true, operation: "create", entity: action.entity, id: data.id, data };
    }
    case "update": {
      if (!action.id) throw new Error("ID obrigatório para atualização.");
      const result = await atualizarPeca(action.id, action.data, { origem: "central_ia" });
      const data = unwrapCommandResult(result);
      return { success: true, operation: "update", entity: action.entity, id: action.id, data };
    }
    case "delete": {
      if (!action.id) throw new Error("ID obrigatório para exclusão.");
      const result = await arquivarPeca(action.id, "Arquivado pela Central IA.", { origem: "central_ia" });
      unwrapCommandResult(result);
      return { success: true, operation: "delete", entity: action.entity, id: action.id };
    }
    default:
      throw new Error(`Operação desconhecida: ${action.operation}`);
  }
}

async function executeFinanceiroAction(action) {
  switch (action.operation) {
    case "create": {
      const result = await criarRegistroFinanceiro(action.data);
      const data = unwrapCommandResult(result);
      return { success: true, operation: "create", entity: action.entity, id: data.id, data };
    }
    case "update": {
      if (!action.id) throw new Error("ID obrigatório para atualização.");
      const result = await atualizarRegistroFinanceiro(action.id, action.data);
      const data = unwrapCommandResult(result);
      return { success: true, operation: "update", entity: action.entity, id: action.id, data };
    }
    case "delete": {
      if (!action.id) throw new Error("ID obrigatório para exclusão.");
      const result = await arquivarRegistroFinanceiro(action.id, "Arquivado pela Central IA.", { origem: "central_ia" });
      unwrapCommandResult(result);
      return { success: true, operation: "archive", entity: action.entity, id: action.id };
    }
    default:
      throw new Error(`Operação desconhecida: ${action.operation}`);
  }
}

export async function logActionToHistory(action, result, userEmail) {
  try {
    // Salva em MensagemIA numa conversa de log do sistema
    const logConversas = await conversaIAService.filter({ tipo: "suporte", titulo: "Log Central IA" }, "-created_date", 1);
    let logConversaId;
    if (logConversas.length > 0) {
      logConversaId = logConversas[0].id;
    } else {
      const nova = unwrapCommandResult(await criarConversaIA({
        titulo: "Log Central IA",
        tipo: "suporte",
        status: "ativa",
      }, { origem: "central_ia" }));
      logConversaId = nova.id;
    }

    unwrapCommandResult(await criarMensagemIA({
      conversa_id: logConversaId,
      role: "system",
      conteudo: JSON.stringify({
        ts: new Date().toISOString(),
        user: userEmail,
        action: { operation: action.operation, entity: action.entity, id: action.id },
        result: result.success ? "sucesso" : "falha",
        resultId: result.id,
        error: result.error,
      }),
      tipo_conteudo: "json",
      ordem: 0,
    }, { origem: "central_ia" }));
  } catch {
    // log silencioso — não bloqueia a operação principal
  }
}

/**
 * Parseia blocos de ação e confirmação do texto da LLM.
 * %%ACTION%% {...} %%END_ACTION%%  → execução imediata
 * %%CONFIRM%% {...} %%END_CONFIRM%% → aguarda confirmação do usuário
 */
export function parseActionBlocks(text) {
  const actions = [];
  const confirms = [];

  const actionRe = /%%ACTION%%\s*([\s\S]*?)\s*%%END_ACTION%%/g;
  let m;
  while ((m = actionRe.exec(text)) !== null) {
    try {
      const parsed = JSON.parse(m[1]);
      if (isDestructiveAction(parsed)) confirms.push(destructiveConfirmation(parsed));
      else if (requiresResponsibleConfirmation(parsed)) confirms.push(responsibleConfirmation(parsed));
      else actions.push(parsed);
    } catch { /* ignore malformed */ }
  }

  const confirmRe = /%%CONFIRM%%\s*([\s\S]*?)\s*%%END_CONFIRM%%/g;
  while ((m = confirmRe.exec(text)) !== null) {
    try { confirms.push(destructiveConfirmation(JSON.parse(m[1]))); } catch { /* ignore malformed */ }
  }

  const cleanText = text
    .replace(/%%ACTION%%[\s\S]*?%%END_ACTION%%/g, "")
    .replace(/%%CONFIRM%%[\s\S]*?%%END_CONFIRM%%/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { cleanText, actions, confirms };
}

export function buildActionResultMessage(results) {
  return results.map((r) => {
    if (!r.success) return `❌ Falha em ${r.entity}: ${r.error}`;
    const opLabel = { create: "criado", update: "atualizado", delete: "excluído" }[r.operation] || r.operation;
    return `✅ ${r.entity} ${opLabel} com sucesso${r.id ? ` (ID: ${r.id})` : ""}.`;
  }).join("\n");
}
