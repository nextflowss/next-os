import { authorizedDataService } from "@/services/access/access.service";
import { createBase44ServiceError } from "@/services/core/service-error";
import scheduleRoteiroRead from "@/services/ia/roteiro-read-scheduler";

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
    return scheduleRoteiroRead(["message", id], () => authorizedDataService.getRecord("MensagemIA", id));
  },

  async listByConversa(conversaId, limit = 300) {
    const records = await scheduleRoteiroRead(["messages", conversaId], () => authorizedDataService.listRelatedRecords("MensagemIA", "conversa_id", conversaId, "ordem"));
    return records
      .sort((left, right) => {
        const leftCreated = left.created_date ? new Date(left.created_date).getTime() : 0;
        const rightCreated = right.created_date ? new Date(right.created_date).getTime() : 0;
        if (leftCreated && rightCreated && leftCreated !== rightCreated) return leftCreated - rightCreated;
        return (Number(left.ordem) || 0) - (Number(right.ordem) || 0);
      })
      .slice(0, Math.min(limit, 500));
  },

  create(payload) {
    return executeMensagemIAWrite("create", () => authorizedDataService.command("MensagemIA", "create", { data: payload }));
  },
};
