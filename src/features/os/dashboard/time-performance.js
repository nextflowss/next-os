function positiveMinutes(value) {
  const number = Number(value || 0);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

export function formatTrackedMinutes(minutes) {
  const total = Math.max(0, Math.round(Number(minutes || 0)));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (!hours) return `${rest}min`;
  if (!rest) return `${hours}h`;
  return `${hours}h ${rest}min`;
}

function estimateMinutes(task) {
  const hours = Number(task?.estimativa_horas || 0);
  return Number.isFinite(hours) && hours > 0 ? Math.round(hours * 60) : 0;
}

function compareEstimate(actualMinutes, estimatedMinutes) {
  if (!(estimatedMinutes > 0)) return { ratio: null, varianceMinutes: null, status: "sem_estimativa" };
  const varianceMinutes = actualMinutes - estimatedMinutes;
  const ratio = actualMinutes / estimatedMinutes;
  return {
    ratio,
    varianceMinutes,
    status: ratio <= 1 ? "dentro" : ratio <= 1.2 ? "atencao" : "acima",
  };
}

export function buildTimePerformance({ entries = [], tasks = [], projects = [], responsibleDirectory = [] } = {}) {
  const taskById = new Map(tasks.map((task) => [String(task?.id || ""), task]));
  const projectById = new Map(projects.map((project) => [String(project?.id || ""), project]));
  const ownerById = new Map(responsibleDirectory.map((profile) => [String(profile?.id || ""), profile]));
  const activeEntries = entries.filter((entry) => entry && entry.arquivado !== true && positiveMinutes(entry.duracao_minutos) > 0);

  const taskActual = new Map();
  const ownerActual = new Map();
  const projectActual = new Map();
  for (const entry of activeEntries) {
    const minutes = positiveMinutes(entry.duracao_minutos);
    const taskId = String(entry.tarefa_id || "");
    const ownerId = String(entry.usuario_acesso_id || "");
    const projectId = String(entry.projeto_id || "");
    taskActual.set(taskId, (taskActual.get(taskId) || 0) + minutes);
    const owner = ownerActual.get(ownerId) || {
      id: ownerId || "__unknown__",
      name: String(entry.usuario_nome_snapshot || ownerById.get(ownerId)?.nome || "Usuário"),
      actualMinutes: 0,
      entries: 0,
    };
    owner.actualMinutes += minutes;
    owner.entries += 1;
    ownerActual.set(ownerId, owner);
    if (projectId) projectActual.set(projectId, (projectActual.get(projectId) || 0) + minutes);
  }

  const taskRows = [...taskActual.entries()].map(([taskId, actualMinutes]) => {
    const task = taskById.get(taskId) || {};
    const estimatedMinutes = estimateMinutes(task);
    return {
      id: taskId,
      title: String(task.titulo || "Tarefa"),
      projectId: String(task.projeto_id || ""),
      cycleId: String(task.ciclo_mensal_id || ""),
      actualMinutes,
      estimatedMinutes,
      ...compareEstimate(actualMinutes, estimatedMinutes),
    };
  }).sort((a, b) => b.actualMinutes - a.actualMinutes);

  const projectTaskIds = new Map();
  for (const taskRow of taskRows) {
    if (!taskRow.projectId) continue;
    const ids = projectTaskIds.get(taskRow.projectId) || new Set();
    ids.add(taskRow.id);
    projectTaskIds.set(taskRow.projectId, ids);
  }
  const projectRows = [...projectActual.entries()].map(([projectId, actualMinutes]) => {
    const ids = projectTaskIds.get(projectId) || new Set();
    const estimatedMinutes = [...ids].reduce((sum, taskId) => sum + estimateMinutes(taskById.get(taskId)), 0);
    return {
      id: projectId,
      name: String(projectById.get(projectId)?.nome_projeto || "Projeto"),
      actualMinutes,
      estimatedMinutes,
      taskCount: ids.size,
      ...compareEstimate(actualMinutes, estimatedMinutes),
    };
  }).sort((a, b) => b.actualMinutes - a.actualMinutes);

  const totalActualMinutes = activeEntries.reduce((sum, entry) => sum + positiveMinutes(entry.duracao_minutos), 0);
  const totalEstimatedMinutes = taskRows.reduce((sum, task) => sum + task.estimatedMinutes, 0);
  const estimatedTasks = taskRows.filter((task) => task.estimatedMinutes > 0);

  return {
    totalActualMinutes,
    totalEstimatedMinutes,
    trackedTasks: taskRows.length,
    entries: activeEntries.length,
    estimatedTasks: estimatedTasks.length,
    withinEstimateTasks: estimatedTasks.filter((task) => task.status === "dentro").length,
    overEstimateTasks: estimatedTasks.filter((task) => task.status === "acima").length,
    overall: compareEstimate(totalActualMinutes, totalEstimatedMinutes),
    byOwner: [...ownerActual.values()].sort((a, b) => b.actualMinutes - a.actualMinutes),
    byProject: projectRows,
    byTask: taskRows,
  };
}
