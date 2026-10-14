import { authorizedDataService } from "@/services/access/access.service";

/**
 * Transicao de andamento sem leitura duplicada do registro no navegador.
 * O backend autorizado continua validando tenant, perfil, auditoria e
 * automacoes de entregaveis. Nao usar para conclusao ou reabertura.
 */
export function canQuickStartTask(task = {}, nextStatus = "") {
  return Boolean(task?.id && task.status === "pendente" && nextStatus === "em_andamento"
    && task.tipo !== "edicao"
    && !(task.projeto_id && task.tipo === "producao"));
}

export function inProgressTaskPatch(task = {}, now = new Date()) {
  return {
    status: "em_andamento",
    concluida: false,
    data_inicio: String(task.data_inicio || "").trim() || now.toISOString(),
  };
}

export async function startTaskFast(task, { command = authorizedDataService.command, now = new Date() } = {}) {
  if (!canQuickStartTask(task, "em_andamento")) {
    throw new Error("Esta transição não pode usar o salvamento rápido.");
  }
  return command("Tarefa", "update", {
    id: task.id,
    data: inProgressTaskPatch(task, now),
  });
}
