import { base44 } from "@/api/base44Client";
import { createBase44ServiceError } from "@/services/core/service-error";
import { authorizedDataService } from "@/services/access/access.service";
import { assertCurrentPermission, hasNextOSAccessSession } from "@/security/access-session";

async function executeFinanceiroWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "Financeiro",
      operation,
    });
  }
}

export const financeiroService = {
  getById(id) { return executeFinanceiroWrite("get", () => hasNextOSAccessSession() ? authorizedDataService.getRecord("Financeiro", id) : base44.entities.Financeiro.get(id)); },
  create(payload) {
    return executeFinanceiroWrite("create", () => hasNextOSAccessSession() ? authorizedDataService.command("Financeiro", "create", { data: payload }) : base44.entities.Financeiro.create(payload));
  },

  update(id, payload) {
    return executeFinanceiroWrite("update", () => hasNextOSAccessSession() ? authorizedDataService.command("Financeiro", payload?.arquivado === true ? "archive" : payload?.arquivado === false ? "restore" : "update", { id, data: payload, reason: payload?.motivo_arquivamento }) : base44.entities.Financeiro.update(id, payload));
  },

  hardDelete(id) {
    return executeFinanceiroWrite("delete", () => { if (hasNextOSAccessSession()) assertCurrentPermission("delete", "Financeiro"); return base44.entities.Financeiro.delete(id); });
  },
};
