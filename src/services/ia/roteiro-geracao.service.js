import { authorizedDataService } from "@/services/access/access.service";
import { createBase44ServiceError } from "@/services/core/service-error";
import scheduleRoteiroRead from "@/services/ia/roteiro-read-scheduler";

async function executeRoteiroGeracaoWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "RoteiroGeracao",
      operation,
    });
  }
}

export const roteiroGeracaoService = {
  getById(id) {
    return scheduleRoteiroRead(["generation", id], () => authorizedDataService.getRecord("RoteiroGeracao", id));
  },

  listByConversation(conversaId) {
    return scheduleRoteiroRead(["generation-by-conversation", conversaId], () => authorizedDataService.listRelatedRecords("RoteiroGeracao", "conversa_id", conversaId, "numero_geracao"));
  },

  listByCycle(cicloId) {
    return scheduleRoteiroRead(["cycle-generations", cicloId], () =>
      authorizedDataService.listRelatedRecords("RoteiroGeracao", "ciclo_mensal_id", cicloId, "numero_geracao"));
  },

  create(payload) {
    return executeRoteiroGeracaoWrite("create", () => authorizedDataService.command("RoteiroGeracao", "create", { data: payload }));
  },

  update(id, payload) {
    return executeRoteiroGeracaoWrite("update", () => authorizedDataService.command("RoteiroGeracao", "update", { id, data: payload }));
  },
};