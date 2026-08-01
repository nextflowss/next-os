import { base44 } from "@/api/base44Client";
import { createBase44ServiceError } from "@/services/core/service-error";
import { authorizedDataService } from "@/services/access/access.service";
import { assertCurrentPermission, hasNextOSAccessSession } from "@/security/access-session";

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
  getById(id) { return executeTarefaWrite("get", () => hasNextOSAccessSession() ? authorizedDataService.getRecord("Tarefa", id) : base44.entities.Tarefa.get(id)); },
  listByCycle(cicloId) {
    return executeTarefaWrite("list", async () => {
      const records = hasNextOSAccessSession()
        ? (await authorizedDataService.listResource("Tarefa", "ordem")).filter((item) => item.ciclo_mensal_id === cicloId)
        : await base44.entities.Tarefa.filter({ ciclo_mensal_id: cicloId }, "ordem", 500);
      if (records.length >= 500) {
        throw createBase44ServiceError(new Error("O conjunto de tarefas atingiu o limite seguro de leitura."), {
          entity: "Tarefa",
          operation: "list",
        });
      }
      return records;
    });
  },
  async getMany(ids = []) {
    const records = [];
    for (const id of [...new Set(ids)].slice(0, 50)) records.push(await this.getById(id));
    return records;
  },
  create(payload) {
    return executeTarefaWrite("create", () => hasNextOSAccessSession() ? authorizedDataService.command("Tarefa", "create", { data: payload }) : base44.entities.Tarefa.create(payload));
  },

  update(id, payload) {
    return executeTarefaWrite("update", () => hasNextOSAccessSession() ? authorizedDataService.command("Tarefa", payload?.arquivado === true ? "archive" : payload?.arquivado === false ? "restore" : "update", { id, data: payload, reason: payload?.motivo_arquivamento }) : base44.entities.Tarefa.update(id, payload));
  },

  hardDelete(id) {
    return executeTarefaWrite("delete", () => { if (hasNextOSAccessSession()) assertCurrentPermission("delete", "Tarefa"); return base44.entities.Tarefa.delete(id); });
  },
};
