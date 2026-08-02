import { authorizedDataService } from "@/services/access/access.service";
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
    return authorizedDataService.getRecord("MensagemIA", id);
  },

  async listByConversa(conversaId, limit = 300) {
    const records = await authorizedDataService.listResource("MensagemIA", "ordem");
    return records.filter((record) => record.conversa_id === conversaId).slice(0, Math.min(limit, 500));
  },

  create(payload) {
    return executeMensagemIAWrite("create", () => authorizedDataService.command("MensagemIA", "create", { data: payload }));
  },
};
