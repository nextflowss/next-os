function dateKey(value) {
  const key = String(value || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : "";
}

function completedTask(task) {
  return task?.concluida === true || String(task?.status || "") === "concluida";
}

function activeTask(task) {
  return task?.arquivado !== true && String(task?.status || "") !== "cancelada";
}

function ownerKey(value) {
  return String(value || "").trim().toLocaleLowerCase("pt-BR");
}

function taskOwnerKeys(task) {
  const explicit = Array.isArray(task?.responsaveis_ids) && task.responsaveis_ids.length
    ? task.responsaveis_ids : [task?.responsavel_id].filter(Boolean);
  const ids = [...new Set(explicit.map((value) => String(value || "").trim()).filter(Boolean))];
  if (ids.length) return ids;
  const legacy = String(task?.responsavel || "").trim();
  return legacy ? [`legacy:${ownerKey(legacy)}`] : [];
}

function ownerName(key, task, directory) {
  if (key.startsWith("legacy:")) return String(task?.responsavel || task?.responsavel_nome_snapshot || "Responsável").trim();
  const profile = directory.find((item) => String(item?.id || "") === key);
  return String(profile?.nome || task?.responsavel_nome_snapshot || "Responsável indisponível").trim();
}

function deadlineOutcome(task, today) {
  const deadline = dateKey(task?.prazo);
  const completed = completedTask(task);
  if (completed) {
    const completedAt = dateKey(task?.data_conclusao);
    if (!deadline || !completedAt) return { completed: true, outcome: "unverified" };
    return { completed: true, outcome: completedAt <= deadline ? "on_time" : "late" };
  }
  if (deadline && deadline < today) return { completed: false, outcome: "overdue_open" };
  return { completed: false, outcome: "pending" };
}

function deadlineRate(onTime, late, overdueOpen) {
  const evaluated = onTime + late + overdueOpen;
  return evaluated > 0 ? Math.round((onTime / evaluated) * 100) : null;
}

function sampleLabel(evaluated) {
  if (evaluated === 0) return "Sem amostra";
  if (evaluated < 3) return "Amostra baixa";
  return `${evaluated} prazos avaliados`;
}

export function buildTeamPerformance({ tasks = [], entries = [], responsibleDirectory = [], today = "" } = {}) {
  const effectiveToday = dateKey(today) || dateKey(new Date().toISOString());
  const profiles = new Map(responsibleDirectory.map((item) => [String(item?.id || ""), item]));
  const groups = new Map();

  const ensureOwner = (key, task) => {
    if (!groups.has(key)) {
      const profile = profiles.get(key);
      groups.set(key, {
        id: key,
        name: ownerName(key, task, responsibleDirectory),
        inactive: Boolean(profile && profile.status !== "ativo"),
        assignedTasks: 0,
        sharedTasks: 0,
        completedTasks: 0,
        pendingTasks: 0,
        onTimeCompleted: 0,
        lateCompleted: 0,
        overdueOpen: 0,
        unverifiedCompleted: 0,
        blockedOpen: 0,
        actualMinutes: 0,
        timeEntries: 0,
      });
    }
    return groups.get(key);
  };

  const usableTasks = tasks.filter(activeTask);
  for (const task of usableTasks) {
    const owners = taskOwnerKeys(task);
    if (!owners.length) continue;
    const outcome = deadlineOutcome(task, effectiveToday);
    for (const key of owners) {
      const row = ensureOwner(key, task);
      row.assignedTasks += 1;
      if (owners.length > 1) row.sharedTasks += 1;
      if (outcome.completed) row.completedTasks += 1;
      else row.pendingTasks += 1;
      if (outcome.outcome === "on_time") row.onTimeCompleted += 1;
      if (outcome.outcome === "late") row.lateCompleted += 1;
      if (outcome.outcome === "overdue_open") row.overdueOpen += 1;
      if (outcome.outcome === "unverified") row.unverifiedCompleted += 1;
      if (!outcome.completed && String(task?.status || "") === "bloqueada") row.blockedOpen += 1;
    }
  }

  for (const entry of entries.filter((item) => item && item.arquivado !== true)) {
    const key = String(entry?.usuario_acesso_id || "").trim();
    if (!key) continue;
    const profile = profiles.get(key);
    const row = groups.get(key) || {
      id: key,
      name: String(profile?.nome || entry?.usuario_nome_snapshot || "Usuário").trim(),
      inactive: Boolean(profile && profile.status !== "ativo"),
      assignedTasks: 0,
      sharedTasks: 0,
      completedTasks: 0,
      pendingTasks: 0,
      onTimeCompleted: 0,
      lateCompleted: 0,
      overdueOpen: 0,
      unverifiedCompleted: 0,
      blockedOpen: 0,
      actualMinutes: 0,
      timeEntries: 0,
    };
    row.actualMinutes += Math.max(0, Number(entry?.duracao_minutos || 0));
    row.timeEntries += 1;
    groups.set(key, row);
  }

  const rows = [...groups.values()].map((row) => {
    const evaluatedDeadlines = row.onTimeCompleted + row.lateCompleted + row.overdueOpen;
    const rate = deadlineRate(row.onTimeCompleted, row.lateCompleted, row.overdueOpen);
    return {
      ...row,
      evaluatedDeadlines,
      deadlineRate: rate,
      completionRate: row.assignedTasks ? Math.round((row.completedTasks / row.assignedTasks) * 100) : 0,
      sampleLabel: sampleLabel(evaluatedDeadlines),
      sampleLow: evaluatedDeadlines > 0 && evaluatedDeadlines < 3,
    };
  }).sort((a, b) => {
    const leftRate = a.deadlineRate == null ? -1 : a.deadlineRate;
    const rightRate = b.deadlineRate == null ? -1 : b.deadlineRate;
    return rightRate - leftRate
      || a.overdueOpen - b.overdueOpen
      || b.completedTasks - a.completedTasks
      || a.name.localeCompare(b.name, "pt-BR");
  });
  let ranking = 0;
  const rankedRows = rows.map((row) => ({ ...row, rank: row.deadlineRate == null ? null : ++ranking }));

  const global = usableTasks.reduce((summary, task) => {
    const owners = taskOwnerKeys(task);
    if (!owners.length) return summary;
    const outcome = deadlineOutcome(task, effectiveToday);
    summary.assignedTasks += 1;
    if (outcome.completed) summary.completedTasks += 1;
    if (outcome.outcome === "on_time") summary.onTimeCompleted += 1;
    if (outcome.outcome === "late") summary.lateCompleted += 1;
    if (outcome.outcome === "overdue_open") summary.overdueOpen += 1;
    if (outcome.outcome === "unverified") summary.unverifiedCompleted += 1;
    return summary;
  }, {
    assignedTasks: 0,
    completedTasks: 0,
    onTimeCompleted: 0,
    lateCompleted: 0,
    overdueOpen: 0,
    unverifiedCompleted: 0,
  });
  global.evaluatedDeadlines = global.onTimeCompleted + global.lateCompleted + global.overdueOpen;
  global.deadlineRate = deadlineRate(global.onTimeCompleted, global.lateCompleted, global.overdueOpen);
  global.actualMinutes = entries
    .filter((item) => item && item.arquivado !== true)
    .reduce((sum, item) => sum + Math.max(0, Number(item?.duracao_minutos || 0)), 0);

  return { rows: rankedRows, summary: global };
}
