import { base44 } from "@/api/base44Client";
import { createBase44ServiceError } from "@/services/core/service-error";
import { authorizedDataService } from "@/services/access/access.service";
import { assertCurrentPermission, hasNextOSAccessSession } from "@/security/access-session";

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
    return hasNextOSAccessSession() ? authorizedDataService.getRecord("Trabalho", id) : base44.entities.Trabalho.get(id);
  },

  create(payload) {
    return executeTrabalhoWrite("create", () => hasNextOSAccessSession() ? authorizedDataService.command("Trabalho", "create", { data: payload }) : base44.entities.Trabalho.create(payload));
  },

  update(id, payload) {
    return executeTrabalhoWrite("update", () => hasNextOSAccessSession() ? authorizedDataService.command("Trabalho", payload?.arquivado === true ? "archive" : payload?.arquivado === false ? "restore" : "update", { id, data: payload, reason: payload?.motivo_arquivamento }) : base44.entities.Trabalho.update(id, payload));
  },

  hardDelete(id) {
    return executeTrabalhoWrite("delete", () => { if (hasNextOSAccessSession()) assertCurrentPermission("delete", "Trabalho"); return base44.entities.Trabalho.delete(id); });
  },
};
