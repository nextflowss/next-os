/**
 * Helper para criar registros no HistóricoIA (entidade RegistroIA).
 * Use este helper em qualquer ponto do sistema onde uma ação de IA ou automação ocorre.
 */
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";
import { IA_ACTIONS } from "./ia-security";
import { safeErrorLog } from "./safe-error";

/**
 * Cria um registro de ação de IA ou automação.
 *
 * @param {Object} opts
 * @param {string}  opts.tipo_acao        - chave da ação (ex: "criar_ciclo")
 * @param {string}  [opts.origem]         - "ia" | "automacao" | "manual_assistido"
 * @param {string}  [opts.descricao]      - descrição livre da ação
 * @param {string}  [opts.entidade_afetada]
 * @param {string}  [opts.registro_id]
 * @param {string}  [opts.registro_nome]
 * @param {any}     [opts.dados_antes]    - objeto ou string
 * @param {any}     [opts.dados_depois]   - objeto ou string
 * @param {string}  [opts.status]         - "executado" | "pendente" | "erro" | "cancelado"
 * @param {boolean} [opts.precisa_aprovacao]
 * @param {string}  [opts.aprovado_por]
 * @param {string}  [opts.observacoes]
 * @param {string}  [opts.erro_detalhes]
 * @param {string}  [opts.usuario_solicitante]
 * @returns {Promise<Object>} registro criado
 */
export async function registrarAcaoIA(opts) {
  const actionConfig = IA_ACTIONS[opts.tipo_acao];

  const payload = {
    tipo_acao: opts.tipo_acao || "outro",
    origem: opts.origem || "ia",
    descricao: opts.descricao || actionConfig?.descricao || opts.tipo_acao,
    entidade_afetada: opts.entidade_afetada || actionConfig?.entidade || "",
    registro_id: opts.registro_id || "",
    registro_nome: opts.registro_nome || "",
    status: opts.status || "executado",
    precisa_aprovacao: opts.precisa_aprovacao ?? (actionConfig?.level === 2),
    aprovado_por: opts.aprovado_por || "",
    usuario_solicitante: opts.usuario_solicitante || "",
    observacoes: opts.observacoes || "",
    erro_detalhes: opts.erro_detalhes || "",
    dados_antes: opts.dados_antes
      ? (typeof opts.dados_antes === "string" ? opts.dados_antes : JSON.stringify(opts.dados_antes, null, 2))
      : "",
    dados_depois: opts.dados_depois
      ? (typeof opts.dados_depois === "string" ? opts.dados_depois : JSON.stringify(opts.dados_depois, null, 2))
      : "",
  };

  try {
    const result = await invokeNextOSBackendFunction("manageNextOSAccess", { operation: "append_ai_history_event", ...payload });
    return result?.record || null;
  } catch (err) {
    console.error("[RegistroIA] Falha ao registrar acao", safeErrorLog(err, "Registro de auditoria de IA indisponivel."));
    return null;
  }
}

/**
 * Atalho para registrar erro de ação de IA.
 */
export async function registrarErroIA(tipo_acao, descricao, erro, extra = {}) {
  return registrarAcaoIA({
    tipo_acao,
    status: "erro",
    descricao,
    erro_detalhes: JSON.stringify(safeErrorLog(erro, "A acao de IA falhou.")),
    ...extra,
  });
}

/**
 * Atalho para registrar ação cancelada (usuário negou confirmação).
 */
export async function registrarCancelamentoIA(tipo_acao, descricao, extra = {}) {
  return registrarAcaoIA({
    tipo_acao,
    status: "cancelado",
    descricao,
    ...extra,
  });
}
