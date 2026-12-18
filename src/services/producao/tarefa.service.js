import { createBase44ServiceError } from "@/services/core/service-error";
import { authorizedDataService } from "@/services/access/access.service";
import { appParams } from "@/lib/app-params";
import { getCurrentAccessProfile, getSelectedNextOSEmpresaId } from "@/security/access-session";

function nativeTaskCommandId(command) {
  if (appParams.nativeSession !== true || !command) return {};
  const profile = getCurrentAccessProfile();
  if (!command.empresaId || !command.profileId || !command.commandId ||
      profile?.status !== "ativo" || profile.id !== command.profileId ||
      profile.empresa_id !== command.empresaId || getSelectedNextOSEmpresaId() !== command.empresaId) {
    throw Object.assign(new Error("A sessão de trabalho mudou. Reabra a tarefa antes de salvar."), { status: 409, code: "TASK_SCOPE_CHANGED" });
  }
  return { commandId: command.commandId };
}

async function executeTarefaWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "Tarefa",
      operation,
    });
  }
}

export const tarefaService = {
  getById(id) { return executeTarefaWrite("get", () => authorizedDataService.getRecord("Tarefa", id)); },
  listByCycle(cicloId) {
    return executeTarefaWrite("list", async () => {
      return authorizedDataService.listRelatedRecords("Tarefa", "ciclo_mensal_id", cicloId, "ordem");
    });
  },
  async getMany(ids = []) {
    const records = [];
    for (const id of [...new Set(ids)].slice(0, 50)) records.push(await this.getById(id));
    return records;
  },
  create(payload, command = undefined) {
    return executeTarefaWrite("create", () => authorizedDataService.command("Tarefa", "create", { data: payload, ...nativeTaskCommandId(command) }));
  },

  update(id, payload, command = undefined) {
    return executeTarefaWrite("update", () => authorizedDataService.command("Tarefa", payload?.arquivado === true ? "archive" : payload?.arquivado === false ? "restore" : "update", { id, data: payload, reason: payload?.motivo_arquivamento, ...nativeTaskCommandId(command) }));
  },

  hardDelete(id) {
    return executeTarefaWrite("delete", () => authorizedDataService.command("Tarefa", "delete", { id }));
  },
};
