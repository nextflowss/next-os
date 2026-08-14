import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext, getAvailableUserIdentifier } from "@/services/auditoria/auditoria.service";
import { financeiroService } from "@/services/financeiro/financeiro.service";
import { unwrapCommandResult } from "@/services/core/command-result";

function executeFinanceiroCommand(command, operation, id, auditOptions, execute, audit) {
  const auditContext = createAuditContext(auditOptions);
  return executeAuditedEntityCommand({ command, entity: "Financeiro", operation, recordId: id || "", auditContext }, execute, audit);
}

function atualizarFinanceiro(command, id, payload, auditOptions = {}) {
  let before;
  return executeFinanceiroCommand(command, "update", id, auditOptions, async () => { before = await financeiroService.getById(id); return financeiroService.update(id, payload); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Financeiro", action: "update", before, after: financeiroService.getById(id), command: context.command, context: context.auditContext }));
}

export function criarRegistroFinanceiro(payload, auditOptions = {}) {
  return executeFinanceiroCommand("CriarRegistroFinanceiro", "create", "", auditOptions, () => financeiroService.create(payload), async (created, context) => auditoriaService.appendEntityEvent({ entity: "Financeiro", action: "create", before: null, after: await financeiroService.getById(created.id), command: context.command, context: context.auditContext }));
}

export function atualizarRegistroFinanceiro(id, payload, auditOptions = {}) { return atualizarFinanceiro("AtualizarRegistroFinanceiro", id, payload, auditOptions); }

export function arquivarRegistroFinanceiro(id, motivo = "", auditOptions = {}) {
  let before;
  return executeFinanceiroCommand("ArquivarRegistroFinanceiro", "update", id, auditOptions, async () => { before = await financeiroService.getById(id); return financeiroService.update(id, { arquivado: true, arquivado_em: new Date().toISOString(), arquivado_por: await getAvailableUserIdentifier(), motivo_arquivamento: String(motivo || "").trim() }); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Financeiro", action: "update", before, after: financeiroService.getById(id), command: context.command, context: context.auditContext }));
}
export function restaurarRegistroFinanceiro(id, auditOptions = {}) { let before; return executeFinanceiroCommand("RestaurarRegistroFinanceiro", "update", id, auditOptions, async () => { before = await financeiroService.getById(id); return financeiroService.update(id, { arquivado: false, arquivado_em: "", arquivado_por: "", motivo_arquivamento: "" }); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Financeiro", action: "update", before, after: financeiroService.getById(id), command: context.command, context: context.auditContext })); }

const CASH_LEDGER_MARKER = "[CAIXA_BAIXA_SEPARADA]";

function cashMovementPayload(original, dataPagamento, { reversal = false } = {}) {
  const originalMovement = original.tipo_movimento === "saida" ? "saida" : "entrada";
  const movement = reversal ? (originalMovement === "saida" ? "entrada" : "saida") : originalMovement;
  const action = reversal ? "ESTORNO" : (movement === "entrada" ? "RECEBIMENTO" : "PAGAMENTO");
  return {
    registro_financeiro: `${action} | ${original.id} | ${Date.now()}`,
    tipo_movimento: movement,
    natureza: movement === "entrada" ? "entrada_avulsa" : "saida_avulsa",
    origem_lancamento: original.origem_lancamento || "manual",
    projeto_id: original.projeto_id || "",
    ciclo_mensal_id: original.ciclo_mensal_id || "",
    cliente_id: original.cliente_id || "",
    contrato_id: original.contrato_id || "",
    categoria: original.categoria || (reversal ? "Estorno" : (movement === "entrada" ? "Recebimento" : "Pagamento")),
    favorecido: original.favorecido || "",
    descricao: `${action} de ${original.registro_financeiro || original.id}`,
    data_pagamento: dataPagamento,
    data_vencimento: dataPagamento,
    dias_para_vencer: 0,
    observacoes: reversal
      ? `Movimento de caixa de estorno vinculado ao lançamento ${original.id}.`
      : `Movimento de caixa gerado pela baixa do lançamento ${original.id}.`,
    plano: original.plano || "",
    renovacao: false,
    dre_classificacao: original.dre_classificacao || "automatico",
    saude_financeira: "em_dia",
    status_pagamento: "pago",
    total_previsto: Number(original.total_previsto || 0),
    valor_mensal: 0,
    verba_anuncio: 0,
    metodo_pagamento: original.metodo_pagamento || "",
  };
}

function reopenedFinancialState(original, dataReferencia) {
  const due = original.data_vencimento ? new Date(`${original.data_vencimento}T12:00:00`) : null;
  const ref = new Date(`${dataReferencia}T12:00:00`);
  const days = due && !Number.isNaN(due.getTime()) ? Math.ceil((due.getTime() - ref.getTime()) / 86400000) : null;
  const status = days !== null && days < 0 ? "atrasado" : "pendente";
  const health = days === null
    ? "atencao"
    : days < -15
      ? "inadimplente"
      : days < 0
        ? "atrasado"
        : days <= 5
          ? "atencao"
          : "em_dia";
  return { status, health, days };
}

export async function marcarRegistroFinanceiroComoPago(id, dataPagamento, auditOptions = {}) {
  const original = await financeiroService.getById(id);
  if (!original?.id) throw new Error("Lançamento financeiro não encontrado.");
  if (original.status_pagamento === "pago") return original;

  const isOpenAccount = ["conta_receber", "conta_pagar"].includes(original.natureza);
  if (isOpenAccount) {
    unwrapCommandResult(await criarRegistroFinanceiro(
      cashMovementPayload(original, dataPagamento),
      { ...auditOptions, causationId: original.id },
    ));
  }

  const observations = String(original.observacoes || "");
  const markedObservations = isOpenAccount && !observations.includes(CASH_LEDGER_MARKER)
    ? `${observations}${observations ? "\n" : ""}${CASH_LEDGER_MARKER}`
    : observations;
  return atualizarFinanceiro("MarcarRegistroFinanceiroComoPago", id, {
    status_pagamento: "pago",
    saude_financeira: "em_dia",
    data_pagamento: dataPagamento,
    dias_para_vencer: 0,
    observacoes: markedObservations,
  }, auditOptions);
}

export async function reabrirRegistroFinanceiro(id, dataReferencia, auditOptions = {}) {
  const original = await financeiroService.getById(id);
  if (!original?.id) throw new Error("Lançamento financeiro não encontrado.");
  if (original.status_pagamento !== "cancelado") throw new Error("Somente contas canceladas podem ser reabertas.");
  if (!["conta_receber", "conta_pagar"].includes(original.natureza)) {
    throw new Error("Somente contas a receber ou a pagar podem ser reabertas.");
  }
  const reopened = reopenedFinancialState(original, dataReferencia);
  const observations = String(original.observacoes || "");
  return atualizarFinanceiro("ReabrirRegistroFinanceiro", id, {
    status_pagamento: reopened.status,
    saude_financeira: reopened.health,
    data_pagamento: "",
    dias_para_vencer: reopened.days,
    cancelamento_reversivel: false,
    restaurado_em: new Date().toISOString(),
    observacoes: `${observations}${observations ? "\n" : ""}Conta reaberta manualmente em ${dataReferencia}.`,
  }, auditOptions);
}

export async function estornarRegistroFinanceiro(originalInput, dataEstorno, auditOptions = {}) {
  if (!originalInput?.id) throw new Error("Lançamento original não encontrado.");
  const original = await financeiroService.getById(originalInput.id);
  if (!original?.id) throw new Error("Lançamento original não encontrado.");
  if (original.status_pagamento !== "pago") throw new Error("Somente lançamentos baixados podem ser estornados.");
  if (!['conta_receber', 'conta_pagar'].includes(original.natureza)) {
    throw new Error("O estorno deve ser feito a partir de uma conta a receber ou conta a pagar baixada.");
  }

  const observations = String(original.observacoes || "");
  if (!observations.includes(CASH_LEDGER_MARKER)) {
    const historicDate = original.data_pagamento || dataEstorno;
    unwrapCommandResult(await criarRegistroFinanceiro(
      cashMovementPayload(original, historicDate),
      { ...auditOptions, causationId: original.id },
    ));
  }

  unwrapCommandResult(await criarRegistroFinanceiro(
    cashMovementPayload(original, dataEstorno, { reversal: true }),
    { ...auditOptions, causationId: original.id },
  ));

  const reopened = reopenedFinancialState(original, dataEstorno);
  const updatedObservations = `${observations}${observations ? "\n" : ""}${CASH_LEDGER_MARKER}\nEstorno registrado em ${dataEstorno}; conta reaberta para nova baixa.`;
  return atualizarFinanceiro("EstornarRegistroFinanceiro", original.id, {
    status_pagamento: reopened.status,
    saude_financeira: reopened.health,
    data_pagamento: "",
    dias_para_vencer: reopened.days,
    observacoes: updatedObservations,
  }, auditOptions);
}
