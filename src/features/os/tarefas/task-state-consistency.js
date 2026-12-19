function updatedAt(record) {
  const value = String(record?.updated_date || "");
  return Date.parse(value && !/(Z|[+-]\d{2}:?\d{2})$/i.test(value) ? value + "Z" : value) || 0;
}

export function mergeTaskRead(current = [], incoming = [], pendingIds = new Set()) {
  const byId = new Map(current.map((row) => [String(row.id), row]));
  const result = incoming.map((row) => {
    const existing = byId.get(String(row.id));
    if (!existing) return row;
    return pendingIds.has(String(row.id)) || updatedAt(existing) > updatedAt(row) ? existing : row;
  });
  const ids = new Set(result.map((row) => String(row.id)));
  for (const row of current) if (pendingIds.has(String(row.id)) && !ids.has(String(row.id))) result.push(row);
  return result;
}

export function rowsAfterRead(current, settled, pendingIds = new Set()) {
  if (settled?.status === "fulfilled") {
    return mergeTaskRead(current, settled.value.filter((row) => row.arquivado !== true), pendingIds);
  }
  const status = Number(settled?.reason?.status ?? settled?.reason?.response?.status ?? 0);
  // A denied scope must be cleared; a temporary failure is not an empty list.
  return status === 401 || status === 403 ? [] : current;
}

export function taskEditablePayload(form = {}, lockedTask = null, contextClientId = "") {
  const structural = lockedTask || form;
  return {
    titulo: structural.titulo || "", ciclo_mensal_id: structural.ciclo_mensal_id || "",
    projeto_id: structural.projeto_id || "", cliente_id: structural.cliente_id || contextClientId,
    peca_conteudo_id: structural.peca_conteudo_id || "", template_tarefa_id: structural.template_tarefa_id || "",
    link_arquivo: form.link_arquivo || "", ordem: Number(structural.ordem || 0),
    prazo: form.prazo || "", prioridade: form.prioridade || "normal", produto: structural.produto || "",
    responsavel: form.responsavel || "", responsavel_id: form.responsavel_id || "",
    responsaveis_ids: Array.isArray(form.responsaveis_ids) && form.responsaveis_ids.length
      ? form.responsaveis_ids : [form.responsavel_id].filter(Boolean),
    status: form.status || "pendente", tipo: structural.tipo || "outro", checklist: form.checklist || "",
    dependencias: Array.isArray(form.dependencias) ? form.dependencias : [], comentario_ia: form.comentario_ia || "",
    estimativa_horas: form.estimativa_horas != null && form.estimativa_horas !== "" ? Number(form.estimativa_horas) : undefined,
    descricao: form.descricao || "",
    orcamento: form.orcamento != null && form.orcamento !== "" ? Number(form.orcamento) : undefined,
  };
}

export function changedTaskFields(initialForm, currentForm, lockedTask = null, contextClientId = "") {
  const initial = taskEditablePayload(initialForm, lockedTask, contextClientId);
  const current = taskEditablePayload(currentForm, lockedTask, contextClientId);
  return Object.fromEntries(Object.entries(current).filter(([field, value]) =>
    JSON.stringify(value) !== JSON.stringify(initial[field])));
}

const openProjectStatuses = new Set(["planejamento", "agendado", "em_andamento", "aprovacao"]);

// Navigation IDs are an untrusted hint. Only use the confirmed canonical
// project/client rows from the active workspace. Server checks still apply.
export function taskProjectCreationContext(projectId, empresaId, projetos, clientes) {
  if (!projectId || !empresaId) return null;
  const project = projetos.find(row => row.id === projectId && row.empresa_id === empresaId &&
    row.arquivado === false && openProjectStatuses.has(row.status));
  if (!project?.cliente_id || !clientes.some(row => row.id === project.cliente_id &&
    row.empresa_id === empresaId && row.arquivado !== true)) return null;
  return { projeto_id: project.id, cliente_id: project.cliente_id, empresaId };
}

const pendingTaskMetadata = new Set(["titulo", "link_arquivo", "prazo", "prioridade", "checklist", "estimativa_horas", "descricao", "orcamento"]);

// Only standalone project work in this rollout. Cycle/briefing/Drive and
// workflow transitions have separate effects and their own release criteria.
export function nativeProjectTaskIntent(previous, { userId, empresaId, profileId, id, task, data },
  newId = () => globalThis.crypto.randomUUID()) {
  if (!task?.projeto_id || task.ciclo_mensal_id || task.peca_conteudo_id ||
      task.template_tarefa_id || task.status !== "pendente" ||
      (id ? !Object.keys(data).every((key) => pendingTaskMetadata.has(key)) : data.dependencias?.length)) {
    return null;
  }
  if (!userId || !empresaId || !profileId) throw new Error("A sessão de trabalho mudou. Reabra a tarefa antes de salvar.");
  const payload = Object.entries(data).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b));
  const scope = JSON.stringify([userId, empresaId, profileId, id || "", payload]);
  return previous?.scope === scope ? previous : { scope, command: { commandId: newId(), empresaId, profileId } };
}
