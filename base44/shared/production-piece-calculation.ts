// Pure on-demand deliverable evaluation, shared without Base44 SDK or writes.
import { hasFinalDeliverableFile, hasIncompletePhotoAlbum } from "./production-final-file.ts";
import { taskStatus, pieceStatus, dependencyIds, stableHash, taskIsBlocked } from "./production-cycle-calculation.ts";

const PRODUCTION_TASK_TYPES = new Set(["planejamento", "roteiro", "gravacao", "material_fotografico", "edicao", "revisao", "trafego_pago", "programacao", "estrategia_marketing", "producao"]);
const OPERATIONAL_TASK_TYPES = new Set(["gravacao", "material_fotografico", "edicao", "revisao", "trafego_pago", "programacao", "estrategia_marketing", "producao"]);

export type PieceCalculation = {
  status: string;
  reason: string;
  hash: string;
  taskSummary: { total: number; completed: number; cancelled: number; blocked: number };
  confirmedGate: "approval" | "publication" | "";
};

export function calculatePiece(piece: any, tasks: any[], confirmedGate: PieceCalculation["confirmedGate"] = ""): PieceCalculation {
  const activeTasks = tasks.filter((task) => task.arquivado !== true && taskStatus(task) !== "cancelada");
  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  const completed = activeTasks.filter((task) => taskStatus(task) === "concluida");
  const blocked = activeTasks.filter((task) => taskStatus(task) === "bloqueada" || taskIsBlocked(task, tasksById));
  const cancelled = tasks.filter((task) => task.arquivado !== true && taskStatus(task) === "cancelada");
  const current = pieceStatus(piece);
  const preserveHumanGate = piece.status_override_ativo !== true;
  const preservedGate = preserveHumanGate && ["publicado", "aprovado", "cancelado"].includes(current) ? current : "";
  const finalPhotoBatchIncomplete = hasIncompletePhotoAlbum(piece);
  const finalFileReady = hasFinalDeliverableFile(piece);
  let status = "producao";
  let reason = "no_linked_tasks";

  if (confirmedGate === "publication") {
    status = "publicado";
    reason = "publication_task_human_confirmed";
  } else if (confirmedGate === "approval") {
    status = "aprovado";
    reason = "approval_task_human_confirmed";
  } else if (preserveHumanGate && ["publicado", "aprovado", "cancelado"].includes(current)) {
    status = current;
    reason = "human_gate_preserved";
  } else if (finalPhotoBatchIncomplete) {
    status = "producao";
    reason = "photo_album_incomplete";
  } else if (finalFileReady) {
    // Um arquivo FINAL vinculado habilita o cliente a aprovar mesmo quando o
    // entregável não possui tarefas individuais. Não usar PDF de roteiro/brutos.
    // O gate humano de aprovado/publicado/cancelado permanece preservado acima.
    status = "aguardando_aprovacao";
    reason = "final_file_ready_waiting_client";
  } else if (activeTasks.length === 0) {
    // Sem tarefas e sem arquivo final, preservar fases operacionais legadas,
    // mas não deixar um item "Aguardando cliente" sem mídia disponível.
    status = current === "aguardando_aprovacao" ? "producao" : (current || "producao");
    reason = "no_linked_tasks_preserve_piece_state";
  } else {
    const productionTasks = activeTasks.filter((task) => PRODUCTION_TASK_TYPES.has(task.tipo));
    const operationalTasks = activeTasks.filter((task) => OPERATIONAL_TASK_TYPES.has(task.tipo));
    const allProductionCompleted = productionTasks.length > 0 && productionTasks.every((task) => taskStatus(task) === "concluida");
    const operationalStarted = operationalTasks.some((task) => ["em_andamento", "revisao", "concluida"].includes(taskStatus(task)));
    const roteiroStarted = activeTasks.some((task) => task.tipo === "roteiro" && ["em_andamento", "revisao", "concluida"].includes(taskStatus(task)));
    const anyStarted = activeTasks.some((task) => !["pendente", "bloqueada"].includes(taskStatus(task)));

    if (allProductionCompleted && !activeTasks.some((task) => task.status_manual_ativo === true)) {
      status = "aguardando_aprovacao";
      reason = "production_completed_waiting_client";
    } else if (operationalStarted || roteiroStarted || anyStarted) {
      status = "producao";
      reason = "work_in_progress";
    } else {
      status = "producao";
      reason = "work_pending";
    }
  }

  const hash = stableHash({
    piece: piece.id,
    preservedGate,
    override: piece.status_override_ativo === true,
    confirmedGate,
    finalFileReady,
    ...(finalPhotoBatchIncomplete ? { finalPhotoBatchIncomplete } : {}),
    tasks: tasks.map((task) => ({
      id: task.id,
      status: taskStatus(task),
      type: task.tipo || "",
      archived: task.arquivado === true,
      manual: task.status_manual_ativo === true,
      dependencies: dependencyIds(task),
    })).sort((a, b) => String(a.id).localeCompare(String(b.id))),
  });

  return {
    status,
    reason,
    hash,
    taskSummary: { total: activeTasks.length, completed: completed.length, cancelled: cancelled.length, blocked: blocked.length },
    confirmedGate,
  };
}
