import { createBase44ServiceError } from "@/services/core/service-error";
import { authorizedDataService } from "@/services/access/access.service";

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
  getById(id) { return executeClienteWrite("get", () => authorizedDataService.getRecord("Cliente", id)); },
  create(payload, commandId = undefined) {
    return executeClienteWrite("create", () => authorizedDataService.command("Cliente", "create", { data: payload, commandId }));
  },

  update(id, payload, commandId = undefined, expectedRevision = undefined) {
    return executeClienteWrite("update", () => authorizedDataService.command("Cliente", payload?.arquivado === true ? "archive" : payload?.arquivado === false ? "restore" : "update", { id, data: payload, reason: payload?.motivo_arquivamento, commandId, expectedRevision }));
  },

  listNativeArchived(scope) {
    return executeClienteWrite("list", () => authorizedDataService.listNativeArchivedClients(scope));
  },

  archiveNative(intent) {
    return executeClienteWrite("archive", () => authorizedDataService.archiveNativeClient(intent));
  },

  restoreNative(intent) {
    return executeClienteWrite("restore", () => authorizedDataService.restoreNativeClient(intent));
  },

  hardDelete(id) {
    return executeClienteWrite("delete", () => authorizedDataService.command("Cliente", "delete", { id }));
  },
};
