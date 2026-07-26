import { base44 } from "@/api/base44Client";
import { createBase44ServiceError } from "@/services/core/service-error";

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
  getById(id) { return executePecaWrite("get", () => base44.entities.PecaConteudo.get(id)); },
  create(payload) {
    return executePecaWrite("create", () => base44.entities.PecaConteudo.create(payload));
  },

  update(id, payload) {
    return executePecaWrite("update", () => base44.entities.PecaConteudo.update(id, payload));
  },

  hardDelete(id) {
    return executePecaWrite("delete", () => base44.entities.PecaConteudo.delete(id));
  },
};
