import { authorizedDataService } from "@/services/access/access.service";
import { ensurePiecesForCycle } from "@/services/producao/cycle-piece-generation.service";
import { isRecordingScheduleTask } from "@/services/producao/task-completion-rules";

export function isCycleRecordingTask(task) {
  return Boolean(task?.ciclo_mensal_id) && task.tipo === "gravacao"
    && !task.peca_conteudo_id && !isRecordingScheduleTask(task);
}

export async function ensureRecordingPiecesForTask(task) {
  if (!isCycleRecordingTask(task) || task.status !== "concluida") return { created: [], skipped: 0, warning: "" };
  const [cycle, tasks] = await Promise.all([
    authorizedDataService.getRecord("CicloMensal", task.ciclo_mensal_id),
    authorizedDataService.listRelatedRecords("Tarefa", "ciclo_mensal_id", task.ciclo_mensal_id, "ordem"),
  ]);
  const active = tasks.filter((item) => item.arquivado !== true && item.status !== "cancelada");
  if (active.some((item) => item.id !== task.id && isCycleRecordingTask(item) && item.status !== "concluida")) {
    return { created: [], skipped: 0, warning: "" };
  }
  const product = cycle?.produto_id ? await authorizedDataService.getRecord("Catalogo", cycle.produto_id) : null;
  if (!product) throw new Error("Vincule um produto ao ciclo para gerar os entregáveis.");
  const editor = active.find((item) => item.tipo === "edicao" && !item.peca_conteudo_id);
  return ensurePiecesForCycle({ cycle, product, responsibleId: editor?.responsavel_id || cycle?.responsavel_id || task.responsavel_id, initialStatus: "producao" });
}