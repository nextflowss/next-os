import { authorizedDataService } from "@/services/access/access.service";
import { createBase44ServiceError } from "@/services/core/service-error";

async function executeConversaIAWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "ConversaIA",
      operation,
    });
  }
}

export const conversaIAService = {
  getById(id) {
    return authorizedDataService.getRecord("ConversaIA", id);
  },

  async filter(filter, sort, limit) {
    const relationField = ["peca_conteudo_id", "ciclo_mensal_id", "cliente_id"]
      .find((field) => String(filter?.[field] || "").trim());
    const records = relationField
      ? await authorizedDataService.listRelatedRecords("ConversaIA", relationField, filter[relationField], sort)
      : await authorizedDataService.listResource("ConversaIA", sort);
    return records
      .filter((record) => Object.entries(filter || {}).every(([key, value]) => record?.[key] === value))
      .slice(0, Math.min(Number(limit) || 500, 500));
  },

  create(payload) {
    return executeConversaIAWrite("create", () => authorizedDataService.command("ConversaIA", "create", { data: payload }));
  },

  update(id, payload) {
    return executeConversaIAWrite("update", () => authorizedDataService.command("ConversaIA", "update", { id, data: payload }));
  },
};
