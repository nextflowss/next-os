import { base44 } from "@/api/base44Client";
import { createBase44ServiceError } from "@/services/core/service-error";
import { authorizedDataService } from "@/services/access/access.service";
import { assertCurrentPermission, hasNextOSAccessSession } from "@/security/access-session";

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
  getById(id) { return executeContratoWrite("get", () => hasNextOSAccessSession() ? authorizedDataService.getRecord("Contrato", id) : base44.entities.Contrato.get(id)); },
  create(payload) {
    return executeContratoWrite("create", () => hasNextOSAccessSession() ? authorizedDataService.command("Contrato", "create", { data: payload }) : base44.entities.Contrato.create(payload));
  },

  update(id, payload) {
    return executeContratoWrite("update", () => hasNextOSAccessSession() ? authorizedDataService.command("Contrato", payload?.arquivado === true ? "archive" : payload?.arquivado === false ? "restore" : "update", { id, data: payload, reason: payload?.motivo_arquivamento }) : base44.entities.Contrato.update(id, payload));
  },

  hardDelete(id) {
    return executeContratoWrite("delete", () => { if (hasNextOSAccessSession()) assertCurrentPermission("delete", "Contrato"); return base44.entities.Contrato.delete(id); });
  },
};
