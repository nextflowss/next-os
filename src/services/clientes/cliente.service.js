import { base44 } from "@/api/base44Client";
import { createBase44ServiceError } from "@/services/core/service-error";
import { authorizedDataService } from "@/services/access/access.service";
import { assertCurrentPermission, hasNextOSAccessSession } from "@/security/access-session";

async function executeClienteWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "Cliente",
      operation,
    });
  }
}

export const clienteService = {
  getById(id) { return executeClienteWrite("get", () => hasNextOSAccessSession() ? authorizedDataService.getRecord("Cliente", id) : base44.entities.Cliente.get(id)); },
  create(payload) {
    return executeClienteWrite("create", () => hasNextOSAccessSession() ? authorizedDataService.command("Cliente", "create", { data: payload }) : base44.entities.Cliente.create(payload));
  },

  update(id, payload) {
    return executeClienteWrite("update", () => hasNextOSAccessSession() ? authorizedDataService.command("Cliente", payload?.arquivado === true ? "archive" : payload?.arquivado === false ? "restore" : "update", { id, data: payload, reason: payload?.motivo_arquivamento }) : base44.entities.Cliente.update(id, payload));
  },

  hardDelete(id) {
    return executeClienteWrite("delete", () => { if (hasNextOSAccessSession()) assertCurrentPermission("delete", "Cliente"); return base44.entities.Cliente.delete(id); });
  },
};
