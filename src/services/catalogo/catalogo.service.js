import { base44 } from "@/api/base44Client";
import { createBase44ServiceError } from "@/services/core/service-error";

async function executeCatalogoWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "Catalogo",
      operation,
    });
  }
}

export const catalogoService = {
  getById(id) { return executeCatalogoWrite("get", () => base44.entities.Catalogo.get(id)); },
  create(payload) {
    return executeCatalogoWrite("create", () => base44.entities.Catalogo.create(payload));
  },

  update(id, payload) {
    return executeCatalogoWrite("update", () => base44.entities.Catalogo.update(id, payload));
  },

  hardDelete(id) {
    return executeCatalogoWrite("delete", () => base44.entities.Catalogo.delete(id));
  },
};
