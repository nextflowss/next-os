import { base44 } from "@/api/base44Client";
import { createBase44ServiceError } from "@/services/core/service-error";

async function executeContratoWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "Contrato",
      operation,
    });
  }
}

export const contratoService = {
  getById(id) { return executeContratoWrite("get", () => base44.entities.Contrato.get(id)); },
  create(payload) {
    return executeContratoWrite("create", () => base44.entities.Contrato.create(payload));
  },

  update(id, payload) {
    return executeContratoWrite("update", () => base44.entities.Contrato.update(id, payload));
  },

  hardDelete(id) {
    return executeContratoWrite("delete", () => base44.entities.Contrato.delete(id));
  },
};
