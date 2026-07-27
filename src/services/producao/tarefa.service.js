import { base44 } from "@/api/base44Client";
import { createBase44ServiceError } from "@/services/core/service-error";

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
  getById(id) { return executeTarefaWrite("get", () => base44.entities.Tarefa.get(id)); },
  listByCycle(cicloId) {
    return base44.entities.Tarefa.filter({ ciclo_mensal_id: cicloId }, "ordem", 500);
  },
  create(payload) {
    return executeTarefaWrite("create", () => base44.entities.Tarefa.create(payload));
  },

  update(id, payload) {
    return executeTarefaWrite("update", () => base44.entities.Tarefa.update(id, payload));
  },

  hardDelete(id) {
    return executeTarefaWrite("delete", () => base44.entities.Tarefa.delete(id));
  },
};
