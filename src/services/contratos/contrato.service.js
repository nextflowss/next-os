import { createBase44ServiceError } from "@/services/core/service-error";
import { authorizedDataService } from "@/services/access/access.service";

async function executeContratoWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "Contrato",
      operation,
    });
  }
}

export const contratoService = {
  getById(id) { return executeContratoWrite("get", () => authorizedDataService.getRecord("Contrato", id)); },
  create(payload) {
    return executeContratoWrite("create", () => authorizedDataService.command("Contrato", "create", { data: payload }));
  },

  update(id, payload) {
    return executeContratoWrite("update", () => authorizedDataService.command("Contrato", payload?.arquivado === true ? "archive" : payload?.arquivado === false ? "restore" : "update", { id, data: payload, reason: payload?.motivo_arquivamento }));
  },

  hardDelete(id) {
    return executeContratoWrite("delete", () => authorizedDataService.command("Contrato", "delete", { id }));
  },
};
