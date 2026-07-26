import { base44 } from "@/api/base44Client";
import { createBase44ServiceError } from "@/services/core/service-error";

async function executeConversaIAWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "ConversaIA",
      operation,
    });
  }
}

export const conversaIAService = {
  getById(id) {
    return base44.entities.ConversaIA.get(id);
  },

  filter(filter, sort, limit) {
    return base44.entities.ConversaIA.filter(filter, sort, limit);
  },

  create(payload) {
    return executeConversaIAWrite("create", () => base44.entities.ConversaIA.create(payload));
  },

  update(id, payload) {
    return executeConversaIAWrite("update", () => base44.entities.ConversaIA.update(id, payload));
  },
};
