// Presentation only. Never changes the persisted task status.
export function taskProgressState(task, { pending = false, referencesReady = () => false, hasEvidence = () => false } = {}) {
  if (task?.arquivado === true || task?.status === "cancelada") return "excluded";
  if (pending) return "checking";
  if (task?.status !== "concluida") return "open";
  if (task?.status_manual_ativo === true) return "completed";
  if (!referencesReady()) return "checking";
  return hasEvidence() ? "completed" : "needs-review";
}

export function summarizeTaskProgress(tasks, stateFor) {
  const counts = { total: 0, completed: 0, checking: 0, needsReview: 0, percent: 0 };
  for (const task of tasks) {
    const state = stateFor(task);
    if (state === "excluded") continue;
    counts.total++;
    if (state === "completed") counts.completed++;
    if (state === "checking") counts.checking++;
    if (state === "needs-review") counts.needsReview++;
  }
  if (counts.total) {
    counts.percent = counts.completed === counts.total ? 100 : Math.min(99, Math.round(counts.completed * 100 / counts.total));
  }
  return counts;
}
