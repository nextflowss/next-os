import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext } from "@/services/auditoria/auditoria.service";
import { authorizedDataService } from "@/services/access/access.service";

export async function salvarDivisaoFinanceira(payload, id = "") {
  const action = id ? "update" : "create";
  const context = {
    command: "SalvarSimulacaoDivisao",
    entity: "SimulacaoDivisao",
    operation: action,
    recordId: id,
    auditContext: createAuditContext({}),
  };
  return executeAuditedEntityCommand(
    context,
    () => authorizedDataService.command("SimulacaoDivisao", action, { id, data: payload }),
    async (saved, audit) => auditoriaService.appendEntityEvent({
      entity: "SimulacaoDivisao",
      action, before: id ? await authorizedDataService.getRecord("SimulacaoDivisao", id) : null,
      after: saved, command: audit.command, context: audit.auditContext,
    }),
  );
}

export async function lancarDivisaoFinanceira(id) {
  if (!id) throw new Error("Salve a simulação antes de lançar despesas.");
  return authorizedDataService.commitFinancialSplit(id);
}
