import { base44 } from "@/api/base44Client";
import { createBase44ServiceError } from "@/services/core/service-error";
import { authorizedDataService } from "@/services/access/access.service";
import { assertCurrentPermission, hasNextOSAccessSession } from "@/security/access-session";

async function executePecaWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "PecaConteudo",
      operation,
    });
  }
}

export const pecaService = {
  getById(id) { return executePecaWrite("get", () => hasNextOSAccessSession() ? authorizedDataService.getRecord("PecaConteudo", id) : base44.entities.PecaConteudo.get(id)); },
  create(payload) {
    return executePecaWrite("create", () => hasNextOSAccessSession() ? authorizedDataService.command("PecaConteudo", "create", { data: payload }) : base44.entities.PecaConteudo.create(payload));
  },

  update(id, payload) {
    return executePecaWrite("update", () => hasNextOSAccessSession() ? authorizedDataService.command("PecaConteudo", payload?.arquivado === true ? "archive" : payload?.arquivado === false ? "restore" : "update", { id, data: payload, reason: payload?.motivo_arquivamento }) : base44.entities.PecaConteudo.update(id, payload));
  },

  hardDelete(id) {
    return executePecaWrite("delete", () => { if (hasNextOSAccessSession()) assertCurrentPermission("delete", "PecaConteudo"); return base44.entities.PecaConteudo.delete(id); });
  },
};
