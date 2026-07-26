import { base44 } from "@/api/base44Client";
import { createBase44ServiceError } from "@/services/core/service-error";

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
  getById(id) { return executeFinanceiroWrite("get", () => base44.entities.Financeiro.get(id)); },
  create(payload) {
    return executeFinanceiroWrite("create", () => base44.entities.Financeiro.create(payload));
  },

  update(id, payload) {
    return executeFinanceiroWrite("update", () => base44.entities.Financeiro.update(id, payload));
  },

  hardDelete(id) {
    return executeFinanceiroWrite("delete", () => base44.entities.Financeiro.delete(id));
  },
};
