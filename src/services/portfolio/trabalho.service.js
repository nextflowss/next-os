import { base44 } from "@/api/base44Client";
import { createBase44ServiceError } from "@/services/core/service-error";

async function executeTrabalhoWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "Trabalho",
      operation,
    });
  }
}

export const trabalhoService = {
  getById(id) {
    return base44.entities.Trabalho.get(id);
  },

  create(payload) {
    return executeTrabalhoWrite("create", () => base44.entities.Trabalho.create(payload));
  },

  update(id, payload) {
    return executeTrabalhoWrite("update", () => base44.entities.Trabalho.update(id, payload));
  },

  hardDelete(id) {
    return executeTrabalhoWrite("delete", () => base44.entities.Trabalho.delete(id));
  },
};
