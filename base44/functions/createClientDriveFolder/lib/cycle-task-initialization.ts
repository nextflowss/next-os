import { initialTaskDeadline } from "./cycle-delivery-deadlines.ts";
import { buildWeeklyScriptPlan } from "./weekly-script-milestones.ts";

// Handoff unico, idempotente e no servidor. Nao depende de sete POSTs
// encadeados no Safari. Nunca sobrescreve tarefas manuais ou concluidas.
export const CYCLE_TASK_TEMPLATES = [
  { titulo: "Coletar briefing do período", tipo: "briefing", ordem: 1 },
  { titulo: "Definir pautas e plano de conteúdo", tipo: "planejamento", ordem: 2 },
  { titulo: "Criar roteiros dos 4 vídeos no Roteiros IA", tipo: "roteiro", ordem: 3 },
  { titulo: "Agendar gravação", tipo: "gravacao", ordem: 4 },
  { titulo: "Gravar, selecionar e enviar materiais para edição", tipo: "gravacao", ordem: 5 },
  { titulo: "Editar conteúdos do período", tipo: "edicao", ordem: 6 },
  { titulo: "Agendar publicações", tipo: "publicacao", ordem: 7 },
];
const VIDEO_TYPES = new Set(["reels", "video_curto", "video_institucional"]);

export function cycleVideoCount(product: any) {
  const configured = Array.isArray(product?.entregaveis) && product.entregaveis.length
    ? product.entregaveis.reduce((sum: number, item: any) => sum + (VIDEO_TYPES.has(String(item?.tipo || "")) ? Math.max(0, Number(item.quantidade || 0)) : 0), 0)
    : Number(product?.qtd_videos || 0);
  return configured || 4;
}

export function cycleTaskTemplates(product: any) {
  const videoCount = cycleVideoCount(product);
  return CYCLE_TASK_TEMPLATES.map((template) => ({
    ...template, titulo: template.titulo.replaceAll("4 vídeos", `${videoCount} vídeos`),
  }));
}

function uniqueIds(value: any) {
  return [...new Set((Array.isArray(value) ? value : [value])
    .map((id: any) => String(id || "").trim()).filter(Boolean))];
}

export function matchingCycleTask(tasks: any[], template: any) {
  return tasks.find((task) => task.arquivado !== true
    && task.status !== "cancelada"
    && String(task.tipo || "") === template.tipo
    && (Number(task.ordem) === template.ordem || String(task.titulo || "") === template.titulo));
}

const activeByCycle = new Map<string, Promise<any>>();

