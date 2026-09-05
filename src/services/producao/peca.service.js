import { createBase44ServiceError } from "@/services/core/service-error";
import { authorizedDataService } from "@/services/access/access.service";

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
  getById(id) { return executePecaWrite("get", () => authorizedDataService.getRecord("PecaConteudo", id)); },
  listByCycle(cycleId) {
    return executePecaWrite("list", () => authorizedDataService.listRelatedRecords("PecaConteudo", "ciclo_mensal_id", cycleId, "ordem_da_peca"));
  },
  create(payload) {
    return executePecaWrite("create", () => authorizedDataService.command("PecaConteudo", "create", { data: payload }));
  },

  update(id, payload) {
    return executePecaWrite("update", () => authorizedDataService.command("PecaConteudo", payload?.arquivado === true ? "archive" : payload?.arquivado === false ? "restore" : "update", { id, data: payload, reason: payload?.motivo_arquivamento }));
  },

  hardDelete(id) {
    return executePecaWrite("delete", () => authorizedDataService.command("PecaConteudo", "delete", { id }));
  },
};
