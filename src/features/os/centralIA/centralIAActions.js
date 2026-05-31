// @ts-nocheck
/**
 * Camada de execução de ações reais no banco para a Central IA.
 * Todas as operações usam o SDK base44 diretamente.
 */
import { base44 } from "@/api/base44Client";

const ENTITIES = {
  Cliente: base44.entities.Cliente,
  Contrato: base44.entities.Contrato,
  Financeiro: base44.entities.Financeiro,
  Tarefa: base44.entities.Tarefa,
  CicloMensal: base44.entities.CicloMensal,
  PecaConteudo: base44.entities.PecaConteudo,
  Catalogo: base44.entities.Catalogo,
  Trabalho: base44.entities.Trabalho,
};

export async function executeAction(action) {
  const entity = ENTITIES[action.entity];
  if (!entity) throw new Error(`Entidade desconhecida: ${action.entity}`);

  switch (action.operation) {
    case "create": {
      const result = await entity.create(action.data);
      return { success: true, operation: "create", entity: action.entity, id: result.id, data: result };
    }
    case "update": {
      if (!action.id) throw new Error("ID obrigatório para atualização.");
      const result = await entity.update(action.id, action.data);
      return { success: true, operation: "update", entity: action.entity, id: action.id, data: result };
    }
    case "delete": {
      if (!action.id) throw new Error("ID obrigatório para exclusão.");
      await entity.delete(action.id);
      return { success: true, operation: "delete", entity: action.entity, id: action.id };
    }
    default:
      throw new Error(`Operação desconhecida: ${action.operation}`);
  }
}

export async function logActionToHistory(action, result, userEmail) {
  try {
    // Salva em MensagemIA numa conversa de log do sistema
    const logConversas = await base44.entities.ConversaIA.filter({ tipo: "suporte", titulo: "Log Central IA" }, "-created_date", 1);
    let logConversaId;
    if (logConversas.length > 0) {
      logConversaId = logConversas[0].id;
    } else {
      const nova = await base44.entities.ConversaIA.create({
        titulo: "Log Central IA",
        tipo: "suporte",
        status: "ativa",
      });
      logConversaId = nova.id;
    }

    await base44.entities.MensagemIA.create({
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
    });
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
    try { actions.push(JSON.parse(m[1])); } catch { /* ignore malformed */ }
  }

  const confirmRe = /%%CONFIRM%%\s*([\s\S]*?)\s*%%END_CONFIRM%%/g;
  while ((m = confirmRe.exec(text)) !== null) {
    try { confirms.push(JSON.parse(m[1])); } catch { /* ignore malformed */ }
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