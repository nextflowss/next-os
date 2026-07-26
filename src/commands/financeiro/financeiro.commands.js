import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext } from "@/services/auditoria/auditoria.service";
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

export function excluirRegistroFinanceiro(id, auditOptions = {}) {
  let before;
  return executeFinanceiroCommand("ExcluirRegistroFinanceiro", "delete", id, auditOptions, async () => { before = await financeiroService.getById(id); return financeiroService.delete(id); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Financeiro", action: "delete", before, after: null, command: context.command, context: context.auditContext }));
}

export function marcarRegistroFinanceiroComoPago(id, dataPagamento, auditOptions = {}) {
  return atualizarFinanceiro("MarcarRegistroFinanceiroComoPago", id, { status_pagamento: "pago", saude_financeira: "em_dia", data_pagamento: dataPagamento, dias_para_vencer: 0 }, auditOptions);
}
