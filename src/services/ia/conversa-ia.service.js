import { authorizedDataService } from "@/services/access/access.service";
import { createBase44ServiceError } from "@/services/core/service-error";
import scheduleRoteiroRead from "@/services/ia/roteiro-read-scheduler";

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
    return scheduleRoteiroRead(["conversation", id], () => authorizedDataService.getRecord("ConversaIA", id));
  },

  async filter(filter, sort, limit) {
    const relationField = ["peca_conteudo_id", "ciclo_mensal_id", "cliente_id"]
      .find((field) => String(filter?.[field] || "").trim());
    const records = relationField
      ? await scheduleRoteiroRead(["conversations-related", relationField, filter[relationField], sort], () => authorizedDataService.listRelatedRecords("ConversaIA", relationField, filter[relationField], sort))
      : await scheduleRoteiroRead(["conversations", sort], () => authorizedDataService.listResource("ConversaIA", sort));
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
