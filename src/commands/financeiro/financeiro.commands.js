import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext } from "@/services/auditoria/auditoria.service";
import { financeiroService } from "@/services/financeiro/financeiro.service";
import { unwrapCommandResult, commandSuccess } from "@/services/core/command-result";
import { appParams } from "@/lib/app-params";
import { authorizedDataService } from "@/services/access/access.service";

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

const FINANCIAL_MODAL_CREATE_FIELDS = new Set([
  "registro_financeiro", "total_previsto", "data_vencimento", "categoria",
  "dre_classificacao", "cliente_id", "favorecido", "contrato_id", "projeto_id",
  "responsavel_id", "responsavel_nome_snapshot", "observacoes",
]);
const FINANCIAL_MODAL_OPEN_MANUAL_FIELDS = new Set(FINANCIAL_MODAL_CREATE_FIELDS);
const FINANCIAL_MODAL_OPEN_GENERATED_FIELDS = new Set([
  "data_vencimento", "categoria", "dre_classificacao", "responsavel_id", "responsavel_nome_snapshot", "observacoes",
]);
const FINANCIAL_MODAL_CLOSED_FIELDS = new Set([
  "categoria", "dre_classificacao", "responsavel_id", "responsavel_nome_snapshot", "observacoes",
]);

function pickFinancialFields(payload, allowedFields) {
  return Object.fromEntries(
    Object.entries(payload || {}).filter(([field, value]) => allowedFields.has(field) && value !== undefined),
  );
}

export function sanitizeFinancialModalUpdate(current, payload = {}) {
  if (!current?.id) throw new Error("Lançamento financeiro não encontrado.");
  const status = String(current.status_pagamento || "pendente");
  const isClosed = ["pago", "cancelado"].includes(status);
  const isSettled = status === "parcial" || Number(current.total_baixado || 0) > 0.009;
  const isGenerated = String(current.origem_lancamento || "manual") !== "manual";
  const allowedFields = isClosed
    ? FINANCIAL_MODAL_CLOSED_FIELDS
    : (isGenerated || isSettled)
      ? FINANCIAL_MODAL_OPEN_GENERATED_FIELDS
      : FINANCIAL_MODAL_OPEN_MANUAL_FIELDS;

  const protectedChanges = Object.entries(payload || {}).filter(([field, value]) => (
    !allowedFields.has(field)
    && value !== undefined
    && JSON.stringify(value) !== JSON.stringify(current[field])
  ));
  if (protectedChanges.length) {
    throw new Error("Este lançamento possui campos protegidos. Use as ações próprias do Financeiro para alterar status, origem ou vínculos estruturais.");
  }
  return pickFinancialFields(payload, allowedFields);
}

export async function atualizarDetalhesRegistroFinanceiro(id, payload, auditOptions = {}) {
  const current = await financeiroService.getById(id);
  const safePayload = sanitizeFinancialModalUpdate(current, payload);
  return atualizarFinanceiro("AtualizarDetalhesRegistroFinanceiro", id, safePayload, auditOptions);
}

export function criarContaManualFinanceira(view, payload, auditOptions = {}) {
  if (!["receber", "pagar"].includes(view)) throw new Error("Tipo de conta manual inválido.");
  const safePayload = pickFinancialFields(payload, FINANCIAL_MODAL_CREATE_FIELDS);
  const isPayable = view === "pagar";
  return criarRegistroFinanceiro({
    ...safePayload,
    tipo_movimento: isPayable ? "saida" : "entrada",
    natureza: isPayable ? "conta_pagar" : "conta_receber",
    origem_lancamento: "manual",
    status_pagamento: "pendente",
    saude_financeira: "em_dia",
  }, auditOptions);
}