export async function initializeCycleTasks(options: {
  entities: any;
  cycle: any;
  product: any;
  empresaId: string;
  planningId?: string;
  recordingIds: string[];
  editingId: string;
  publishingId?: string;
}) {
  const { cycle, empresaId, entities, product } = options;
  const id = String(cycle?.id || "");
  if (!id || String(cycle.empresa_id || "") !== empresaId || cycle.arquivado === true) {
    throw new Error("Ciclo não disponível para iniciar.");
  }
  const legacyCycleOwners = uniqueIds(cycle.responsaveis_ids?.length ? cycle.responsaveis_ids : cycle.responsavel_id);
  const planner = uniqueIds(options.planningId || legacyCycleOwners[0])[0] || "";
  const recorder = uniqueIds(options.recordingIds)[0] || "";
  const editor = uniqueIds(options.editingId)[0] || "";
  const publisher = uniqueIds(options.publishingId || planner)[0] || "";
  const cycleOwners = uniqueIds([planner, recorder, editor, publisher]);
  if (!planner || !recorder || !editor || !publisher) {
    throw new Error("Defina os responsáveis por planejamento, gravação, edição e publicação.");
  }
  const key = `${empresaId}:${id}`;
  if (activeByCycle.has(key)) return activeByCycle.get(key);
  const promise = (async () => {
    const templates = cycleTaskTemplates(product);
    const scriptPlan = buildWeeklyScriptPlan({ cycle, product });
    const [existing, profileRows] = await Promise.all([
      entities.Tarefa.filter({ empresa_id: empresaId, ciclo_mensal_id: id }, "ordem", 200),
      entities.UsuarioAcesso.filter({ empresa_id: empresaId, status: "ativo" }, "nome", 200),
    ]);
    if (!Array.isArray(existing) || existing.length >= 200) throw new Error("Quantidade de tarefas do ciclo excede o limite.");
    const eligible = new Map((Array.isArray(profileRows) ? profileRows : [])
      .filter((profile: any) => !profile.arquivado && !!profile.user_id)
      .map((profile: any) => [String(profile.id), profile]));
    for (const ownerId of cycleOwners) {
      if (!eligible.has(ownerId)) throw new Error("Um dos responsáveis selecionados está sem acesso ativo.");
    }
    const existingTasks = [...existing];
    const missing = templates.filter((template) => !matchingCycleTask(existingTasks, template));
    const created: any[] = [];
    // Lotes pequenos agilizam o salvamento sem gerar rajadas para o banco.
    for (let offset = 0; offset < missing.length; offset += 3) {
      const part = missing.slice(offset, offset + 3);
      const results = await Promise.allSettled(part.map((template) => {
        const ids = template.ordem <= 3
          ? [planner]
          : [4, 5].includes(template.ordem)
            ? [recorder]
            : template.ordem === 6
              ? [editor]
              : template.ordem === 7
                ? [publisher]
                : cycleOwners;
        const owner = eligible.get(ids[0]);
        return entities.Tarefa.create({
          empresa_id: empresaId,
          titulo: template.titulo,
          ciclo_mensal_id: id,
          cliente_id: cycle.cliente_id,
          ordem: template.ordem,
          tipo: template.tipo,
          status: "pendente",
          concluida: false,
          prazo: template.ordem <= 2
            ? (scriptPlan.briefingDue || initialTaskDeadline(cycle, template.ordem, cycleVideoCount(product)))
            : template.ordem === 3
              ? (scriptPlan.items[0]?.due || initialTaskDeadline(cycle, template.ordem, cycleVideoCount(product)))
              : initialTaskDeadline(cycle, template.ordem, cycleVideoCount(product)),
          prioridade: template.ordem >= 7 ? "alta" : "normal",
          produto: product?.nome_produto || "",
          responsavel_id: ids[0],
          responsaveis_ids: ids,
          responsavel_nome_snapshot: String(owner?.nome || ""),
          checklist: "",
        });
      }));
      for (const outcome of results) {
        if (outcome.status === "fulfilled") { created.push(outcome.value); existingTasks.push(outcome.value); }
      }
      if (results.some((outcome) => outcome.status === "rejected")) {
        // Itens ja criados ficam salvos; repetir somente criara os faltantes.
        throw new Error("Algumas tarefas não foram concluídas. Tente novamente para retomar sem duplicar.");
      }
    }
    // Nao substituir progresso ou status manuais; apenas atualizar contador.
    const allActive = existingTasks.filter((task) => task.arquivado !== true && task.status !== "cancelada");
    const completed = allActive.filter((task) => task.status === "concluida").length;
    const cyclePatch = {
      responsavel_id: planner,
      responsaveis_ids: cycleOwners,
      responsavel_nome_snapshot: String(eligible.get(planner)?.nome || ""),
      total_tarefas: allActive.length,
      tarefas_concluidas: completed,
    };
    const updatedCycle = await entities.CicloMensal.update(id, cyclePatch);
    return {
      tasks: allActive.sort((x, y) => Number(x.ordem || 0) - Number(y.ordem || 0)),
      cycle: { ...cycle, ...cyclePatch, ...(updatedCycle || {}) },
      created: created.length,
      reused: allActive.length - created.length,
    };
  })();
  activeByCycle.set(key, promise);
  try { return await promise; } finally { if (activeByCycle.get(key) === promise) activeByCycle.delete(key); }
}
