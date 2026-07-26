import { base44 } from "@/api/base44Client";
import { createBase44ServiceError } from "@/services/core/service-error";

async function executeCicloWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "CicloMensal",
      operation,
    });
  }
}

export const cicloService = {
  getById(id) { return executeCicloWrite("get", () => base44.entities.CicloMensal.get(id)); },
  create(payload) {
    return executeCicloWrite("create", () => base44.entities.CicloMensal.create(payload));
  },

  update(id, payload) {
    return executeCicloWrite("update", () => base44.entities.CicloMensal.update(id, payload));
  },

  hardDelete(id) {
    return executeCicloWrite("delete", () => base44.entities.CicloMensal.delete(id));
  },
};
