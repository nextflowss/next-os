import { base44 } from "@/api/base44Client";
import { createBase44ServiceError } from "@/services/core/service-error";

async function executeClienteWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "Cliente",
      operation,
    });
  }
}

export const clienteService = {
  getById(id) { return executeClienteWrite("get", () => base44.entities.Cliente.get(id)); },
  create(payload) {
    return executeClienteWrite("create", () => base44.entities.Cliente.create(payload));
  },

  update(id, payload) {
    return executeClienteWrite("update", () => base44.entities.Cliente.update(id, payload));
  },

  hardDelete(id) {
    return executeClienteWrite("delete", () => base44.entities.Cliente.delete(id));
  },
};
