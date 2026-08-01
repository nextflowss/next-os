import { base44 } from "@/api/base44Client";
import { createBase44ServiceError } from "@/services/core/service-error";
import { authorizedDataService } from "@/services/access/access.service";
import { assertCurrentPermission, hasNextOSAccessSession } from "@/security/access-session";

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
  getById(id) { return executeCicloWrite("get", () => hasNextOSAccessSession() ? authorizedDataService.getRecord("CicloMensal", id) : base44.entities.CicloMensal.get(id)); },
  create(payload) {
    return executeCicloWrite("create", () => hasNextOSAccessSession() ? authorizedDataService.command("CicloMensal", "create", { data: payload }) : base44.entities.CicloMensal.create(payload));
  },

  update(id, payload) {
    return executeCicloWrite("update", () => hasNextOSAccessSession() ? authorizedDataService.command("CicloMensal", payload?.arquivado === true ? "archive" : payload?.arquivado === false ? "restore" : "update", { id, data: payload, reason: payload?.motivo_arquivamento }) : base44.entities.CicloMensal.update(id, payload));
  },

  hardDelete(id) {
    return executeCicloWrite("delete", () => { if (hasNextOSAccessSession()) assertCurrentPermission("delete", "CicloMensal"); return base44.entities.CicloMensal.delete(id); });
  },
};
