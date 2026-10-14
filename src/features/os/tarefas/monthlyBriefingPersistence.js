// Salvamento de briefing em etapas: cada escrita é confirmada pelo servidor.
// Em caso de perda da resposta (Safari/PWA), consulta o registro antes de
// permitir retry. Não executa a etapa seguinte em caso de falha não confirmada.
function sameText(a, b) {
  return String(a ?? "").trim() === String(b ?? "").trim();
}

function successful(result) {
  if (result?.success === true) return result.data;
  const error = result?.error?.cause instanceof Error
    ? result.error.cause : new Error(result?.error?.message || "O servidor não confirmou a alteração.");
  throw error;
}

async function confirmedAfterError(reader, checker) {
  try { return checker(await reader()); } catch { return false; }
}

function persistenceError(stage, message, cause) {
  return Object.assign(new Error(message), { stage, cause });
}

export async function persistMonthlyBriefing({
  cycle, task, briefing, pautas = "",
  updateCycle, updateTask, completeTask, readCycle, readTask,
}) {
  const text = String(briefing || "").trim();
  const proposals = String(pautas || "").trim();
  if (text.length < 20) throw persistenceError("input", "Preencha a resposta do briefing antes de salvar.");

  const cycleSaved = (row) => sameText(row?.briefing_mensal, text)
    && (!proposals || sameText(row?.pautas_mes, proposals));
  if (!cycleSaved(cycle)) {
    try {
      successful(await updateCycle(cycle.id, {
        briefing_mensal: text,
        briefing_atualizado_em: new Date().toISOString(),
        ...(proposals ? { pautas_mes: proposals } : {}),
      }, { deferProductionSync: true }));
    } catch (cause) {
      if (!await confirmedAfterError(() => readCycle(cycle.id), cycleSaved)) {
        throw persistenceError("cycle", "Não foi possível confirmar o briefing no ciclo. A resposta continua no formulário; tente salvar novamente.", cause);
      }
    }
  }

  if (!sameText(task?.descricao, text)) {
    try {
      successful(await updateTask(task.id, { descricao: text }, { deferProductionSync: true }));
    } catch (cause) {
      if (!await confirmedAfterError(() => readTask(task.id), (row) => sameText(row?.descricao, text))) {
        throw persistenceError("task", "Briefing e pautas salvos no ciclo, mas não foi possível confirmar o texto na tarefa. Tente salvar novamente.", cause);
      }
    }
  }

  if (task?.status !== "concluida") {
    try {
      successful(await completeTask(task.id));
    } catch (cause) {
      if (!await confirmedAfterError(() => readTask(task.id), (row) => row?.status === "concluida")) {
        throw persistenceError("completion", "Briefing e pautas salvos, mas a conclusão da tarefa ainda não foi confirmada. Tente novamente.", cause);
      }
    }
  }

  return { saved: true, completed: true };
}
