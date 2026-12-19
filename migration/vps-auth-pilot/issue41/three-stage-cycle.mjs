// Issue #41: pure, opt-in generator for NEW audiovisual cycles only.
// Storage adapter must provide a transaction with a per-(company,cycle) lock.
export const STAGES = Object.freeze([
  { key: "planejamento", title: "Planejamento", checks: ["Briefing validado", "Pautas definidas", "Roteiros aprovados"] },
  { key: "producao", title: "Produção", checks: ["Gravação agendada", "Brutos enviados", "Edição finalizada"] },
  { key: "entrega", title: "Entrega", checks: ["Revisão concluída", "Aprovação registrada", "Publicação ou entrega comprovada"] },
]);
const clean = v => String(v ?? "").trim();
export function stageChecklist(stage, existing = null) {
  if (existing != null) return existing;
  return JSON.stringify({ schema: "nextos-stage-checklist-v1", items: stage.checks.map((label, index) => ({ id: stage.key + ":" + index, label, done: false, completed_at: null })) });
}
export function stageComplete(task) {
  try {
    const value = typeof task.checklist === "string" ? JSON.parse(task.checklist) : task.checklist;
    return value?.schema === "nextos-stage-checklist-v1" && value.items?.length > 0 && value.items.every(item => item.done === true);
  } catch { return false; }
}
export function stageProgress(tasks) {
  const matching = STAGES.map(stage => tasks.find(task => task.template_key === "nextos-three-stage-v1:" + stage.key && task.arquivado !== true));
  return matching.filter(Boolean).length === 3 ? matching.filter(stageComplete).length / 3 * 100 : null;
}
export async function initializeThreeStageCycle({ cycle, companyId, assignments = {}, dueDates = {}, product = null, store }) {
  if (!clean(companyId) || !clean(cycle?.id) || !clean(cycle?.cliente_id)) throw new Error("Missing company, cycle or client");
  if (clean(cycle.empresa_id) !== clean(companyId)) throw new Error("Cross-company cycle");
  if (!store || typeof store.transaction !== "function") throw new Error("Transactional store required");
  return store.transaction({ companyId, cycleId: cycle.id }, async tx => {
    // Existing/legacy cycles are never modified, even if partially initialized.
    const existing = await tx.listTasks({ companyId, cycleId: cycle.id });
    if (existing.length) {
      const ours = existing.filter(t => clean(t.template_key).startsWith("nextos-three-stage-v1:"));
      if (ours.length !== 3 || existing.length !== 3) return { created: 0, tasks: existing, legacy: true };
      return { created: 0, tasks: existing, legacy: false };
    }
    const tasks = [];
    for (let index = 0; index < STAGES.length; index++) {
      const stage = STAGES[index];
      const responsibleIds = [...new Set([].concat(assignments[stage.key] || cycle.responsavel_id || []).filter(Boolean).map(clean))];
      if (!responsibleIds.length) throw new Error("Missing responsible for " + stage.key);
      tasks.push(await tx.createTask({
        empresa_id: companyId, ciclo_mensal_id: cycle.id, cliente_id: cycle.cliente_id,
        contrato_id: cycle.contrato_id || "", template_key: "nextos-three-stage-v1:" + stage.key,
        titulo: stage.title, tipo: stage.key, ordem: index + 1,
        status: "pendente", concluida: false, arquivado: false,
        prazo: dueDates[stage.key] || cycle.prazo_do_mes || "",
        prioridade: stage.key === "entrega" ? "alta" : "normal",
        produto: product?.nome_produto || "",
        responsavel_id: responsibleIds[0], responsaveis_ids: responsibleIds,
        checklist: stageChecklist(stage), dependencias: index ? ["nextos-three-stage-v1:" + STAGES[index - 1].key] : [],
      }));
    }
    return { created: 3, tasks, legacy: false };
  });
}
