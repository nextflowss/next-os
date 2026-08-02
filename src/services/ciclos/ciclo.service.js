import { createBase44ServiceError } from "@/services/core/service-error";
import { authorizedDataService } from "@/services/access/access.service";

async function executeCicloWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "CicloMensal",
      operation,
    });
  }
}

export const cicloService = {
  getById(id) { return executeCicloWrite("get", () => authorizedDataService.getRecord("CicloMensal", id)); },
  create(payload) {
    return executeCicloWrite("create", () => authorizedDataService.command("CicloMensal", "create", { data: payload }));
  },

  update(id, payload) {
    return executeCicloWrite("update", () => authorizedDataService.command("CicloMensal", payload?.arquivado === true ? "archive" : payload?.arquivado === false ? "restore" : "update", { id, data: payload, reason: payload?.motivo_arquivamento }));
  },

  hardDelete(id) {
    return executeCicloWrite("delete", () => authorizedDataService.command("CicloMensal", "delete", { id }));
  },
};
