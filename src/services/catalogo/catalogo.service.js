import { createBase44ServiceError } from "@/services/core/service-error";
import { authorizedDataService } from "@/services/access/access.service";

async function executeCatalogoWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "Catalogo",
      operation,
    });
  }
}

export const catalogoService = {
  getById(id) { return executeCatalogoWrite("get", () => authorizedDataService.getRecord("Catalogo", id)); },
  create(payload) {
    return executeCatalogoWrite("create", () => authorizedDataService.command("Catalogo", "create", { data: payload }));
  },

  update(id, payload) {
    return executeCatalogoWrite("update", () => authorizedDataService.command("Catalogo", payload?.arquivado === true ? "archive" : payload?.arquivado === false ? "restore" : "update", { id, data: payload, reason: payload?.motivo_arquivamento }));
  },

  hardDelete(id) {
    return executeCatalogoWrite("delete", () => authorizedDataService.command("Catalogo", "delete", { id }));
  },
};
