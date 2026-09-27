import { createBase44ServiceError } from "@/services/core/service-error";
import { authorizedDataService } from "@/services/access/access.service";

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
  getById(id) { return executeFinanceiroWrite("get", () => authorizedDataService.getRecord("Financeiro", id)); },
  create(payload) {
    return executeFinanceiroWrite("create", () => authorizedDataService.command("Financeiro", "create", { data: payload }));
  },

  update(id, payload) {
    return executeFinanceiroWrite("update", () => authorizedDataService.command("Financeiro", "update", { id, data: payload }));
  },

  archive(id, motivo = "") {
    return executeFinanceiroWrite("archive", () => authorizedDataService.command("Financeiro", "archive", { id, reason: motivo }));
  },

  restore(id) {
    return executeFinanceiroWrite("restore", () => authorizedDataService.command("Financeiro", "restore", { id }));
  },

  hardDelete(id) {
    return executeFinanceiroWrite("delete", () => authorizedDataService.command("Financeiro", "delete", { id }));
  },
};
