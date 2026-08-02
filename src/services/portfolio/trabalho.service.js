import { createBase44ServiceError } from "@/services/core/service-error";
import { authorizedDataService } from "@/services/access/access.service";

async function executeTrabalhoWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "Trabalho",
      operation,
    });
  }
}

export const trabalhoService = {
  getById(id) {
    return authorizedDataService.getRecord("Trabalho", id);
  },

  create(payload) {
    return executeTrabalhoWrite("create", () => authorizedDataService.command("Trabalho", "create", { data: payload }));
  },

  update(id, payload) {
    return executeTrabalhoWrite("update", () => authorizedDataService.command("Trabalho", payload?.arquivado === true ? "archive" : payload?.arquivado === false ? "restore" : "update", { id, data: payload, reason: payload?.motivo_arquivamento }));
  },

  hardDelete(id) {
    return executeTrabalhoWrite("delete", () => authorizedDataService.command("Trabalho", "delete", { id }));
  },
};
