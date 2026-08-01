import { base44 } from "@/api/base44Client";
import { createBase44ServiceError } from "@/services/core/service-error";
import { authorizedDataService } from "@/services/access/access.service";
import { assertCurrentPermission, hasNextOSAccessSession } from "@/security/access-session";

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
  getById(id) { return executeCatalogoWrite("get", () => hasNextOSAccessSession() ? authorizedDataService.getRecord("Catalogo", id) : base44.entities.Catalogo.get(id)); },
  create(payload) {
    return executeCatalogoWrite("create", () => hasNextOSAccessSession() ? authorizedDataService.command("Catalogo", "create", { data: payload }) : base44.entities.Catalogo.create(payload));
  },

  update(id, payload) {
    return executeCatalogoWrite("update", () => hasNextOSAccessSession() ? authorizedDataService.command("Catalogo", payload?.arquivado === true ? "archive" : payload?.arquivado === false ? "restore" : "update", { id, data: payload, reason: payload?.motivo_arquivamento }) : base44.entities.Catalogo.update(id, payload));
  },

  hardDelete(id) {
    return executeCatalogoWrite("delete", () => { if (hasNextOSAccessSession()) assertCurrentPermission("delete", "Catalogo"); return base44.entities.Catalogo.delete(id); });
  },
};
