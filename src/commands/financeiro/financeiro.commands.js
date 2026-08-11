import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext, getAvailableUserIdentifier } from "@/services/auditoria/auditoria.service";
import { financeiroService } from "@/services/financeiro/financeiro.service";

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

export function marcarRegistroFinanceiroComoPago(id, dataPagamento, auditOptions = {}) {
  return atualizarFinanceiro("MarcarRegistroFinanceiroComoPago", id, { status_pagamento: "pago", saude_financeira: "em_dia", data_pagamento: dataPagamento, dias_para_vencer: 0 }, auditOptions);
}

export async function estornarRegistroFinanceiro(original, dataEstorno, auditOptions = {}) {
  if (!original?.id) throw new Error("Lançamento original não encontrado.");
  if (original.status_pagamento !== "pago") throw new Error("Somente lançamentos realizados podem ser estornados.");
  const movimentoEstorno = original.tipo_movimento === "saida" ? "entrada" : "saida";
  const payload = {
    registro_financeiro: `ESTORNO | ${original.id}`,
    tipo_movimento: movimentoEstorno,
    natureza: movimentoEstorno === "entrada" ? "entrada_avulsa" : "saida_avulsa",
    origem_lancamento: original.origem_lancamento || "manual",
    projeto_id: original.projeto_id || "",
    ciclo_mensal_id: original.ciclo_mensal_id || "",
    cliente_id: original.cliente_id || "",
    contrato_id: original.contrato_id || "",
    categoria: "Estorno",
    favorecido: original.favorecido || "",
    descricao: `Estorno de ${original.registro_financeiro || original.id}`,
    data_pagamento: dataEstorno,
    data_vencimento: dataEstorno,
    dias_para_vencer: 0,
    observacoes: `Estorno vinculado ao lançamento ${original.id}. O lançamento original permanece preservado no caixa.`,
    plano: original.plano || "",
    renovacao: false,
    saude_financeira: "em_dia",
    status_pagamento: "pago",
    total_previsto: Number(original.total_previsto || 0),
    valor_mensal: 0,
    verba_anuncio: 0,
    metodo_pagamento: original.metodo_pagamento || "",
  };
  return criarRegistroFinanceiro(payload, { ...auditOptions, causationId: original.id });
}
