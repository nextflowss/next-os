// Persistencia do planejamento do ciclo com verificacao de commit.
// No Safari/PWA a resposta pode falhar APOS salvar o registro: nunca
// converter commit confirmado em mensagem de falha nem repetir a conclusao.
const sameText = (left, right) => String(left ?? "").trim() === String(right ?? "").trim();

function confirmResult(result) {
  if (result?.success === true) return result.data;
  if (result?.error?.cause instanceof Error) throw result.error.cause;
  throw new Error(result?.error?.message || "O servidor não confirmou a alteração.");
}

async function verify(reader, id, predicate) {
  try {
    const record = await reader(id);
    return predicate(record);
  } catch {
    return false;
  }
}

function planningError(stage, message, cause) {
  return Object.assign(new Error(message), { stage, cause });
}

export async function persistMonthlyPlanning({
  cycle, task, planning,
  updateCycle, updateTask, completeTask, readCycle, readTask,
}) {
  const text = String(planning || "").trim();
  if (text.length < 10) {
    throw planningError("input", "Revise as pautas do período antes de aprovar.");
  }
  if (!cycle?.id || !task?.id || String(task.ciclo_mensal_id || cycle.id) !== String(cycle.id)) {
    throw planningError("input", "A tarefa de planejamento não pertence a este ciclo.");
  }

  let recoveredAfterLostResponse = false;
  const cycleConfirmed = (record) => sameText(record?.pautas_mes, text);
  if (!cycleConfirmed(cycle)) {
    try {
      confirmResult(await updateCycle(cycle.id, { pautas_mes: text }, { deferProductionSync: true }));
    } catch (cause) {
      if (!await verify(readCycle, cycle.id, cycleConfirmed)) {
        throw planningError("cycle", "Não foi possível confirmar as pautas no ciclo. O texto foi mantido para nova tentativa.", cause);
      }
      recoveredAfterLostResponse = true;
    }
  }

  const taskTextConfirmed = (record) => sameText(record?.descricao, text);
  if (!taskTextConfirmed(task)) {
    try {
      confirmResult(await updateTask(task.id, { descricao: text }, { deferProductionSync: true }));
    } catch (cause) {
      if (!await verify(readTask, task.id, taskTextConfirmed)) {
        throw planningError("task", "As pautas foram salvas no ciclo, mas não foi possível confirmar o texto da tarefa. Tente novamente.", cause);
      }
      recoveredAfterLostResponse = true;
    }
  }

  if (task.status !== "concluida") {
    try {
      confirmResult(await completeTask(task.id));
    } catch (cause) {
      if (!await verify(readTask, task.id, (record) => record?.status === "concluida")) {
        throw planningError("completion", "Pautas salvas; a conclusão da tarefa não pôde ser confirmada. Tente novamente sem apagar o texto.", cause);
      }
      recoveredAfterLostResponse = true;
    }
  }

  return { saved: true, completed: true, recoveredAfterLostResponse };
}
