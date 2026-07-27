import { base44 } from "@/api/base44Client";

const OPERATION_MAP = { "central-ia": "central_operacional", "propostas-ia": "gerar_proposta", "organizar-briefing": "organizar_briefing", "revisar-tarefa": "revisar_tarefa", "gerar-conteudo-peca": "gerar_conteudo", "resumo-dia": "resumo_dia", roteiros: "gerar_roteiro", "reescrever-roteiro": "reescrever_roteiro" };

export async function invokeNextosAI(operation, payload = {}) {
  const mapped = OPERATION_MAP[operation] || operation;
  const response = await base44.functions.invoke("nextosAI", { operation: mapped, ...payload });
  if (response?.error) throw new Error(response.error);
  return response?.data ?? response?.content;
}
export async function getNextosAIHealth() { return base44.functions.invoke("nextosAI", { operation: "health" }); }
