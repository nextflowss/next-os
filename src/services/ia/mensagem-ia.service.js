import { base44 } from "@/api/base44Client";
import { createBase44ServiceError } from "@/services/core/service-error";

async function executeMensagemIAWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "MensagemIA",
      operation,
    });
  }
}

export const mensagemIAService = {
  getById(id) {
    return base44.entities.MensagemIA.get(id);
  },

  listByConversa(conversaId, limit = 300) {
    return base44.entities.MensagemIA.filter({ conversa_id: conversaId }, "ordem", limit);
  },

  create(payload) {
    return executeMensagemIAWrite("create", () => base44.entities.MensagemIA.create(payload));
  },
};