export function arquivarRegistroFinanceiro(id, motivo = "", auditOptions = {}) {
  let before;
  return executeFinanceiroCommand("ArquivarRegistroFinanceiro", "update", id, auditOptions, async () => {
    before = await financeiroService.getById(id);
    return financeiroService.archive(id, String(motivo || "").trim());
  }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Financeiro", action: "update", before, after: financeiroService.getById(id), command: context.command, context: context.auditContext }));
}
export function restaurarRegistroFinanceiro(id, auditOptions = {}) {
  let before;
  return executeFinanceiroCommand("RestaurarRegistroFinanceiro", "update", id, auditOptions, async () => {
    before = await financeiroService.getById(id);
    return financeiroService.restore(id);
  }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Financeiro", action: "update", before, after: financeiroService.getById(id), command: context.command, context: context.auditContext }));
}

const CASH_LEDGER_MARKER = "[CAIXA_BAIXA_SEPARADA]";

function roundMoney(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

function settlementId() {
  return globalThis.crypto?.randomUUID?.() || `baixa-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function daysToReference(original, dataReferencia) {
  const due = original.data_vencimento ? new Date(`${original.data_vencimento}T12:00:00`) : null;
  const ref = new Date(`${dataReferencia}T12:00:00`);
  return due && !Number.isNaN(due.getTime()) && !Number.isNaN(ref.getTime())
    ? Math.ceil((due.getTime() - ref.getTime()) / 86400000)
    : null;
}

function financialHealthForOpenBalance(days) {
  if (days === null) return "atencao";
  if (days < -15) return "inadimplente";
  if (days < 0) return "atrasado";
  if (days <= 5) return "atencao";
  return "em_dia";
}

export function financialSettlementState(original, totalBaixado, dataReferencia) {
  const total = roundMoney(original.total_previsto);
  const settled = Math.min(total, Math.max(0, roundMoney(totalBaixado)));
  const balance = Math.max(0, roundMoney(total - settled));
  const days = daysToReference(original, dataReferencia);
  const status = balance <= 0.009
    ? "pago"
    : settled > 0.009
      ? "parcial"
      : days !== null && days < 0
        ? "atrasado"
        : "pendente";
  return {
    total,
    settled,
    balance,
    days: status === "pago" ? 0 : days,
    status,
    health: status === "pago" ? "em_dia" : financialHealthForOpenBalance(days),
  };
}

function activeSettlementSummary(movements = []) {
  const reversed = new Set(
    movements
      .filter((item) => item.baixa_tipo === "estorno" && item.baixa_estorno_de_id)
      .map((item) => String(item.baixa_estorno_de_id)),
  );
  const active = movements.filter((item) => (
    ["parcial", "total"].includes(String(item.baixa_tipo || ""))
    && !reversed.has(String(item.id || ""))
    && item.arquivado !== true
  ));
  return {
    active,
    total: roundMoney(active.reduce((sum, item) => sum + Number(item.total_previsto || 0), 0)),
  };
}

/** @param {any} original
 * @param {string} dataPagamento
 * @param {{amount?:number, reversal?:boolean, baixaId?:string, metodoPagamento?:string, observacao?:string, comprovanteUrl?:string, reversalOf?:string, baixaTipo?:string}} [options] */
function cashMovementPayload(original, dataPagamento, {
  amount,
  reversal = false,
  baixaId = "",
  metodoPagamento = "",
  observacao = "",
  comprovanteUrl = "",
  reversalOf = "",
  baixaTipo = "",
} = {}) {
  const originalMovement = original.tipo_movimento === "saida" ? "saida" : "entrada";
  const movement = reversal ? (originalMovement === "saida" ? "entrada" : "saida") : originalMovement;
  const action = reversal ? "ESTORNO" : (movement === "entrada" ? "RECEBIMENTO" : "PAGAMENTO");
  const safeAmount = roundMoney(amount);
  const note = String(observacao || "").trim();
  return {
    registro_financeiro: `${action} | ${original.id} | ${baixaId || Date.now()}`,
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
    observacoes: `${reversal ? "Estorno" : "Baixa"} de ${formatCurrencyValue(safeAmount)} vinculada ao lançamento ${original.id}.${note ? ` ${note}` : ""}`,
    plano: original.plano || "",
    renovacao: false,
    dre_classificacao: original.dre_classificacao || "automatico",
    saude_financeira: "em_dia",
    status_pagamento: "pago",
    financeiro_origem_id: original.id,
    baixa_id: baixaId,
    baixa_tipo: reversal ? "estorno" : baixaTipo,
    baixa_estorno_de_id: reversalOf || "",
    total_previsto: safeAmount,
    valor_mensal: 0,
    verba_anuncio: 0,
    metodo_pagamento: metodoPagamento || "",
    comprovante_url: comprovanteUrl || "",
    chave_idempotencia: `financeiro:baixa:${original.id}:${baixaId}:${reversal ? "estorno" : "movimento"}`,
  };
}

function formatCurrencyValue(value) {
  return Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export async function listarBaixasFinanceiras(id) {
  if (!id) return [];
  return financeiroService.listByOrigin(id);
}

/** @param {string} id
 * @param {{valor?:number, dataPagamento?:string, metodoPagamento?:string, observacao?:string, comprovanteUrl?:string, baixaId?:string}} [payment]
 * @param {any} [auditOptions] */
export async function registrarBaixaFinanceira(id, {
  valor,
  dataPagamento,
  metodoPagamento = "",
  observacao = "",
  comprovanteUrl = "",
  baixaId = "",
} = {}, auditOptions = {}) {
  if (appParams.nativeSession === true) {
    if (!baixaId) throw new Error("Informe a referência estável da baixa.");
    const result = await authorizedDataService.settleFinancial({ id, empresaId: auditOptions.empresaId || "", commandId: baixaId,
      data: { valor, data_pagamento: dataPagamento, metodo_pagamento: metodoPagamento, observacao, comprovante_url: comprovanteUrl } });
    return { ...commandSuccess(result.record), meta: { audit_status: "recorded_by_backend", operation_committed: true } };
  }
  const original = await financeiroService.getById(id);
  if (!original?.id) throw new Error("Lançamento financeiro não encontrado.");
  if (!["conta_receber", "conta_pagar"].includes(String(original.natureza || ""))) {
    throw new Error("A baixa parcial só pode ser registrada em contas a receber ou a pagar.");
  }
  if (["pago", "cancelado"].includes(String(original.status_pagamento || ""))) {
    throw new Error(original.status_pagamento === "pago" ? "Esta conta já está totalmente baixada." : "Reabra a conta antes de registrar uma baixa.");
  }

  const operationId = String(baixaId || settlementId());
  const beforeMovements = await financeiroService.listByOrigin(original.id);
  const beforeSummary = activeSettlementSummary(beforeMovements);
  const currentState = financialSettlementState(original, beforeSummary.total, dataPagamento);
  const amount = roundMoney(valor);
  if (amount <= 0) throw new Error("Informe um valor de baixa maior que zero.");
  if (amount - currentState.balance > 0.009) {
    throw new Error(`O valor informado ultrapassa o saldo em aberto de ${formatCurrencyValue(currentState.balance)}.`);
  }

  const existingMovement = beforeMovements.find((item) => (
    item.baixa_id === operationId && ["parcial", "total"].includes(String(item.baixa_tipo || ""))
  ));
  if (!existingMovement) {
    const movementType = Math.abs(amount - currentState.balance) <= 0.009 ? "total" : "parcial";
    unwrapCommandResult(await criarRegistroFinanceiro(
      cashMovementPayload(original, dataPagamento, {
        amount,
        baixaId: operationId,
        metodoPagamento,
        observacao,
        comprovanteUrl,
        baixaTipo: movementType,
      }),
      { ...auditOptions, causationId: original.id },
    ));
  }

  const afterMovements = await financeiroService.listByOrigin(original.id);
  const afterSummary = activeSettlementSummary(afterMovements);
  const state = financialSettlementState(original, afterSummary.total, dataPagamento);
  const observations = String(original.observacoes || "");
  const markedObservations = observations.includes(CASH_LEDGER_MARKER)
    ? observations
    : `${observations}${observations ? "\n" : ""}${CASH_LEDGER_MARKER}`;

  return atualizarFinanceiro("RegistrarBaixaFinanceira", original.id, {
    status_pagamento: state.status,
    saude_financeira: state.health,
    total_baixado: state.settled,
    saldo_aberto: state.balance,
    ultima_baixa_em: new Date().toISOString(),
    data_pagamento: state.status === "pago" ? dataPagamento : "",
    dias_para_vencer: state.days,
    observacoes: markedObservations,
  }, auditOptions);
}

export async function marcarRegistroFinanceiroComoPago(id, dataPagamento, auditOptions = {}) {
  const original = await financeiroService.getById(id);
  if (!original?.id) throw new Error("Lançamento financeiro não encontrado.");
  const movements = await financeiroService.listByOrigin(original.id);
  const summary = activeSettlementSummary(movements);
  const state = financialSettlementState(original, summary.total, dataPagamento);
  if (state.status === "pago") return original;
  return registrarBaixaFinanceira(id, {
    valor: state.balance,
    dataPagamento,
    metodoPagamento: original.metodo_pagamento || "",
  }, auditOptions);
}

export async function reabrirRegistroFinanceiro(id, dataReferencia, auditOptions = {}) {
  const original = await financeiroService.getById(id);
  if (!original?.id) throw new Error("Lançamento financeiro não encontrado.");
  if (original.status_pagamento !== "cancelado") throw new Error("Somente contas canceladas podem ser reabertas.");
  if (!["conta_receber", "conta_pagar"].includes(original.natureza)) {
    throw new Error("Somente contas a receber ou a pagar podem ser reabertas.");
  }
  const movements = await financeiroService.listByOrigin(original.id);
  const summary = activeSettlementSummary(movements);
  const state = financialSettlementState(original, summary.total, dataReferencia);
  const observations = String(original.observacoes || "");
  return atualizarFinanceiro("ReabrirRegistroFinanceiro", id, {
    status_pagamento: state.status,
    saude_financeira: state.health,
    total_baixado: state.settled,
    saldo_aberto: state.balance,
    data_pagamento: state.status === "pago" ? original.data_pagamento : "",
    dias_para_vencer: state.days,
    cancelamento_reversivel: false,
    restaurado_em: new Date().toISOString(),
    observacoes: `${observations}${observations ? "\n" : ""}Conta reaberta manualmente em ${dataReferencia}.`,
  }, auditOptions);
}

export async function estornarBaixaFinanceira(contaId, movimentoId, dataEstorno, auditOptions = {}) {
  if (appParams.nativeSession === true) {
    if (!auditOptions.nativeCommandId) throw new Error("Informe a referência estável do estorno.");
    const result = await authorizedDataService.reverseFinancial({ id: contaId, empresaId: auditOptions.empresaId || "",
      commandId: auditOptions.nativeCommandId, movementId: movimentoId, date: dataEstorno });
    return { ...commandSuccess(result.record), meta: { audit_status: "recorded_by_backend", operation_committed: true } };
  }
  const original = await financeiroService.getById(contaId);
  if (!original?.id) throw new Error("Conta financeira não encontrada.");
  const movements = await financeiroService.listByOrigin(original.id);
  const movement = movements.find((item) => String(item.id) === String(movimentoId));
  if (!movement || !["parcial", "total"].includes(String(movement.baixa_tipo || ""))) {
    throw new Error("Baixa financeira não encontrada.");
  }
  if (movements.some((item) => item.baixa_tipo === "estorno" && String(item.baixa_estorno_de_id || "") === String(movement.id))) {
    throw new Error("Esta baixa já foi estornada.");
  }

  const reversalId = settlementId();
  unwrapCommandResult(await criarRegistroFinanceiro(
    cashMovementPayload(original, dataEstorno, {
      amount: Number(movement.total_previsto || 0),
      reversal: true,
      baixaId: reversalId,
      metodoPagamento: movement.metodo_pagamento || "",
      observacao: `Estorno da baixa de ${formatCurrencyValue(movement.total_previsto)}.`,
      reversalOf: movement.id,
    }),
    { ...auditOptions, causationId: original.id },
  ));

  const refreshed = await financeiroService.listByOrigin(original.id);
  const summary = activeSettlementSummary(refreshed);
  const state = financialSettlementState(original, summary.total, dataEstorno);
  const observations = String(original.observacoes || "");
  return atualizarFinanceiro("EstornarBaixaFinanceira", original.id, {
    status_pagamento: state.status,
    saude_financeira: state.health,
    total_baixado: state.settled,
    saldo_aberto: state.balance,
    data_pagamento: state.status === "pago" ? original.data_pagamento : "",
    dias_para_vencer: state.days,
    observacoes: `${observations}${observations ? "\n" : ""}Estorno de baixa registrado em ${dataEstorno}.`,
  }, auditOptions);
}

export async function estornarRegistroFinanceiro(originalInput, dataEstorno, auditOptions = {}) {
  if (appParams.nativeSession === true) throw new Error("Selecione uma baixa individual reconciliada no histórico; não é permitido fabricar movimento legado.");
  if (!originalInput?.id) throw new Error("Lançamento original não encontrado.");
  const original = await financeiroService.getById(originalInput.id);
  if (!original?.id) throw new Error("Lançamento original não encontrado.");
  if (!["conta_receber", "conta_pagar"].includes(String(original.natureza || ""))) {
    throw new Error("O estorno deve ser feito a partir de uma conta a receber ou conta a pagar.");
  }

  const movements = await financeiroService.listByOrigin(original.id);
  const summary = activeSettlementSummary(movements);
  if (!summary.active.length && original.status_pagamento === "pago") {
    const legacyId = settlementId();
    const historicDate = original.data_pagamento || dataEstorno;
    const legacyMovement = unwrapCommandResult(await criarRegistroFinanceiro(
      cashMovementPayload(original, historicDate, {
        amount: Number(original.total_previsto || 0),
        baixaId: legacyId,
        metodoPagamento: original.metodo_pagamento || "",
        baixaTipo: "total",
      }),
      { ...auditOptions, causationId: original.id },
    ));
    return estornarBaixaFinanceira(original.id, legacyMovement.id, dataEstorno, auditOptions);
  }
  if (summary.active.length !== 1) {
    throw new Error("Esta conta possui mais de uma baixa. Abra o histórico e escolha qual baixa deseja estornar.");
  }
  return estornarBaixaFinanceira(original.id, summary.active[0].id, dataEstorno, auditOptions);
}
