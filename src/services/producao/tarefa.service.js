import { createBase44ServiceError } from "@/services/core/service-error";
import { authorizedDataService } from "@/services/access/access.service";

async function executeTarefaWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "Tarefa",
      operation,
    });
  }
}

export const tarefaService = {
  getById(id) { return executeTarefaWrite("get", () => authorizedDataService.getRecord("Tarefa", id)); },
  listByCycle(cicloId) {
    return executeTarefaWrite("list", async () => {
      return authorizedDataService.listRelatedRecords("Tarefa", "ciclo_mensal_id", cicloId, "ordem");
    });
  },
  async getMany(ids = []) {
    const records = [];
    for (const id of [...new Set(ids)].slice(0, 50)) records.push(await this.getById(id));
    return records;
  },
  create(payload) {
    return executeTarefaWrite("create", () => authorizedDataService.command("Tarefa", "create", { data: payload }));
  },

  update(id, payload) {
    return executeTarefaWrite("update", () => authorizedDataService.command("Tarefa", payload?.arquivado === true ? "archive" : payload?.arquivado === false ? "restore" : "update", { id, data: payload, reason: payload?.motivo_arquivamento }));
  },

  hardDelete(id) {
    return executeTarefaWrite("delete", () => authorizedDataService.command("Tarefa", "delete", { id }));
  },
};
